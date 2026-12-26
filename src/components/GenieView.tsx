import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Plus,
  QrCode,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Square,
} from 'lucide-react';
import type {
  CartSummary,
  ChatMessage,
  Dish,
  Order,
  OrderPreview,
  ToolTraceEvent,
  UserProfile,
} from '../types/domain';
import { api, streamGenieMessage } from '../lib/api';
import { UpiQrCard } from './UpiQrCard';

const HERO_IMAGE = '/src/assets/images/hero_indian_feast_1798305915246.jpg';

const STARTER_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian",
  'Find me a peanut-free biryani or rice bowl under ₹280',
  'Try adding Thai Spicy Peanut Dan Dan Noodles so I can see the safety guard block it',
  'Apply coupon TWIGGY50 and show me an order preview before placing',
];

interface GenieViewProps {
  user: UserProfile;
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  onCartUpdated: (cart: CartSummary) => void;
  onOrderPlaced: (order: Order) => void;
  onOpenOrders: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

function ToolTraceRow({ trace }: { trace: ToolTraceEvent }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="border-b border-[#EFECE6] last:border-b-0">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-3 py-2 text-left transition-colors hover:bg-[#FAF9F7]"
      >
        <div className="flex min-w-0 items-center gap-2">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#736C64]" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#736C64]" />
          )}
          <span className="font-mono text-xs font-medium text-[#141210] truncate">
            {trace.name}
          </span>
          {trace.summary && (
            <span className="hidden text-xs text-[#5C564F] truncate sm:inline">
              · {trace.summary}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 text-xs">
          {trace.status === 'running' && (
            <span className="font-mono text-[#736C64]">running</span>
          )}
          {trace.status === 'ok' && (
            <>
              {typeof trace.durationMs === 'number' && (
                <span className="font-mono tabular-nums text-[#736C64]">
                  {trace.durationMs}ms
                </span>
              )}
              <span className="font-medium text-[#15803D]">ok</span>
            </>
          )}
          {trace.status === 'error' && (
            <span className="font-medium text-[#B91C1C]">blocked</span>
          )}
        </div>
      </button>

      {expanded && (
        <div className="grid grid-cols-1 gap-3 pb-3 pl-5 pr-2 sm:grid-cols-2">
          <div>
            <div className="mb-1 text-[11px] font-medium text-[#736C64]">Arguments</div>
            <pre className="max-h-44 overflow-auto rounded-lg border border-[#E7E3DC] bg-[#FAF9F7] p-2.5 font-mono text-[11px] leading-relaxed text-[#3D3832]">
              {JSON.stringify(trace.args, null, 2)}
            </pre>
          </div>
          <div>
            <div className="mb-1 text-[11px] font-medium text-[#736C64]">Response</div>
            <pre className="max-h-44 overflow-auto rounded-lg border border-[#E7E3DC] bg-[#FAF9F7] p-2.5 font-mono text-[11px] leading-relaxed text-[#3D3832]">
              {trace.result !== undefined ? JSON.stringify(trace.result, null, 2) : 'Pending...'}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

export function GenieView({
  user,
  messages,
  setMessages,
  onCartUpdated,
  onOrderPlaced,
  onOpenOrders,
  onNotify,
}: GenieViewProps) {
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [confirmingToken, setConfirmingToken] = useState<string | null>(null);
  const [openQrToken, setOpenQrToken] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, streaming]);

  const sendPrompt = async (rawPrompt: string) => {
    const prompt = rawPrompt.trim();
    if (!prompt || streaming) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: prompt,
      createdAt: new Date().toISOString(),
    };
    const assistantId = `a_${Date.now() + 1}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      toolTraces: [],
      dishes: [],
      orderPreview: null,
      placedOrder: null,
      createdAt: new Date().toISOString(),
    };

    const history = messages
      .filter((m) => m.content.trim() && !m.error)
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setInput('');
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamGenieMessage(
        prompt,
        history,
        {
          onToolStart: (ev) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      toolTraces: [
                        ...(m.toolTraces ?? []),
                        { id: ev.id, name: ev.name, args: ev.args, status: 'running' },
                      ],
                    }
                  : m
              )
            );
          },
          onToolResult: (ev) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      toolTraces: (m.toolTraces ?? []).map((t) =>
                        t.id === ev.id
                          ? {
                              ...t,
                              status: ev.ok ? 'ok' : 'error',
                              durationMs: ev.durationMs,
                              summary: ev.summary,
                              result: ev.result,
                            }
                          : t
                      ),
                    }
                  : m
              )
            );
          },
          onCartUpdated: (cart) => onCartUpdated(cart),
          onDishes: (dishes) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, dishes } : m))
            );
          },
          onOrderPreview: (preview) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, orderPreview: preview } : m))
            );
          },
          onOrderPlaced: (order) => {
            onOrderPlaced(order);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, placedOrder: order, orderPreview: null } : m))
            );
          },
          onDelta: (text) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + text } : m
              )
            );
          },
          onError: (errMsg) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, error: errMsg } : m))
            );
          },
          onDone: () => {
            setStreaming(false);
          },
        },
        controller.signal
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : 'Stream interrupted.';
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, error: msg } : m))
        );
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const handleQuickAdd = async (dish: Dish) => {
    try {
      const res = await api.addToCart({ dishId: dish.id, quantity: 1 });
      if (res.ok) {
        onCartUpdated(res.cart);
        onNotify(`Added ${dish.name} to cart.`, 'success');
      } else {
        onNotify(res.error || 'Could not add dish.', 'error');
      }
    } catch (err) {
      const data = (err as { data?: { code?: string; error?: string } }).data;
      if (data?.code === 'RESTAURANT_CONFLICT') {
        try {
          const replaced = await api.addToCart({ dishId: dish.id, quantity: 1, replaceCart: true });
          onCartUpdated(replaced.cart);
          onNotify(`Switched cart to ${dish.restaurantName}.`, 'success');
          return;
        } catch (nested) {
          onNotify(nested instanceof Error ? nested.message : 'Could not switch restaurant.', 'error');
          return;
        }
      }
      onNotify(err instanceof Error ? err.message : 'Could not add dish.', 'error');
    }
  };

  const handleConfirmPreview = async (messageId: string, preview: OrderPreview) => {
    setConfirmingToken(preview.quoteToken);
    try {
      const res = await api.placeOrder({
        confirm: true,
        quoteToken: preview.quoteToken,
        paymentMethod: preview.paymentMethod,
        paymentMethodId: preview.paymentMethodId,
        autoSimulate: true,
      });
      if (res.ok && res.order) {
        onOrderPlaced(res.order);
        const fresh = await api.getCart();
        onCartUpdated(fresh.cart);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId ? { ...m, orderPreview: null, placedOrder: res.order! } : m
          )
        );
        onNotify(`Order ${res.order.id} confirmed.`, 'success');
      } else {
        onNotify(res.error || 'Could not confirm order.', 'error');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Order placement failed.', 'error');
    } finally {
      setConfirmingToken(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#FAF9F7]">
      {/* Sub-toolbar when conversation is active */}
      {messages.length > 0 && (
        <div className="flex items-center justify-between border-b border-[#E7E3DC] bg-white px-6 py-2.5">
          <div className="text-xs text-[#5C564F]">
            <span>{user.name}</span>
            <span aria-hidden="true"> · </span>
            <span>{user.city}</span>
            <span aria-hidden="true"> · </span>
            <span>17 MCP tools active</span>
          </div>
          <button
            type="button"
            disabled={streaming}
            onClick={() => setMessages([])}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C564F] transition-colors hover:text-[#141210] disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>New chat</span>
          </button>
        </div>
      )}

      {/* Scrollable conversation area */}
      <div className="flex-1 overflow-y-auto">
        {messages.length === 0 ? (
          <div className="mx-auto flex max-w-4xl flex-col px-6 py-8 lg:py-10">
            {/* Editorial hero split */}
            <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
              <div className="flex flex-col justify-center lg:col-span-6">
                <p className="text-xs font-medium text-[#D9480F]">
                  Remote MCP food ordering · 6 Indian cities
                </p>
                <h1 className="mt-2 font-display text-3xl font-semibold leading-[1.1] tracking-tight text-[#141210] sm:text-4xl [text-wrap:balance]">
                  Order safely from any AI assistant.
                </h1>
                <p className="mt-3 text-sm leading-relaxed text-[#5C564F] max-w-[44ch]">
                  Genie calls the exact same Streamable HTTP <span className="font-mono text-xs text-[#141210]">/mcp</span> tools exposed to external assistants—checking spice, budget, ETA, and allergens before touching your cart.
                </p>
              </div>

              <div className="lg:col-span-6">
                <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl border border-[#E7E3DC] bg-[#ECE8E1] lg:h-full">
                  <img
                    src={HERO_IMAGE}
                    alt="Modern Indian meal spread with saffron biryani, paneer curry, crisp masala dosa, and chutneys"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
              </div>
            </div>

            {/* Prompt starters */}
            <div className="mt-8 border-t border-[#E7E3DC] pt-6">
              <div className="mb-3 text-xs font-medium text-[#736C64]">Try asking Genie</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendPrompt(prompt)}
                    className="group flex items-start justify-between gap-3 rounded-xl border border-[#E7E3DC] bg-white px-4 py-3.5 text-left text-sm leading-snug text-[#141210] transition-all hover:border-[#CFC8BC] hover:-translate-y-[1px]"
                  >
                    <span>{prompt}</span>
                    <ArrowUp className="mt-0.5 h-4 w-4 shrink-0 rotate-45 text-[#9C948A] transition-colors group-hover:text-[#D9480F]" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-6 px-6 py-6">
            {messages.map((msg) => (
              <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'space-y-3'}>
                {msg.role === 'user' ? (
                  <div className="max-w-[82%] rounded-xl bg-[#141210] px-4 py-2.5 text-sm leading-relaxed text-white">
                    {msg.content}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Visible MCP tool trace */}
                    {msg.toolTraces && msg.toolTraces.length > 0 && (
                      <div className="rounded-xl border border-[#E7E3DC] bg-white px-4 py-1">
                        <div className="border-b border-[#EFECE6] py-2 text-[11px] font-medium text-[#736C64]">
                          MCP tool calls ({msg.toolTraces.length})
                        </div>
                        {msg.toolTraces.map((trace) => (
                          <ToolTraceRow key={trace.id} trace={trace} />
                        ))}
                      </div>
                    )}

                    {/* Error state */}
                    {msg.error && (
                      <div className="flex items-start gap-2.5 rounded-xl border border-[#B91C1C]/25 bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{msg.error}</span>
                      </div>
                    )}

                    {/* Streaming assistant prose */}
                    {msg.content && (
                      <div className="whitespace-pre-wrap text-sm leading-relaxed text-[#141210]">
                        {msg.content}
                      </div>
                    )}

                    {/* Waiting state before first chunk */}
                    {!msg.content && !msg.error && streaming && (!msg.toolTraces || msg.toolTraces.length === 0) && (
                      <div className="text-xs text-[#736C64]">Calling Twiggy MCP tools...</div>
                    )}

                    {/* Inline matched dish cards */}
                    {msg.dishes && msg.dishes.length > 0 && (
                      <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                        {msg.dishes.slice(0, 4).map((dish) => (
                          <div
                            key={dish.id}
                            className="flex flex-col justify-between rounded-xl border border-[#E7E3DC] bg-white p-3.5"
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <h4 className="text-sm font-semibold leading-snug text-[#141210]">
                                  {dish.name}
                                </h4>
                                <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-[#141210]">
                                  ₹{dish.price}
                                </span>
                              </div>
                              <div className="mt-1 text-xs text-[#5C564F]">
                                {dish.restaurantName} · {dish.deliveryMinutes} min ·{' '}
                                <span className="capitalize">{dish.spiceLevel}</span>
                              </div>
                              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#736C64]">
                                {dish.description}
                              </p>
                            </div>

                            <div className="mt-3 flex items-center justify-between border-t border-[#EFECE6] pt-2.5">
                              <span className="text-xs text-[#166534]">
                                {dish.isVeg ? 'Veg' : 'Non-veg'}
                                {dish.allergens.length > 0
                                  ? ` · Contains ${dish.allergens.join(', ')}`
                                  : ' · Allergen-free'}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleQuickAdd(dish)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#E7E3DC] bg-[#FAF9F7] px-2.5 py-1 text-xs font-medium text-[#141210] transition-colors hover:border-[#D9480F] hover:text-[#D9480F]"
                              >
                                <Plus className="h-3 w-3" />
                                <span>Add</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Safety-gated Order Preview confirmation card */}
                    {msg.orderPreview && (
                      <div className="rounded-xl border border-[#D9480F]/35 bg-[#FFF8F5] p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-1.5 text-sm font-semibold text-[#141210]">
                              <ShieldCheck className="h-4 w-4 text-[#15803D]" />
                              <span>Confirm order before charging</span>
                            </div>
                            <p className="mt-1 text-xs text-[#5C564F]">
                              {msg.orderPreview.cart.restaurantName} · {msg.orderPreview.address.label} ({msg.orderPreview.address.area}, {msg.orderPreview.address.city}) · {msg.orderPreview.paymentLabel || msg.orderPreview.paymentMethod}
                            </p>
                          </div>
                          <span className="font-mono text-base font-semibold tabular-nums text-[#141210]">
                            ₹{msg.orderPreview.cart.total}
                          </span>
                        </div>

                        {msg.orderPreview.paymentMethod === 'UPI' &&
                          openQrToken === msg.orderPreview.quoteToken && (
                            <div className="mt-3 max-w-xs">
                              <UpiQrCard
                                amount={msg.orderPreview.cart.total}
                                note={`Twiggy ${msg.orderPreview.cart.restaurantName ?? 'Order'}`}
                                compact
                                onCopyNotify={(msgText) => onNotify(msgText, 'success')}
                              />
                            </div>
                          )}

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#F0D6C9] pt-3">
                          <span className="text-xs text-[#736C64]">
                            Safety gate requires explicit confirmation (<span className="font-mono">confirm: true</span>).
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            {msg.orderPreview.paymentMethod === 'UPI' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenQrToken((curr) =>
                                    curr === msg.orderPreview!.quoteToken
                                      ? null
                                      : msg.orderPreview!.quoteToken
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D9480F]/35 bg-white px-3 py-2 text-xs font-medium text-[#141210] transition-colors hover:bg-[#FAF9F7] whitespace-nowrap"
                              >
                                <QrCode className="h-3.5 w-3.5 text-[#D9480F]" />
                                <span>
                                  {openQrToken === msg.orderPreview.quoteToken
                                    ? 'Hide QR'
                                    : 'UPI QR'}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={confirmingToken === msg.orderPreview.quoteToken}
                              onClick={() => handleConfirmPreview(msg.id, msg.orderPreview!)}
                              className="rounded-lg bg-[#D9480F] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#B83B0A] whitespace-nowrap shrink-0 disabled:opacity-60"
                            >
                              {confirmingToken === msg.orderPreview.quoteToken
                                ? 'Placing...'
                                : `Confirm & pay ₹${msg.orderPreview.cart.total}`}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Placed order receipt link */}
                    {msg.placedOrder && (
                      <div className="flex items-center justify-between rounded-xl border border-[#15803D]/30 bg-[#F0FDF4] px-4 py-3 text-xs">
                        <div>
                          <div className="font-semibold text-[#166534]">
                            Order {msg.placedOrder.id} confirmed · ₹{msg.placedOrder.total}
                          </div>
                          <div className="mt-0.5 text-[#166534]/80">
                            {msg.placedOrder.restaurantName} · ETA {msg.placedOrder.estimatedDeliveryMinutes} min
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={onOpenOrders}
                          className="rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534]"
                        >
                          Track order
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            <div ref={scrollEndRef} />
          </div>
        )}
      </div>

      {/* Bottom composer */}
      <div className="border-t border-[#E7E3DC] bg-white px-6 py-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt(input);
          }}
          className="mx-auto flex max-w-3xl items-center gap-2.5 rounded-xl border border-[#DDD7CD] bg-[#FAF9F7] px-3.5 py-2 focus-within:border-[#D9480F] focus-within:bg-white transition-colors"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask Genie in ${user.city} (e.g. "spicy veg under ₹300, no peanuts, ≤30 min")`}
            className="min-w-0 flex-1 bg-transparent py-1 text-sm text-[#141210] placeholder:text-[#8E867D] focus:outline-none"
          />
          {streaming ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#141210] text-white transition-colors hover:bg-[#2B2723]"
              aria-label="Stop response"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#D9480F] text-white transition-colors hover:bg-[#B83B0A] disabled:bg-[#DDD7CD] disabled:text-[#8E867D]"
              aria-label="Send message"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
