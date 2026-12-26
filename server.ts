import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import type { Allergen, City, DietaryTag, PaymentMethod, SpiceLevel, UserProfile } from './src/types/domain.ts';
import { ALL_ALLERGENS, CITIES } from './src/types/domain.ts';
import { streamGenieChat } from './server/genie.ts';
import { createMcpRouter, MCP_PROMPTS, MCP_PROTOCOL_VERSION, MCP_RESOURCES, MCP_TOOLS } from './server/mcp.ts';
import { store } from './server/store.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));

// Attach authenticated user when Bearer token is present (session OR MCP token)
interface AuthedRequest extends Request {
  authUser?: UserProfile;
  authType?: 'session' | 'mcp_token';
  rawBearer?: string;
}

function attachAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (header) {
    const res = store.authenticateBearer(header);
    if (res) {
      req.authUser = res.user;
      req.authType = res.authType;
      req.rawBearer = header.replace(/^Bearer\s+/i, '').trim();
    }
  }
  next();
}

function requireUser(req: AuthedRequest, res: Response, next: NextFunction): void {
  attachAuth(req, res, () => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required. Please sign in or select a test account.' });
      return;
    }
    next();
  });
}

function getBaseUrl(req: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
  return `${proto}://${host}`;
}

// ---- Health & MCP Discovery ----
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    service: 'twiggy-genie',
    cities: CITIES.length,
    restaurants: store.restaurants.length,
    dishes: store.dishes.length,
    mcpTools: MCP_TOOLS.length,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
});

app.get('/.well-known/mcp.json', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  res.json({
    name: 'twiggy-mcp-server',
    version: '1.0.0',
    protocolVersion: MCP_PROTOCOL_VERSION,
    description:
      'Twiggy remote Streamable HTTP MCP server for food discovery, allergen-safe cart management, and order tracking across 6 Indian cities.',
    endpoint: `${baseUrl}/mcp`,
    transport: 'streamable-http',
    authentication: {
      type: 'bearer',
      header: 'Authorization',
      scheme: 'Bearer <twiggy_mcp_token>',
    },
    tools: MCP_TOOLS.map((t) => ({
      name: t.name,
      description: t.description,
      safetyCategory: t.safetyCategory,
    })),
    resources: MCP_RESOURCES,
    prompts: MCP_PROMPTS,
  });
});

// ---- Mount Real Streamable HTTP MCP Server ----
app.use('/mcp', createMcpRouter());

// ---- Auth & Profile Routes ----
app.get('/api/auth/demo-accounts', (_req: Request, res: Response) => {
  res.json({ accounts: store.listDemoAccounts() });
});

app.post('/api/auth/demo', (req: Request, res: Response) => {
  try {
    const userId = String(req.body?.userId || 'usr_maya');
    const result = store.loginDemo(userId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Demo login failed.' });
  }
});

app.post('/api/auth/register', (req: Request, res: Response) => {
  try {
    const result = store.registerUser({
      name: String(req.body?.name || ''),
      email: String(req.body?.email || ''),
      password: String(req.body?.password || ''),
      city: req.body?.city as City | undefined,
      dietaryPreferences: Array.isArray(req.body?.dietaryPreferences)
        ? (req.body.dietaryPreferences as DietaryTag[])
        : undefined,
      allergens: Array.isArray(req.body?.allergens)
        ? (req.body.allergens as Allergen[])
        : undefined,
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Registration failed.' });
  }
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  try {
    const result = store.loginWithPassword(
      String(req.body?.email || ''),
      String(req.body?.password || '')
    );
    res.json(result);
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Invalid credentials.' });
  }
});

app.post('/api/auth/logout', attachAuth, (req: AuthedRequest, res: Response) => {
  if (req.rawBearer && req.authType === 'session') {
    store.logout(req.rawBearer);
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireUser, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  res.json({
    user,
    mcpToken: store.getOrIssueMcpToken(user.id),
    mcpEndpoint: `${getBaseUrl(req)}/mcp`,
  });
});

app.patch('/api/auth/profile', requireUser, (req: AuthedRequest, res: Response) => {
  try {
    const updated = store.updateProfile(req.authUser!.id, {
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
      city: typeof req.body?.city === 'string' ? (req.body.city as City) : undefined,
      dietaryPreferences: Array.isArray(req.body?.dietaryPreferences)
        ? (req.body.dietaryPreferences as DietaryTag[])
        : undefined,
      allergens: Array.isArray(req.body?.allergens)
        ? (req.body.allergens as Allergen[])
        : undefined,
      maxBudget:
        req.body?.maxBudget === null || typeof req.body?.maxBudget === 'number'
          ? req.body.maxBudget
          : undefined,
      preferredSpice:
        typeof req.body?.preferredSpice === 'string'
          ? (req.body.preferredSpice as SpiceLevel | 'any')
          : undefined,
    });
    res.json({
      user: updated,
      cart: store.getCartSummary(updated.id),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Profile update failed.' });
  }
});

app.post('/api/auth/token/rotate', requireUser, (req: AuthedRequest, res: Response) => {
  try {
    const result = store.rotateMcpToken(req.authUser!.id);
    res.json({ ...result, mcpEndpoint: `${getBaseUrl(req)}/mcp` });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Token rotation failed.' });
  }
});

// ---- Public Commerce Catalog API ----
app.get('/api/cities', (_req: Request, res: Response) => {
  const counts = CITIES.map((city) => ({
    city,
    restaurants: store.restaurants.filter((r) => r.city === city).length,
    dishes: store.dishes.filter((d) => d.city === city).length,
  }));
  res.json({ cities: counts });
});

app.get('/api/coupons', (_req: Request, res: Response) => {
  res.json({ coupons: store.coupons });
});

app.get('/api/restaurants', (req: Request, res: Response) => {
  const list = store.searchRestaurants({
    city: typeof req.query.city === 'string' ? req.query.city : undefined,
    query: typeof req.query.query === 'string' ? req.query.query : undefined,
    cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
    maxDeliveryMinutes: req.query.maxDeliveryMinutes
      ? Number(req.query.maxDeliveryMinutes)
      : undefined,
    minRating: req.query.minRating ? Number(req.query.minRating) : undefined,
    vegOnly: req.query.vegOnly === 'true',
    openOnly: req.query.openOnly === 'true',
    sortBy:
      typeof req.query.sortBy === 'string'
        ? (req.query.sortBy as 'rating' | 'delivery_time' | 'cost_low' | 'cost_high')
        : undefined,
  });
  res.json({ count: list.length, restaurants: list });
});

app.get('/api/restaurants/:id', attachAuth, (req: AuthedRequest, res: Response) => {
  const excludeAllergens =
    typeof req.query.excludeAllergens === 'string' && req.query.excludeAllergens.trim()
      ? (req.query.excludeAllergens
          .split(',')
          .map((s) => s.trim())
          .filter((s) => ALL_ALLERGENS.includes(s as Allergen)) as Allergen[])
      : undefined;

  const data = store.getRestaurantWithMenu(String(req.params.id), req.authUser ?? null, {
    vegOnly: req.query.vegOnly === 'true',
    maxPrice: req.query.maxPrice ? Number(req.query.maxPrice) : undefined,
    spiceLevel:
      typeof req.query.spiceLevel === 'string' && req.query.spiceLevel
        ? (req.query.spiceLevel as SpiceLevel)
        : undefined,
    excludeAllergens,
    query: typeof req.query.query === 'string' ? req.query.query : undefined,
  });

  if (!data) {
    res.status(404).json({ error: 'Restaurant not found.' });
    return;
  }
  res.json(data);
});

app.get('/api/dishes/search', attachAuth, (req: AuthedRequest, res: Response) => {
  const excludeAllergens =
    typeof req.query.excludeAllergens === 'string' && req.query.excludeAllergens.trim()
      ? (req.query.excludeAllergens
          .split(',')
          .map((s) => s.trim())
          .filter((s) => ALL_ALLERGENS.includes(s as Allergen)) as Allergen[])
      : undefined;

  const result = store.searchDishes(req.authUser ?? null, {
    city: typeof req.query.city === 'string' ? req.query.city : undefined,
    query: typeof req.query.query === 'string' ? req.query.query : undefined,
    cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
    vegOnly: req.query.vegOnly === 'true',
    veganOnly: req.query.veganOnly === 'true',
    maxPrice: req.query.maxPrice ? Number(req.query.maxPrice) : undefined,
    maxDeliveryMinutes: req.query.maxDeliveryMinutes
      ? Number(req.query.maxDeliveryMinutes)
      : undefined,
    spiceLevel:
      typeof req.query.spiceLevel === 'string' && req.query.spiceLevel
        ? (req.query.spiceLevel as SpiceLevel)
        : undefined,
    excludeAllergens,
    sortBy:
      typeof req.query.sortBy === 'string'
        ? (req.query.sortBy as 'rating' | 'price_low' | 'price_high' | 'delivery_time')
        : undefined,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.json({ count: result.matches.length, ...result });
});

app.get('/api/dishes/:id/safety', requireUser, (req: AuthedRequest, res: Response) => {
  const dish = store.getDishById(String(req.params.id));
  if (!dish) {
    res.status(404).json({ error: 'Dish not found.' });
    return;
  }
  res.json({
    dish,
    safety: store.checkDishSafety(dish, req.authUser!),
  });
});

// ---- Authenticated Cart API ----
app.get('/api/cart', requireUser, (req: AuthedRequest, res: Response) => {
  res.json({ cart: store.getCartSummary(req.authUser!.id) });
});

app.post('/api/cart/items', requireUser, (req: AuthedRequest, res: Response) => {
  const result = store.addToCart(req.authUser!.id, {
    dishId: String(req.body?.dishId || ''),
    quantity: typeof req.body?.quantity === 'number' ? req.body.quantity : 1,
    instructions: typeof req.body?.instructions === 'string' ? req.body.instructions : undefined,
    replaceCart: req.body?.replaceCart === true,
    overrideAllergenWarning: req.body?.overrideAllergenWarning === true,
  });
  res.status(result.ok ? 200 : 409).json(result);
});

app.patch('/api/cart/items/:dishId', requireUser, (req: AuthedRequest, res: Response) => {
  const cart = store.updateCartItem(req.authUser!.id, String(req.params.dishId), {
    quantity: Number(req.body?.quantity ?? 1),
    instructions: typeof req.body?.instructions === 'string' ? req.body.instructions : undefined,
  });
  res.json({ cart });
});

app.post('/api/cart/coupon', requireUser, (req: AuthedRequest, res: Response) => {
  const result = store.applyCoupon(req.authUser!.id, String(req.body?.code || ''));
  res.status(result.ok ? 200 : 400).json(result);
});

app.delete('/api/cart', requireUser, (req: AuthedRequest, res: Response) => {
  const cart = store.clearCart(req.authUser!.id);
  res.json({ cart });
});

// ---- Authenticated Saved Payment Methods API ----
app.get('/api/payments', requireUser, (req: AuthedRequest, res: Response) => {
  res.json({ paymentMethods: store.listPaymentMethods(req.authUser!.id) });
});

app.post('/api/payments', requireUser, (req: AuthedRequest, res: Response) => {
  try {
    const result = store.addPaymentMethod(req.authUser!.id, {
      type: String(req.body?.type || '').toUpperCase() as PaymentMethod,
      label: typeof req.body?.label === 'string' ? req.body.label : undefined,
      upiId: typeof req.body?.upiId === 'string' ? req.body.upiId : undefined,
      cardNumber: typeof req.body?.cardNumber === 'string' ? req.body.cardNumber : undefined,
      cardExpiry: typeof req.body?.cardExpiry === 'string' ? req.body.cardExpiry : undefined,
      setDefault: req.body?.setDefault === true,
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not save payment method.' });
  }
});

app.patch('/api/payments/:id/default', requireUser, (req: AuthedRequest, res: Response) => {
  try {
    const user = store.setDefaultPaymentMethod(req.authUser!.id, String(req.params.id));
    res.json({ user, paymentMethods: user.paymentMethods });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Payment method not found.' });
  }
});

app.delete('/api/payments/:id', requireUser, (req: AuthedRequest, res: Response) => {
  try {
    const user = store.removePaymentMethod(req.authUser!.id, String(req.params.id));
    res.json({ user, paymentMethods: user.paymentMethods });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Payment method not found.' });
  }
});

app.post('/api/cart/preview', requireUser, (req: AuthedRequest, res: Response) => {
  const result = store.createOrderPreview(req.authUser!.id, {
    addressId: typeof req.body?.addressId === 'string' ? req.body.addressId : undefined,
    paymentMethod:
      typeof req.body?.paymentMethod === 'string'
        ? (req.body.paymentMethod as PaymentMethod)
        : undefined,
    paymentMethodId:
      typeof req.body?.paymentMethodId === 'string' ? req.body.paymentMethodId : undefined,
  });
  res.status(result.ok ? 200 : 400).json(result);
});

// ---- Authenticated Orders & Simulator API ----
app.get('/api/orders', requireUser, (req: AuthedRequest, res: Response) => {
  res.json({ orders: store.listOrders(req.authUser!.id) });
});

app.post('/api/orders', requireUser, (req: AuthedRequest, res: Response) => {
  const result = store.placeOrder(req.authUser!.id, {
    confirm: req.body?.confirm === true,
    quoteToken: typeof req.body?.quoteToken === 'string' ? req.body.quoteToken : undefined,
    addressId: typeof req.body?.addressId === 'string' ? req.body.addressId : undefined,
    paymentMethod:
      typeof req.body?.paymentMethod === 'string'
        ? (req.body.paymentMethod as PaymentMethod)
        : undefined,
    paymentMethodId:
      typeof req.body?.paymentMethodId === 'string' ? req.body.paymentMethodId : undefined,
    autoSimulate: req.body?.autoSimulate !== false,
  });
  res.status(result.ok ? 201 : 400).json(result);
});

app.get('/api/orders/:id', requireUser, (req: AuthedRequest, res: Response) => {
  const order = store.getOrder(req.authUser!.id, String(req.params.id));
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  res.json({ order });
});

app.post('/api/orders/:id/advance', requireUser, (req: AuthedRequest, res: Response) => {
  const result = store.advanceOrderStatus(req.authUser!.id, String(req.params.id));
  res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/orders/:id/cancel', requireUser, (req: AuthedRequest, res: Response) => {
  const result = store.cancelOrder(req.authUser!.id, String(req.params.id));
  res.status(result.ok ? 200 : 400).json(result);
});

app.patch('/api/orders/:id/auto', requireUser, (req: AuthedRequest, res: Response) => {
  const order = store.setOrderAutoSimulate(
    req.authUser!.id,
    String(req.params.id),
    Boolean(req.body?.enabled)
  );
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  res.json({ order });
});

// ---- MCP Metadata Endpoint for Web Console ----
app.get('/api/mcp/meta', (req: Request, res: Response) => {
  res.json({
    endpoint: `${getBaseUrl(req)}/mcp`,
    protocolVersion: MCP_PROTOCOL_VERSION,
    tools: MCP_TOOLS,
    resources: MCP_RESOURCES,
    prompts: MCP_PROMPTS,
  });
});

// ---- Genie Streaming Chat Agent (SSE over @google/genai + MCP tools) ----
app.post('/api/genie/chat', requireUser, async (req: AuthedRequest, res: Response) => {
  const message = String(req.body?.message || '').trim();
  if (!message) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }
  const history = Array.isArray(req.body?.history)
    ? req.body.history
        .filter(
          (item: unknown): item is { role: 'user' | 'assistant'; content: string } =>
            Boolean(item) &&
            typeof item === 'object' &&
            ((item as { role?: string }).role === 'user' || (item as { role?: string }).role === 'assistant') &&
            typeof (item as { content?: unknown }).content === 'string'
        )
        .slice(-10)
    : [];

  await streamGenieChat({
    user: req.authUser!,
    message,
    history,
    res,
  });
});

// ---- Static / Vite Middleware ----
async function startServer(): Promise<void> {
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/mcp')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Twiggy Genie listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Twiggy Genie server:', err);
  process.exit(1);
});
