import type {
  Allergen,
  CartSummary,
  City,
  Coupon,
  DietaryTag,
  Dish,
  McpToolDefinition,
  Order,
  OrderPreview,
  PaymentMethod,
  Restaurant,
  SafetyCheck,
  SavedPaymentMethod,
  SpiceLevel,
  UserProfile,
} from '../types/domain';

// Session token is held strictly in JS memory — never persisted to localStorage/sessionStorage.
let memorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function getSessionToken(): string | null {
  return memorySessionToken;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memorySessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  }

  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = { error: text || `Request failed (${res.status})` };
  }

  if (!res.ok) {
    const err = new Error(String(json.error || `Request failed (${res.status})`)) as Error & {
      status?: number;
      data?: unknown;
    };
    err.status = res.status;
    err.data = json;
    throw err;
  }

  return json as T;
}

export interface DemoAccountSummary {
  id: string;
  email: string;
  name: string;
  city: City;
  dietaryPreferences: DietaryTag[];
  allergens: Allergen[];
}

export interface AuthResponse {
  user: UserProfile;
  sessionToken: string;
  mcpToken: string;
}

export interface McpMetaResponse {
  endpoint: string;
  protocolVersion: string;
  tools: McpToolDefinition[];
  resources: Array<{ uri: string; name: string; description: string; mimeType: string }>;
  prompts: Array<{
    name: string;
    description: string;
    arguments: Array<{ name: string; description: string; required?: boolean }>;
  }>;
}

export const api = {
  health: () =>
    apiRequest<{
      ok: boolean;
      cities: number;
      restaurants: number;
      dishes: number;
      mcpTools: number;
      geminiConfigured: boolean;
    }>('/api/health'),

  listDemoAccounts: () =>
    apiRequest<{ accounts: DemoAccountSummary[] }>('/api/auth/demo-accounts'),

  loginDemo: async (userId: string): Promise<AuthResponse> => {
    const res = await apiRequest<AuthResponse>('/api/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
    setSessionToken(res.sessionToken);
    return res;
  },

  login: async (email: string, password: string): Promise<AuthResponse> => {
    const res = await apiRequest<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setSessionToken(res.sessionToken);
    return res;
  },

  register: async (payload: {
    name: string;
    email: string;
    password: string;
    city: City;
    dietaryPreferences: DietaryTag[];
    allergens: Allergen[];
  }): Promise<AuthResponse> => {
    const res = await apiRequest<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setSessionToken(res.sessionToken);
    return res;
  },

  logout: async (): Promise<void> => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setSessionToken(null);
  },

  me: () =>
    apiRequest<{ user: UserProfile; mcpToken: string; mcpEndpoint: string }>('/api/auth/me'),

  updateProfile: (patch: {
    name?: string;
    city?: City;
    dietaryPreferences?: DietaryTag[];
    allergens?: Allergen[];
    maxBudget?: number | null;
    preferredSpice?: SpiceLevel | 'any';
  }) =>
    apiRequest<{ user: UserProfile; cart: CartSummary }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  rotateMcpToken: () =>
    apiRequest<{ user: UserProfile; mcpToken: string; mcpEndpoint: string }>(
      '/api/auth/token/rotate',
      { method: 'POST' }
    ),

  coupons: () => apiRequest<{ coupons: Coupon[] }>('/api/coupons'),

  restaurants: (params: {
    city?: string;
    query?: string;
    cuisine?: string;
    vegOnly?: boolean;
    maxDeliveryMinutes?: number;
    sortBy?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params.city && params.city !== 'All') qs.set('city', params.city);
    if (params.query) qs.set('query', params.query);
    if (params.cuisine && params.cuisine !== 'All') qs.set('cuisine', params.cuisine);
    if (params.vegOnly) qs.set('vegOnly', 'true');
    if (params.maxDeliveryMinutes) qs.set('maxDeliveryMinutes', String(params.maxDeliveryMinutes));
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    return apiRequest<{ count: number; restaurants: Restaurant[] }>(`/api/restaurants?${qs.toString()}`);
  },

  restaurantMenu: (
    restaurantId: string,
    params?: { vegOnly?: boolean; maxPrice?: number; spiceLevel?: string; excludeAllergens?: Allergen[] }
  ) => {
    const qs = new URLSearchParams();
    if (params?.vegOnly) qs.set('vegOnly', 'true');
    if (params?.maxPrice) qs.set('maxPrice', String(params.maxPrice));
    if (params?.spiceLevel) qs.set('spiceLevel', params.spiceLevel);
    if (params?.excludeAllergens?.length) {
      qs.set('excludeAllergens', params.excludeAllergens.join(','));
    }
    return apiRequest<{ restaurant: Restaurant; dishes: Array<Dish & { safety?: SafetyCheck }> }>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}?${qs.toString()}`
    );
  },

  searchDishes: (params: {
    city?: string;
    query?: string;
    vegOnly?: boolean;
    maxPrice?: number;
    maxDeliveryMinutes?: number;
    spiceLevel?: string;
    excludeAllergens?: Allergen[];
  }) => {
    const qs = new URLSearchParams();
    if (params.city && params.city !== 'All') qs.set('city', params.city);
    if (params.query) qs.set('query', params.query);
    if (params.vegOnly) qs.set('vegOnly', 'true');
    if (params.maxPrice) qs.set('maxPrice', String(params.maxPrice));
    if (params.maxDeliveryMinutes) qs.set('maxDeliveryMinutes', String(params.maxDeliveryMinutes));
    if (params.spiceLevel) qs.set('spiceLevel', params.spiceLevel);
    if (params.excludeAllergens?.length) qs.set('excludeAllergens', params.excludeAllergens.join(','));
    return apiRequest<{
      count: number;
      matches: Array<Dish & { safety?: SafetyCheck }>;
      excludedForSafety: Array<{ id: string; name: string; restaurantName: string; reason: string }>;
    }>(`/api/dishes/search?${qs.toString()}`);
  },

  getCart: () => apiRequest<{ cart: CartSummary }>('/api/cart'),

  addToCart: (payload: {
    dishId: string;
    quantity?: number;
    instructions?: string;
    replaceCart?: boolean;
    overrideAllergenWarning?: boolean;
  }) =>
    apiRequest<{ ok: boolean; cart: CartSummary; error?: string; code?: string; safety?: SafetyCheck }>(
      '/api/cart/items',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  updateCartItem: (dishId: string, quantity: number) =>
    apiRequest<{ cart: CartSummary }>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),

  applyCoupon: (code: string) =>
    apiRequest<{ ok: boolean; message: string; cart: CartSummary }>('/api/cart/coupon', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  clearCart: () => apiRequest<{ cart: CartSummary }>('/api/cart', { method: 'DELETE' }),

  listPaymentMethods: () =>
    apiRequest<{ paymentMethods: SavedPaymentMethod[] }>('/api/payments'),

  addPaymentMethod: (payload: {
    type: PaymentMethod;
    label?: string;
    upiId?: string;
    cardNumber?: string;
    cardExpiry?: string;
    setDefault?: boolean;
  }) =>
    apiRequest<{ user: UserProfile; paymentMethod: SavedPaymentMethod }>('/api/payments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setDefaultPaymentMethod: (id: string) =>
    apiRequest<{ user: UserProfile; paymentMethods: SavedPaymentMethod[] }>(
      `/api/payments/${encodeURIComponent(id)}/default`,
      { method: 'PATCH' }
    ),

  removePaymentMethod: (id: string) =>
    apiRequest<{ user: UserProfile; paymentMethods: SavedPaymentMethod[] }>(
      `/api/payments/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  previewOrder: (payload?: {
    addressId?: string;
    paymentMethod?: PaymentMethod;
    paymentMethodId?: string;
  }) =>
    apiRequest<{ ok: boolean; preview?: OrderPreview; error?: string }>('/api/cart/preview', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  placeOrder: (payload: {
    confirm: boolean;
    quoteToken?: string;
    addressId?: string;
    paymentMethod?: PaymentMethod;
    paymentMethodId?: string;
    autoSimulate?: boolean;
  }) =>
    apiRequest<{ ok: boolean; order?: Order; preview?: OrderPreview; error?: string }>(
      '/api/orders',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  listOrders: () => apiRequest<{ orders: Order[] }>('/api/orders'),

  advanceOrder: (orderId: string) =>
    apiRequest<{ ok: boolean; order?: Order; error?: string }>(
      `/api/orders/${encodeURIComponent(orderId)}/advance`,
      { method: 'POST' }
    ),

  cancelOrder: (orderId: string) =>
    apiRequest<{ ok: boolean; order?: Order; error?: string }>(
      `/api/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: 'POST' }
    ),

  setOrderAuto: (orderId: string, enabled: boolean) =>
    apiRequest<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}/auto`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),

  mcpMeta: () => apiRequest<McpMetaResponse>('/api/mcp/meta'),

  callMcpRpc: async (
    mcpToken: string,
    payload: Record<string, unknown>,
    sessionId?: string | null
  ): Promise<{
    status: number;
    durationMs: number;
    sessionId: string | null;
    body: unknown;
  }> => {
    const started = performance.now();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${mcpToken}`,
    };
    if (sessionId) headers['Mcp-Session-Id'] = sessionId;

    const res = await fetch('/mcp', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    const durationMs = Math.round(performance.now() - started);
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Leave raw text if SSE or non-JSON
    }
    return {
      status: res.status,
      durationMs,
      sessionId: res.headers.get('Mcp-Session-Id'),
      body,
    };
  },
};

export interface GenieStreamHandlers {
  onToolStart: (ev: { id: string; name: string; args: Record<string, unknown> }) => void;
  onToolResult: (ev: {
    id: string;
    name: string;
    durationMs: number;
    ok: boolean;
    summary: string;
    result: unknown;
  }) => void;
  onCartUpdated: (cart: CartSummary) => void;
  onDishes: (dishes: Dish[]) => void;
  onOrderPreview: (preview: OrderPreview) => void;
  onOrderPlaced: (order: Order) => void;
  onDelta: (text: string) => void;
  onError: (message: string) => void;
  onDone: () => void;
}

export async function streamGenieMessage(
  message: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  handlers: GenieStreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch('/api/genie/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(memorySessionToken ? { Authorization: `Bearer ${memorySessionToken}` } : {}),
    },
    body: JSON.stringify({ message, history }),
    signal,
  });

  if (!res.ok || !res.body) {
    const text = await res.text();
    let msg = `Genie request failed (${res.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed.error) msg = parsed.error;
    } catch {
      if (text) msg = text;
    }
    handlers.onError(msg);
    handlers.onDone();
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      const lines = frame.split('\n');
      let eventName = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;

      try {
        const data = JSON.parse(dataStr);
        switch (eventName) {
          case 'tool_start':
            handlers.onToolStart(data);
            break;
          case 'tool_result':
            handlers.onToolResult(data);
            break;
          case 'cart_updated':
            handlers.onCartUpdated(data as CartSummary);
            break;
          case 'dishes':
            if (Array.isArray(data.dishes)) handlers.onDishes(data.dishes as Dish[]);
            break;
          case 'order_preview':
            handlers.onOrderPreview(data as OrderPreview);
            break;
          case 'order_placed':
            handlers.onOrderPlaced(data as Order);
            break;
          case 'delta':
            if (typeof data.text === 'string') handlers.onDelta(data.text);
            break;
          case 'error':
            handlers.onError(String(data.message || 'Unknown stream error'));
            break;
          case 'done':
            handlers.onDone();
            break;
        }
      } catch {
        // Skip malformed SSE frame
      }
    }
  }
}
