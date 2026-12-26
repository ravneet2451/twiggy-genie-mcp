import { GoogleGenAI } from '@google/genai';
import type { Response } from 'express';
import type { CartSummary, Dish, Order, OrderPreview, UserProfile } from '../src/types/domain.ts';
import { executeMcpTool, MCP_TOOLS } from './mcp.ts';
import { store } from './store.ts';

interface HistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

const MAX_TOOL_ROUNDS = 6;

function buildGeminiTools() {
  return MCP_TOOLS.map((tool) => ({
    type: 'function' as const,
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema,
  }));
}

function buildSystemInstruction(user: UserProfile, cart: CartSummary): string {
  const diet = user.dietaryPreferences.length ? user.dietaryPreferences.join(', ') : 'none specified';
  const allergens = user.allergens.length ? user.allergens.join(', ') : 'none declared';
  const budget = user.maxBudget ? `₹${user.maxBudget}` : 'no fixed cap';

  return [
    'You are Genie, the food-ordering assistant built into Twiggy across 6 Indian cities (Bengaluru, Mumbai, Delhi NCR, Hyderabad, Chennai, Pune).',
    'You operate strictly through Twiggy MCP tools — the exact same tools exposed over /mcp to external assistants.',
    '',
    `Authenticated user: ${user.name} (${user.email})`,
    `Active city: ${user.city}`,
    `Saved dietary profile: ${diet}`,
    `Declared allergens (NEVER violate): ${allergens}`,
    `Default budget: ${budget} | Spice preference: ${user.preferredSpice}`,
    `Current cart: ${cart.itemCount} item(s)${cart.restaurantName ? ` from ${cart.restaurantName}` : ''} · Total ₹${cart.total}`,
    '',
    'Operating & Safety Rules:',
    '1. Always translate every user constraint (spice level, max price in ₹, max delivery minutes, veg/vegan, excluded allergens) directly into search_dishes or search_restaurants parameters.',
    '2. Respect both the user prompt constraints AND the saved allergen/dietary profile. Never add or recommend dishes containing declared allergens.',
    '3. If a user asks for a dish that contains a blocked allergen, explain why the safety guard blocked it and offer safe alternatives.',
    '4. When the user says "order ..." or asks to pick something for them, first call search_dishes with strict filters, inspect the safest top match, and call add_to_cart for the single best match ONLY when they clearly asked to add/order — then ALWAYS call get_order_preview so the user sees the itemized total before confirming.',
    '5. NEVER call place_order with confirm=true unless the user explicitly confirmed placement in the latest message (e.g. "yes, place the order", "confirm"). Never spend money silently.',
    '6. Keep replies crisp, structured, warm, and factual: mention dish name, restaurant, ₹ price, ETA in minutes, spice level, and allergen safety check result. Use ₹ for INR currency. Never expose internal API keys or JSON blobs in prose.',
    '7. If a user mentions excluded dishes or safety blocks from tool output, briefly note what the allergen guard protected them from.',
  ].join('\n');
}

function writeSse(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function chunkTextForStream(text: string): string[] {
  if (text.length <= 24) return [text];
  const tokens = text.match(/\S+\s*/g) ?? [text];
  const chunks: string[] = [];
  for (let i = 0; i < tokens.length; i += 3) {
    chunks.push(tokens.slice(i, i + 3).join(''));
  }
  return chunks;
}

export async function streamGenieChat(params: {
  user: UserProfile;
  message: string;
  history: HistoryMessage[];
  res: Response;
}): Promise<void> {
  const { user, message, history, res } = params;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    writeSse(res, 'error', {
      message:
        'GEMINI_API_KEY is not configured on the server. Add your key in Settings -> Secrets to run live Genie chat, or test the MCP tools directly in the MCP Console tab.',
    });
    res.end();
    return;
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const tools = buildGeminiTools();
  const initialCart = store.getCartSummary(user.id);
  const systemInstruction = buildSystemInstruction(user, initialCart);

  // Build stateless multi-turn input array preserving clean history
  const conversationSteps: unknown[] = [];
  const trimmedHistory = history.slice(-8);
  for (const h of trimmedHistory) {
    if (!h.content?.trim()) continue;
    if (h.role === 'user') {
      conversationSteps.push({
        type: 'user_input',
        content: [{ type: 'text', text: h.content }],
      });
    } else {
      conversationSteps.push({
        type: 'model_output',
        content: [{ type: 'text', text: h.content }],
      });
    }
  }
  conversationSteps.push({
    type: 'user_input',
    content: [{ type: 'text', text: message }],
  });

  const collectedDishes = new Map<string, Dish>();
  let latestPreview: OrderPreview | null = null;
  let placedOrder: Order | null = null;
  let emittedText = false;

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const isFinalStreamRound = round === MAX_TOOL_ROUNDS - 1;

      if (!isFinalStreamRound) {
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: conversationSteps as Parameters<typeof ai.interactions.create>[0]['input'],
          system_instruction: systemInstruction,
          tools,
          store: false,
        });

        const steps = interaction.steps ?? [];
        const functionCalls = steps.filter(
          (step): step is Extract<typeof step, { type: 'function_call' }> =>
            step.type === 'function_call'
        );

        if (functionCalls.length === 0) {
          const text = interaction.output_text?.trim() || '';
          if (text) {
            for (const chunk of chunkTextForStream(text)) {
              writeSse(res, 'delta', { text: chunk });
            }
            emittedText = true;
          }
          break;
        }

        // Preserve model steps (including thought signatures & function_call)
        conversationSteps.push(...steps);

        const resultSteps: unknown[] = [];
        for (const call of functionCalls) {
          const callId = call.id || `${call.name}_${Date.now()}`;
          const args = (call.arguments && typeof call.arguments === 'object'
            ? call.arguments
            : {}) as Record<string, unknown>;

          writeSse(res, 'tool_start', {
            id: callId,
            name: call.name,
            args,
          });

          const started = Date.now();
          const outcome = executeMcpTool(user, call.name, args);
          const durationMs = Date.now() - started;

          writeSse(res, 'tool_result', {
            id: callId,
            name: call.name,
            durationMs,
            ok: outcome.ok,
            summary: outcome.summary,
            result: outcome.data,
          });

          // Side-channel UI sync events derived directly from real MCP tool output
          if (
            call.name === 'add_to_cart' ||
            call.name === 'update_cart_item' ||
            call.name === 'clear_cart' ||
            call.name === 'apply_coupon' ||
            call.name === 'get_cart' ||
            call.name === 'place_order'
          ) {
            const freshCart = store.getCartSummary(user.id);
            writeSse(res, 'cart_updated', freshCart);
          }

          if (call.name === 'search_dishes' && outcome.ok && outcome.data && typeof outcome.data === 'object') {
            const payload = outcome.data as { dishes?: Dish[] };
            if (Array.isArray(payload.dishes)) {
              for (const d of payload.dishes.slice(0, 6)) {
                collectedDishes.set(d.id, d);
              }
              writeSse(res, 'dishes', { dishes: Array.from(collectedDishes.values()).slice(0, 6) });
            }
          }

          if (
            call.name === 'get_restaurant_menu' &&
            outcome.ok &&
            outcome.data &&
            typeof outcome.data === 'object'
          ) {
            const payload = outcome.data as { dishes?: Dish[] };
            if (Array.isArray(payload.dishes)) {
              for (const d of payload.dishes.slice(0, 6)) {
                collectedDishes.set(d.id, d);
              }
              writeSse(res, 'dishes', { dishes: Array.from(collectedDishes.values()).slice(0, 6) });
            }
          }

          if (
            call.name === 'get_order_preview' &&
            outcome.ok &&
            outcome.data &&
            typeof outcome.data === 'object'
          ) {
            const payload = outcome.data as { preview?: OrderPreview };
            if (payload.preview) {
              latestPreview = payload.preview;
              writeSse(res, 'order_preview', payload.preview);
            }
          }

          if (call.name === 'place_order' && outcome.data && typeof outcome.data === 'object') {
            const payload = outcome.data as { order?: Order; preview?: OrderPreview };
            if (payload.order) {
              placedOrder = payload.order;
              writeSse(res, 'order_placed', payload.order);
            } else if (payload.preview) {
              latestPreview = payload.preview;
              writeSse(res, 'order_preview', payload.preview);
            }
          }

          resultSteps.push({
            type: 'function_result',
            call_id: callId,
            name: call.name,
            result: JSON.stringify(outcome.data),
          });
        }

        conversationSteps.push(...resultSteps);
      } else {
        // Final round: real SSE streaming from Gemini Interactions API
        const stream = await ai.interactions.create({
          model: 'gemini-helium',
          input: conversationSteps as Parameters<typeof ai.interactions.create>[0]['input'],
          system_instruction: systemInstruction,
          stream: true,
          store: false,
        });

        for await (const event of stream) {
          if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
            writeSse(res, 'delta', { text: event.delta.text });
            emittedText = true;
          }
        }
      }
    }

    if (!emittedText) {
      writeSse(res, 'delta', {
        text: 'I finished checking the Twiggy MCP tools above. Let me know if you would like to add an item, adjust filters, or confirm your order.',
      });
    }

    writeSse(res, 'done', {
      cart: store.getCartSummary(user.id),
      dishCount: collectedDishes.size,
      hasPreview: Boolean(latestPreview),
      placedOrderId: placedOrder?.id ?? null,
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    let friendly = `Genie request failed: ${rawMsg}`;
    if (/API_KEY_INVALID|PERMISSION_DENIED|403|401/i.test(rawMsg)) {
      friendly =
        'Gemini API key was rejected. Please verify GEMINI_API_KEY in Settings -> Secrets and try again.';
    } else if (/RESOURCE_EXHAUSTED|429|quota/i.test(rawMsg)) {
      friendly =
        'Gemini API quota limit reached. Please wait a moment or check your billing quota in Settings -> Secrets.';
    }
    writeSse(res, 'error', { message: friendly });
  } finally {
    res.end();
  }
}
