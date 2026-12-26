import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { Router } from 'express';
import type {
  Allergen,
  McpToolDefinition,
  PaymentMethod,
  SpiceLevel,
  UserProfile,
} from '../src/types/domain.ts';
import { ALL_ALLERGENS, CITIES } from '../src/types/domain.ts';
import { store } from './store.ts';

export const MCP_PROTOCOL_VERSION = '2025-03-26';

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_user_profile',
    description:
      "Fetch the authenticated user's city, dietary preferences (vegetarian/vegan/jain/gluten-free), declared allergens, max budget, spice preference, and saved delivery addresses.",
    inputSchema: { type: 'object', properties: {} },
    safetyCategory: 'read',
  },
  {
    name: 'search_restaurants',
    description:
      'Search restaurants across the 6 Twiggy cities with optional cuisine, delivery time, rating, pure-veg, and sort filters.',
    inputSchema: {
      type: 'object',
      properties: {
        city: { type: 'string', enum: [...CITIES, 'All'], description: 'City name. Defaults to user city.' },
        query: { type: 'string', description: 'Search keyword for restaurant name, area, or dish.' },
        cuisine: { type: 'string', description: 'Cuisine filter such as South Indian, Asian, Biryani, Street Food.' },
        max_delivery_minutes: { type: 'number', description: 'Maximum delivery time in minutes.' },
        min_rating: { type: 'number', description: 'Minimum rating (e.g. 4.5).' },
        veg_only: { type: 'boolean', description: 'Filter to pure vegetarian restaurants only.' },
        open_only: { type: 'boolean', description: 'Filter to currently open restaurants.' },
        sort_by: { type: 'string', enum: ['rating', 'delivery_time', 'cost_low', 'cost_high'] },
      },
    },
    safetyCategory: 'read',
  },
  {
    name: 'get_restaurant_menu',
    description:
      'Retrieve a restaurant menu with safety checks annotated against the authenticated user profile and optional price, spice, veg, and allergen filters.',
    inputSchema: {
      type: 'object',
      properties: {
        restaurant_id: { type: 'string', description: 'Restaurant ID from search_restaurants (e.g. res_blr_1).' },
        veg_only: { type: 'boolean' },
        max_price: { type: 'number', description: 'Maximum dish price in INR (₹).' },
        spice_level: { type: 'string', enum: ['mild', 'medium', 'spicy', 'extra-spicy'] },
        exclude_allergens: {
          type: 'array',
          items: { type: 'string', enum: ALL_ALLERGENS },
          description: 'Additional allergens to filter out.',
        },
        query: { type: 'string' },
      },
      required: ['restaurant_id'],
    },
    safetyCategory: 'read',
  },
  {
    name: 'search_dishes',
    description:
      'Cross-restaurant dish search enforcing dietary & allergen safety. Ideal for queries like "something spicy under ₹300 arriving in 30 min, no peanuts, vegetarian".',
    inputSchema: {
      type: 'object',
      properties: {
        city: { type: 'string', enum: [...CITIES, 'All'], description: 'City name. Defaults to user city.' },
        query: { type: 'string', description: 'Optional dish or cuisine keyword (e.g. paneer, noodles, dosa, biryani).' },
        cuisine: { type: 'string' },
        veg_only: { type: 'boolean', description: 'Require vegetarian dishes.' },
        vegan_only: { type: 'boolean', description: 'Require vegan dishes.' },
        max_price: { type: 'number', description: 'Maximum price per dish in INR (₹).' },
        max_delivery_minutes: { type: 'number', description: 'Maximum delivery ETA in minutes.' },
        spice_level: { type: 'string', enum: ['mild', 'medium', 'spicy', 'extra-spicy'] },
        exclude_allergens: {
          type: 'array',
          items: { type: 'string', enum: ALL_ALLERGENS },
          description: 'Allergens that MUST be excluded (always merged with user profile allergens).',
        },
        sort_by: { type: 'string', enum: ['rating', 'price_low', 'price_high', 'delivery_time'] },
        limit: { type: 'number', description: 'Max number of results (1-25).' },
      },
    },
    safetyCategory: 'read',
  },
  {
    name: 'check_dish_safety',
    description:
      'Audit a single dish against the user profile and optional extra allergen/dietary rules before adding it to cart.',
    inputSchema: {
      type: 'object',
      properties: {
        dish_id: { type: 'string', description: 'Dish ID to audit.' },
        exclude_allergens: { type: 'array', items: { type: 'string', enum: ALL_ALLERGENS } },
        veg_only: { type: 'boolean' },
        vegan_only: { type: 'boolean' },
      },
      required: ['dish_id'],
    },
    safetyCategory: 'read',
  },
  {
    name: 'get_cart',
    description: 'Return the authenticated user cart with itemized totals, delivery fee, GST, discount, and allergen safety audit.',
    inputSchema: { type: 'object', properties: {} },
    safetyCategory: 'read',
  },
  {
    name: 'add_to_cart',
    description:
      'Add a dish to the active cart. Server enforces allergen and dietary safety guards and single-restaurant cart checks.',
    inputSchema: {
      type: 'object',
      properties: {
        dish_id: { type: 'string', description: 'Exact dish ID to add.' },
        quantity: { type: 'number', description: 'Quantity (1-20). Defaults to 1.' },
        instructions: { type: 'string', description: 'Optional kitchen note (e.g. "extra spicy, strictly no peanuts").' },
        replace_cart: { type: 'boolean', description: 'Set true to clear items from a different restaurant and switch.' },
        override_allergen_warning: {
          type: 'boolean',
          description: 'Leave false. Only set true if the user explicitly confirms overriding a safety alert.',
        },
      },
      required: ['dish_id'],
    },
    safetyCategory: 'safety-gated',
  },
  {
    name: 'update_cart_item',
    description: 'Update quantity (0 removes item) or kitchen instructions for an item already in the cart.',
    inputSchema: {
      type: 'object',
      properties: {
        dish_id: { type: 'string' },
        quantity: { type: 'number' },
        instructions: { type: 'string' },
      },
      required: ['dish_id', 'quantity'],
    },
    safetyCategory: 'write',
  },
  {
    name: 'clear_cart',
    description: 'Empty the authenticated user cart.',
    inputSchema: { type: 'object', properties: {} },
    safetyCategory: 'write',
  },
  {
    name: 'apply_coupon',
    description: 'Apply or remove a promo code (valid codes: TWIGGY50, SPICE100, FREEDEL, FIRST15).',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Promo code string, or empty string to remove.' },
      },
      required: ['code'],
    },
    safetyCategory: 'write',
  },
  {
    name: 'list_payment_methods',
    description:
      'List saved masked payment methods (UPI IDs, tokenized cards ending in last 4 digits, Cash on Delivery) for the authenticated user.',
    inputSchema: { type: 'object', properties: {} },
    safetyCategory: 'read',
  },
  {
    name: 'get_order_preview',
    description:
      'Generate a safety-verified order preview quote with final itemized total, ETA, address, payment method, and quote_token before asking user to confirm payment.',
    inputSchema: {
      type: 'object',
      properties: {
        address_id: { type: 'string' },
        payment_method: { type: 'string', enum: ['UPI', 'CARD', 'COD'] },
        payment_method_id: { type: 'string', description: 'Optional saved payment method ID from list_payment_methods.' },
      },
    },
    safetyCategory: 'read',
  },
  {
    name: 'place_order',
    description:
      'Safety-gated checkout. Places the order ONLY when confirm=true after explicit user confirmation. Clears the cart and starts the order-status simulator.',
    inputSchema: {
      type: 'object',
      properties: {
        confirm: { type: 'boolean', description: 'Must be true after explicit user confirmation.' },
        quote_token: { type: 'string', description: 'Optional quote_token from get_order_preview.' },
        address_id: { type: 'string' },
        payment_method: { type: 'string', enum: ['UPI', 'CARD', 'COD'] },
        payment_method_id: { type: 'string' },
        auto_simulate: { type: 'boolean', description: 'Automatically advance order stages every ~9 seconds.' },
      },
      required: ['confirm'],
    },
    safetyCategory: 'safety-gated',
  },
  {
    name: 'get_order_status',
    description: 'Fetch real-time status, delivery partner details, safety audit, and timeline for an order.',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string', description: 'Order ID such as TWG-8425.' },
      },
      required: ['order_id'],
    },
    safetyCategory: 'read',
  },
  {
    name: 'list_orders',
    description: 'List active and past orders for the authenticated user.',
    inputSchema: { type: 'object', properties: {} },
    safetyCategory: 'read',
  },
  {
    name: 'advance_order_status',
    description: 'Order simulator tool: advance an active order to the next lifecycle stage (confirmed -> preparing -> out_for_delivery -> delivered).',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string' },
      },
      required: ['order_id'],
    },
    safetyCategory: 'write',
  },
  {
    name: 'cancel_order',
    description: 'Cancel an order if it is still in confirmed or preparing status.',
    inputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string' },
      },
      required: ['order_id'],
    },
    safetyCategory: 'safety-gated',
  },
];

export const MCP_RESOURCES = [
  {
    uri: 'twiggy://profile',
    name: 'Active User Profile & Safety Rules',
    description: 'Current user city, dietary preferences, allergens, and addresses.',
    mimeType: 'application/json',
  },
  {
    uri: 'twiggy://cart',
    name: 'Active Shopping Cart',
    description: 'Live cart items, totals, coupon status, and allergen checks.',
    mimeType: 'application/json',
  },
  {
    uri: 'twiggy://cities',
    name: 'Supported Cities',
    description: 'The 6 cities covered by Twiggy commerce catalog.',
    mimeType: 'application/json',
  },
  {
    uri: 'twiggy://coupons',
    name: 'Active Promo Codes',
    description: 'Valid promo codes with minimum order thresholds.',
    mimeType: 'application/json',
  },
];

export const MCP_PROMPTS = [
  {
    name: 'find_safe_meal',
    description: 'Find a dish matching spice, budget, ETA, dietary, and allergen constraints safely.',
    arguments: [
      { name: 'spice_level', description: 'mild | medium | spicy | extra-spicy', required: false },
      { name: 'max_price', description: 'Max budget in INR (e.g. 300)', required: false },
      { name: 'max_delivery_minutes', description: 'Max ETA in minutes (e.g. 30)', required: false },
      { name: 'exclude_allergens', description: 'Comma-separated allergens (e.g. peanuts)', required: false },
    ],
  },
  {
    name: 'reorder_favorite',
    description: 'Review past orders and prepare a safe reorder preview.',
    arguments: [],
  },
];

export interface McpToolExecutionResult {
  ok: boolean;
  summary: string;
  data: unknown;
}

export function executeMcpTool(
  user: UserProfile,
  toolName: string,
  rawArgs: Record<string, unknown> = {}
): McpToolExecutionResult {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};

  switch (toolName) {
    case 'get_user_profile': {
      return {
        ok: true,
        summary: `${user.name} · ${user.city} · ${user.dietaryPreferences.join(', ') || 'No dietary restriction'} · Allergens: ${user.allergens.join(', ') || 'none'}`,
        data: user,
      };
    }

    case 'search_restaurants': {
      const city = typeof args.city === 'string' && args.city ? args.city : user.city;
      const restaurants = store.searchRestaurants({
        city,
        query: typeof args.query === 'string' ? args.query : undefined,
        cuisine: typeof args.cuisine === 'string' ? args.cuisine : undefined,
        maxDeliveryMinutes:
          typeof args.max_delivery_minutes === 'number' ? args.max_delivery_minutes : undefined,
        minRating: typeof args.min_rating === 'number' ? args.min_rating : undefined,
        vegOnly: typeof args.veg_only === 'boolean' ? args.veg_only : undefined,
        openOnly: typeof args.open_only === 'boolean' ? args.open_only : true,
        sortBy:
          typeof args.sort_by === 'string'
            ? (args.sort_by as 'rating' | 'delivery_time' | 'cost_low' | 'cost_high')
            : undefined,
      });
      return {
        ok: true,
        summary: `Found ${restaurants.length} restaurant${restaurants.length === 1 ? '' : 's'} in ${city}`,
        data: { city, count: restaurants.length, restaurants },
      };
    }

    case 'get_restaurant_menu': {
      const restaurantId = String(args.restaurant_id || '');
      const excludeAllergens = Array.isArray(args.exclude_allergens)
        ? (args.exclude_allergens.filter((a) => ALL_ALLERGENS.includes(a as Allergen)) as Allergen[])
        : undefined;
      const menu = store.getRestaurantWithMenu(restaurantId, user, {
        vegOnly: typeof args.veg_only === 'boolean' ? args.veg_only : undefined,
        maxPrice: typeof args.max_price === 'number' ? args.max_price : undefined,
        spiceLevel:
          typeof args.spice_level === 'string' ? (args.spice_level as SpiceLevel) : undefined,
        excludeAllergens,
        query: typeof args.query === 'string' ? args.query : undefined,
      });
      if (!menu) {
        return {
          ok: false,
          summary: `Restaurant "${restaurantId}" not found`,
          data: { error: `Restaurant "${restaurantId}" not found.` },
        };
      }
      return {
        ok: true,
        summary: `Loaded ${menu.dishes.length} dishes from ${menu.restaurant.name}`,
        data: menu,
      };
    }

    case 'search_dishes': {
      const city = typeof args.city === 'string' && args.city ? args.city : user.city;
      const excludeAllergens = Array.isArray(args.exclude_allergens)
        ? (args.exclude_allergens.filter((a) => ALL_ALLERGENS.includes(a as Allergen)) as Allergen[])
        : undefined;
      const result = store.searchDishes(user, {
        city,
        query: typeof args.query === 'string' ? args.query : undefined,
        cuisine: typeof args.cuisine === 'string' ? args.cuisine : undefined,
        vegOnly: typeof args.veg_only === 'boolean' ? args.veg_only : undefined,
        veganOnly: typeof args.vegan_only === 'boolean' ? args.vegan_only : undefined,
        maxPrice: typeof args.max_price === 'number' ? args.max_price : undefined,
        maxDeliveryMinutes:
          typeof args.max_delivery_minutes === 'number' ? args.max_delivery_minutes : undefined,
        spiceLevel:
          typeof args.spice_level === 'string' ? (args.spice_level as SpiceLevel) : undefined,
        excludeAllergens,
        sortBy:
          typeof args.sort_by === 'string'
            ? (args.sort_by as 'rating' | 'price_low' | 'price_high' | 'delivery_time')
            : undefined,
        limit: typeof args.limit === 'number' ? args.limit : 10,
      });
      const excludedNote =
        result.excludedForSafety.length > 0
          ? ` · ${result.excludedForSafety.length} blocked by safety guard`
          : '';
      return {
        ok: true,
        summary: `Matched ${result.matches.length} safe dish${result.matches.length === 1 ? '' : 'es'} in ${city}${excludedNote}`,
        data: {
          city,
          appliedProfileAllergens: user.allergens,
          appliedProfileDiet: user.dietaryPreferences,
          count: result.matches.length,
          dishes: result.matches,
          excludedForSafety: result.excludedForSafety,
        },
      };
    }

    case 'check_dish_safety': {
      const dish = store.getDishById(String(args.dish_id || ''));
      if (!dish) {
        return {
          ok: false,
          summary: 'Dish not found',
          data: { error: `Dish "${String(args.dish_id || '')}" not found.` },
        };
      }
      const excludeAllergens = Array.isArray(args.exclude_allergens)
        ? (args.exclude_allergens.filter((a) => ALL_ALLERGENS.includes(a as Allergen)) as Allergen[])
        : undefined;
      const safety = store.checkDishSafety(dish, user, {
        excludeAllergens,
        vegOnly: typeof args.veg_only === 'boolean' ? args.veg_only : undefined,
        veganOnly: typeof args.vegan_only === 'boolean' ? args.vegan_only : undefined,
      });
      return {
        ok: true,
        summary: safety.safe
          ? `SAFE: ${dish.name}`
          : `BLOCKED: ${dish.name} (${safety.warnings.join(' ')})`,
        data: { dish, safety },
      };
    }

    case 'get_cart': {
      const cart = store.getCartSummary(user.id);
      return {
        ok: true,
        summary:
          cart.itemCount === 0
            ? 'Cart is empty'
            : `${cart.itemCount} item${cart.itemCount === 1 ? '' : 's'} from ${cart.restaurantName} · Total ₹${cart.total}`,
        data: cart,
      };
    }

    case 'add_to_cart': {
      const dishId = String(args.dish_id || '');
      const res = store.addToCart(user.id, {
        dishId,
        quantity: typeof args.quantity === 'number' ? args.quantity : 1,
        instructions: typeof args.instructions === 'string' ? args.instructions : undefined,
        replaceCart: args.replace_cart === true,
        overrideAllergenWarning: args.override_allergen_warning === true,
      });
      return {
        ok: res.ok,
        summary: res.ok
          ? `Added to cart · ${res.cart.itemCount} item${res.cart.itemCount === 1 ? '' : 's'} · Total ₹${res.cart.total}`
          : res.error || 'Could not add item',
        data: res,
      };
    }

    case 'update_cart_item': {
      const cart = store.updateCartItem(user.id, String(args.dish_id || ''), {
        quantity: typeof args.quantity === 'number' ? args.quantity : 1,
        instructions: typeof args.instructions === 'string' ? args.instructions : undefined,
      });
      return {
        ok: true,
        summary: `Updated cart · ${cart.itemCount} item${cart.itemCount === 1 ? '' : 's'} · Total ₹${cart.total}`,
        data: cart,
      };
    }

    case 'clear_cart': {
      const cart = store.clearCart(user.id);
      return { ok: true, summary: 'Cart cleared', data: cart };
    }

    case 'apply_coupon': {
      const res = store.applyCoupon(user.id, String(args.code || ''));
      return { ok: res.ok, summary: res.message, data: res };
    }

    case 'list_payment_methods': {
      const methods = store.listPaymentMethods(user.id);
      return {
        ok: true,
        summary: `${methods.length} saved payment method${methods.length === 1 ? '' : 's'}`,
        data: { count: methods.length, paymentMethods: methods },
      };
    }

    case 'get_order_preview': {
      const res = store.createOrderPreview(user.id, {
        addressId: typeof args.address_id === 'string' ? args.address_id : undefined,
        paymentMethod:
          typeof args.payment_method === 'string'
            ? (args.payment_method as PaymentMethod)
            : undefined,
        paymentMethodId:
          typeof args.payment_method_id === 'string' ? args.payment_method_id : undefined,
      });
      return {
        ok: res.ok,
        summary: res.ok && res.preview
          ? `Preview ready: ₹${res.preview.cart.total} via ${res.preview.paymentLabel} (awaiting confirmation)`
          : res.error || 'Preview unavailable',
        data: res,
      };
    }

    case 'place_order': {
      const res = store.placeOrder(user.id, {
        confirm: args.confirm === true,
        quoteToken: typeof args.quote_token === 'string' ? args.quote_token : undefined,
        addressId: typeof args.address_id === 'string' ? args.address_id : undefined,
        paymentMethod:
          typeof args.payment_method === 'string'
            ? (args.payment_method as PaymentMethod)
            : undefined,
        paymentMethodId:
          typeof args.payment_method_id === 'string' ? args.payment_method_id : undefined,
        autoSimulate: typeof args.auto_simulate === 'boolean' ? args.auto_simulate : true,
      });
      return {
        ok: res.ok,
        summary:
          res.ok && res.order
            ? `Order ${res.order.id} confirmed · ₹${res.order.total} via ${res.order.paymentLabel || res.order.paymentMethod}`
            : res.error || 'Order requires confirmation',
        data: res,
      };
    }

    case 'get_order_status': {
      const order = store.getOrder(user.id, String(args.order_id || ''));
      if (!order) {
        return {
          ok: false,
          summary: `Order "${String(args.order_id || '')}" not found`,
          data: { error: 'Order not found.' },
        };
      }
      return {
        ok: true,
        summary: `${order.id}: ${order.status.replace(/_/g, ' ')}`,
        data: order,
      };
    }

    case 'list_orders': {
      const orders = store.listOrders(user.id);
      return {
        ok: true,
        summary: `${orders.length} order${orders.length === 1 ? '' : 's'} found`,
        data: { count: orders.length, orders },
      };
    }

    case 'advance_order_status': {
      const res = store.advanceOrderStatus(user.id, String(args.order_id || ''));
      return {
        ok: res.ok,
        summary:
          res.ok && res.order
            ? `${res.order.id} advanced to ${res.order.status.replace(/_/g, ' ')}`
            : res.error || 'Unable to advance order',
        data: res,
      };
    }

    case 'cancel_order': {
      const res = store.cancelOrder(user.id, String(args.order_id || ''));
      return {
        ok: res.ok,
        summary: res.ok && res.order ? `${res.order.id} cancelled` : res.error || 'Cannot cancel order',
        data: res,
      };
    }

    default:
      return {
        ok: false,
        summary: `Unknown MCP tool: ${toolName}`,
        data: { error: `Tool "${toolName}" is not registered on Twiggy MCP Server.` },
      };
  }
}

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

function handleJsonRpc(msg: JsonRpcRequest, user: UserProfile): JsonRpcResponse | null {
  const id = msg.id ?? null;
  const isNotification = msg.id === undefined;

  if (msg.method === 'notifications/initialized' || msg.method === 'notifications/cancelled') {
    return null;
  }

  switch (msg.method) {
    case 'initialize': {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: {
            name: 'twiggy-mcp-server',
            version: '1.0.0',
          },
          instructions: `Authenticated as ${user.name} (${user.city}). Dietary preferences: ${user.dietaryPreferences.join(', ') || 'none'}. Declared allergens: ${user.allergens.join(', ') || 'none'}. Always check allergens and require confirm=true before place_order.`,
        },
      };
    }

    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };

    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: MCP_TOOLS.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
          })),
        },
      };

    case 'tools/call': {
      const name = String(msg.params?.name || '');
      const toolArgs = (msg.params?.arguments as Record<string, unknown>) || {};
      if (!name) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Missing required parameter: name' },
        };
      }
      const outcome = executeMcpTool(user, name, toolArgs);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify(outcome.data, null, 2),
            },
          ],
          structuredContent: outcome.data,
          isError: !outcome.ok,
        },
      };
    }

    case 'resources/list':
      return { jsonrpc: '2.0', id, result: { resources: MCP_RESOURCES } };

    case 'resources/read': {
      const uri = String(msg.params?.uri || '');
      let payload: unknown;
      if (uri === 'twiggy://profile') payload = user;
      else if (uri === 'twiggy://cart') payload = store.getCartSummary(user.id);
      else if (uri === 'twiggy://cities') payload = CITIES;
      else if (uri === 'twiggy://coupons') payload = store.coupons;
      else {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32002, message: `Resource not found: ${uri}` },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(payload, null, 2),
            },
          ],
        },
      };
    }

    case 'prompts/list':
      return { jsonrpc: '2.0', id, result: { prompts: MCP_PROMPTS } };

    case 'prompts/get': {
      const name = String(msg.params?.name || '');
      const pArgs = (msg.params?.arguments as Record<string, string>) || {};
      if (name === 'find_safe_meal') {
        const parts = [
          `Find a ${pArgs.spice_level || 'spicy'} meal in ${user.city}`,
          pArgs.max_price ? `under ₹${pArgs.max_price}` : user.maxBudget ? `under ₹${user.maxBudget}` : '',
          pArgs.max_delivery_minutes ? `arriving within ${pArgs.max_delivery_minutes} minutes` : '',
          user.dietaryPreferences.length ? `matching ${user.dietaryPreferences.join(', ')}` : '',
          user.allergens.length || pArgs.exclude_allergens
            ? `with NO ${[...user.allergens, pArgs.exclude_allergens || ''].filter(Boolean).join(', ')}`
            : '',
        ].filter(Boolean);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            description: 'Safe meal discovery prompt',
            messages: [
              {
                role: 'user',
                content: { type: 'text', text: `${parts.join(', ')}. Show me the safest verified options before adding to cart.` },
              },
            ],
          },
        };
      }
      if (name === 'reorder_favorite') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            description: 'Reorder favorite safe meal',
            messages: [
              {
                role: 'user',
                content: { type: 'text', text: 'Check my past orders, confirm safety against my current allergen profile, and show me an order preview before placing.' },
              },
            ],
          },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: `Prompt not found: ${name}` },
      };
    }

    default:
      if (isNotification) return null;
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${msg.method}` },
      };
  }
}

export function createMcpRouter(): Router {
  const router = Router();
  const activeSessions = new Map<string, { userId: string; createdAt: number }>();

  const requireAuth = (req: Request, res: Response): UserProfile | null => {
    const auth = store.authenticateBearer(req.headers.authorization);
    if (!auth) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="twiggy-mcp"');
      res.status(401).json({
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32001,
          message: 'Unauthorized: provide Authorization: Bearer <your_twiggy_mcp_token>.',
        },
      });
      return null;
    }
    return auth.user;
  };

  // Streamable HTTP POST /mcp (JSON-RPC 2.0)
  router.post('/', (req: Request, res: Response) => {
    const user = requireAuth(req, res);
    if (!user) return;

    const incomingSession = req.headers['mcp-session-id'];
    let sessionId = typeof incomingSession === 'string' && incomingSession.trim()
      ? incomingSession.trim()
      : crypto.randomUUID();

    if (incomingSession && typeof incomingSession === 'string') {
      const existing = activeSessions.get(incomingSession);
      if (existing && existing.userId !== user.id) {
        res.status(403).json({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32003, message: 'Session does not belong to this authenticated user.' },
        });
        return;
      }
    }

    activeSessions.set(sessionId, { userId: user.id, createdAt: Date.now() });
    res.setHeader('Mcp-Session-Id', sessionId);

    const body = req.body;
    const wantsSse = String(req.headers.accept || '').includes('text/event-stream');

    if (Array.isArray(body)) {
      const responses = body
        .map((item) => handleJsonRpc(item as JsonRpcRequest, user))
        .filter((r): r is JsonRpcResponse => r !== null);
      if (responses.length === 0) {
        res.status(202).end();
        return;
      }
      if (wantsSse && !String(req.headers.accept || '').includes('application/json')) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        for (const r of responses) {
          res.write(`event: message\ndata: ${JSON.stringify(r)}\n\n`);
        }
        res.end();
        return;
      }
      res.json(responses);
      return;
    }

    if (!body || typeof body !== 'object' || body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
      res.status(400).json({
        jsonrpc: '2.0',
        id: body?.id ?? null,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' },
      });
      return;
    }

    const response = handleJsonRpc(body as JsonRpcRequest, user);
    if (!response) {
      res.status(202).end();
      return;
    }

    if (wantsSse && !String(req.headers.accept || '').includes('application/json')) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.write(`event: message\ndata: ${JSON.stringify(response)}\n\n`);
      res.end();
      return;
    }

    res.json(response);
  });

  // Streamable HTTP GET /mcp (SSE channel for server notifications / ping)
  router.get('/', (req: Request, res: Response) => {
    const user = requireAuth(req, res);
    if (!user) return;

    const wantsSse = String(req.headers.accept || '').includes('text/event-stream');
    if (!wantsSse) {
      res.json({
        server: 'twiggy-mcp-server',
        version: '1.0.0',
        transport: 'streamable-http',
        protocolVersion: MCP_PROTOCOL_VERSION,
        authenticatedUser: user.email,
        toolCount: MCP_TOOLS.length,
        resourceCount: MCP_RESOURCES.length,
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(
      `event: message\ndata: ${JSON.stringify({
        jsonrpc: '2.0',
        method: 'notifications/message',
        params: { level: 'info', data: `Connected to Twiggy MCP as ${user.email}` },
      })}\n\n`
    );

    const keepAlive = setInterval(() => {
      res.write(`: ping\n\n`);
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
    });
  });

  // Streamable HTTP DELETE /mcp (terminate session)
  router.delete('/', (req: Request, res: Response) => {
    const user = requireAuth(req, res);
    if (!user) return;
    const sid = req.headers['mcp-session-id'];
    if (typeof sid === 'string') {
      const existing = activeSessions.get(sid);
      if (existing && existing.userId === user.id) {
        activeSessions.delete(sid);
      }
    }
    res.status(204).end();
  });

  return router;
}
