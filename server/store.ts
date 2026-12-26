import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  Address,
  Allergen,
  CartItem,
  CartSummary,
  City,
  Coupon,
  DietaryTag,
  Dish,
  Order,
  OrderPreview,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Restaurant,
  SafetyCheck,
  SavedPaymentMethod,
  SpiceLevel,
  UserProfile,
} from '../src/types/domain.ts';
import {
  ALL_ALLERGENS,
  ALL_DIETARY_TAGS,
  CITIES,
  ORDER_STAGE_SEQUENCE,
} from '../src/types/domain.ts';
import {
  buildInitialOrders,
  buildSeedDishes,
  SEED_COUPONS,
  SEED_DEMO_ACCOUNTS,
  SEED_RESTAURANTS,
} from './seed.ts';

interface StoredUser extends UserProfile {
  passwordHash: string | null;
  tokenHash: string | null;
}

interface StoredCartItem {
  dishId: string;
  quantity: number;
  instructions?: string;
}

interface StoredCart {
  restaurantId: string | null;
  items: StoredCartItem[];
  couponCode: string | null;
  updatedAt: string;
}

interface StoredQuote {
  token: string;
  userId: string;
  addressId: string;
  paymentMethod: PaymentMethod;
  paymentMethodId?: string;
  paymentLabel: string;
  total: number;
  expiresAt: number;
}

interface PersistedSnapshot {
  users: StoredUser[];
  carts: Record<string, StoredCart>;
  orders: Order[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'twiggy-store.json');

const DELIVERY_PARTNERS = [
  { name: 'Karthik M.', vehicle: 'EV Scooter · KA-03-EV-4120', phoneMasked: '+91 ••••• 3812' },
  { name: 'Rohan Desai', vehicle: 'EV Scooter · MH-02-EV-7741', phoneMasked: '+91 ••••• 9024' },
  { name: 'Imran Shaikh', vehicle: 'Bike · TS-09-FL-5508', phoneMasked: '+91 ••••• 6147' },
  { name: 'Suresh Nair', vehicle: 'EV Scooter · TN-07-EV-2319', phoneMasked: '+91 ••••• 1185' },
  { name: 'Vikram Joshi', vehicle: 'EV Scooter · DL-3S-EV-8892', phoneMasked: '+91 ••••• 4503' },
  { name: 'Pratik Pawar', vehicle: 'Bike · MH-12-PQ-6034', phoneMasked: '+91 ••••• 7391' },
];

const STAGE_LABELS: Record<OrderStatus, string> = {
  confirmed: 'Order confirmed',
  preparing: 'Preparing in kitchen',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const STAGE_NOTES: Record<OrderStatus, string> = {
  confirmed: 'Restaurant received your order and allergen notes.',
  preparing: 'Chef is cooking your dishes fresh with safety checks.',
  out_for_delivery: 'Delivery partner picked up the order and is en route.',
  delivered: 'Order delivered safely. Enjoy your meal!',
  cancelled: 'Order cancelled at user request.',
};

const SPICE_RANK: Record<SpiceLevel, number> = {
  mild: 1,
  medium: 2,
  spicy: 3,
  'extra-spicy': 4,
};

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function generateMcpToken(): string {
  return `twg_mcp_${crypto.randomBytes(20).toString('base64url')}`;
}

function generateSessionToken(): string {
  return crypto.randomBytes(28).toString('base64url');
}

function detectCardBrand(digits: string): 'Visa' | 'Mastercard' | 'RuPay' | 'Amex' | 'Card' {
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^(60|65|81|82|508)/.test(digits)) return 'RuPay';
  if (/^3[47]/.test(digits)) return 'Amex';
  return 'Card';
}

function formatPaymentLabel(pm: SavedPaymentMethod): string {
  if (pm.type === 'UPI' && pm.upiId) return `UPI · ${pm.upiId}`;
  if (pm.type === 'CARD' && pm.cardLast4) return `${pm.cardBrand || 'Card'} •••• ${pm.cardLast4}`;
  return 'Cash on Delivery';
}

function buildDefaultPaymentMethods(userId: string, name: string): SavedPaymentMethod[] {
  const slug = name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'user';
  const now = new Date().toISOString();
  return [
    {
      id: `pm_${userId}_upi`,
      type: 'UPI',
      label: 'Primary UPI',
      upiId: `${slug}@okhdfcbank`,
      isDefault: true,
      createdAt: now,
    },
    {
      id: `pm_${userId}_card`,
      type: 'CARD',
      label: 'Personal Visa',
      cardBrand: 'Visa',
      cardLast4: userId === 'usr_arjun' ? '8810' : userId === 'usr_ananya' ? '1094' : '4242',
      cardExpiry: '08/28',
      isDefault: false,
      createdAt: now,
    },
    {
      id: `pm_${userId}_cod`,
      type: 'COD',
      label: 'Cash on Delivery',
      isDefault: false,
      createdAt: now,
    },
  ];
}

export class TwiggyStore {
  public readonly restaurants: Restaurant[] = SEED_RESTAURANTS;
  public readonly dishes: Dish[] = buildSeedDishes();
  public readonly coupons: Coupon[] = SEED_COUPONS;

  private users = new Map<string, StoredUser>();
  private carts = new Map<string, StoredCart>();
  private orders = new Map<string, Order>();
  private sessions = new Map<string, { userId: string; createdAt: number }>();
  private quotes = new Map<string, StoredQuote>();
  private autoTimers = new Map<string, NodeJS.Timeout>();
  // Keep raw MCP tokens only in-memory for the active server lifetime so demo/new sessions can copy them cleanly.
  private ephemeralMcpTokens = new Map<string, string>();
  private orderCounter = 8425;

  constructor() {
    this.loadOrSeed();
  }

  private loadOrSeed(): void {
    const demoPass = process.env.TWIGGY_DEMO_PASSWORD?.trim() || null;

    if (fs.existsSync(DATA_FILE)) {
      try {
        const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) as PersistedSnapshot;
        if (Array.isArray(raw.users) && raw.users.length > 0) {
          for (const u of raw.users) {
            if (!Array.isArray(u.paymentMethods) || u.paymentMethods.length === 0) {
              u.paymentMethods = buildDefaultPaymentMethods(u.id, u.name);
            }
            this.users.set(u.id, u);
          }
          for (const [uid, cart] of Object.entries(raw.carts || {})) {
            this.carts.set(uid, cart);
          }
          for (const order of raw.orders || []) {
            this.orders.set(order.id, order);
            const num = parseInt(order.id.replace(/\D/g, ''), 10);
            if (!Number.isNaN(num) && num >= this.orderCounter) {
              this.orderCounter = num + 1;
            }
          }
          return;
        }
      } catch {
        // Fall through to clean seed on malformed snapshot.
      }
    }

    for (const seed of SEED_DEMO_ACCOUNTS) {
      const rawToken = generateMcpToken();
      const user: StoredUser = {
        id: seed.id,
        email: seed.email,
        name: seed.name,
        city: seed.city,
        dietaryPreferences: [...seed.dietaryPreferences],
        allergens: [...seed.allergens],
        maxBudget: seed.maxBudget,
        preferredSpice: seed.preferredSpice,
        addresses: [
          {
            id: `addr_${seed.id}_1`,
            label: 'Home',
            line1: seed.line1,
            area: seed.area,
            city: seed.city,
            pincode: seed.pincode,
            isDefault: true,
          },
          {
            id: `addr_${seed.id}_2`,
            label: 'Work',
            line1: 'Tower B, 6th Floor, Tech Park',
            area: seed.area,
            city: seed.city,
            pincode: seed.pincode,
            isDefault: false,
          },
        ],
        paymentMethods: buildDefaultPaymentMethods(seed.id, seed.name),
        passwordHash: demoPass ? hashPassword(demoPass) : null,
        tokenHash: hashToken(rawToken),
        tokenPrefix: rawToken.slice(0, 12),
        tokenLast4: rawToken.slice(-4),
        createdAt: new Date().toISOString(),
      };
      this.users.set(user.id, user);
      this.ephemeralMcpTokens.set(user.id, rawToken);
    }

    for (const ord of buildInitialOrders()) {
      this.orders.set(ord.id, ord);
    }

    this.persist();
  }

  private persist(): void {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const snapshot: PersistedSnapshot = {
        users: Array.from(this.users.values()),
        carts: Object.fromEntries(this.carts.entries()),
        orders: Array.from(this.orders.values()),
      };
      fs.writeFileSync(DATA_FILE, JSON.stringify(snapshot, null, 2), 'utf8');
    } catch {
      // Ignore write errors in read-only containers; in-memory state stays authoritative.
    }
  }

  public toPublicUser(user: StoredUser): UserProfile {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      city: user.city,
      dietaryPreferences: [...user.dietaryPreferences],
      allergens: [...user.allergens],
      maxBudget: user.maxBudget,
      preferredSpice: user.preferredSpice,
      addresses: user.addresses.map((a) => ({ ...a })),
      paymentMethods: (user.paymentMethods ?? []).map((p) => ({ ...p })),
      tokenPrefix: user.tokenPrefix,
      tokenLast4: user.tokenLast4,
      createdAt: user.createdAt,
    };
  }

  public listDemoAccounts(): Array<{
    id: string;
    email: string;
    name: string;
    city: City;
    dietaryPreferences: DietaryTag[];
    allergens: Allergen[];
  }> {
    return SEED_DEMO_ACCOUNTS.map((a) => ({
      id: a.id,
      email: a.email,
      name: a.name,
      city: a.city,
      dietaryPreferences: a.dietaryPreferences,
      allergens: a.allergens,
    }));
  }

  public getOrIssueMcpToken(userId: string): string {
    const existing = this.ephemeralMcpTokens.get(userId);
    if (existing) return existing;
    return this.rotateMcpToken(userId).mcpToken;
  }

  public rotateMcpToken(userId: string): { user: UserProfile; mcpToken: string } {
    const user = this.users.get(userId);
    if (!user) throw new Error('User not found.');
    const rawToken = generateMcpToken();
    user.tokenHash = hashToken(rawToken);
    user.tokenPrefix = rawToken.slice(0, 12);
    user.tokenLast4 = rawToken.slice(-4);
    this.ephemeralMcpTokens.set(user.id, rawToken);
    this.persist();
    return { user: this.toPublicUser(user), mcpToken: rawToken };
  }

  public registerUser(params: {
    name: string;
    email: string;
    password: string;
    city?: City;
    dietaryPreferences?: DietaryTag[];
    allergens?: Allergen[];
  }): { user: UserProfile; sessionToken: string; mcpToken: string } {
    const email = params.email.trim().toLowerCase();
    const name = params.name.trim();
    if (!name || name.length < 2) throw new Error('Please enter your full name.');
    if (!email || !email.includes('@')) throw new Error('Please enter a valid email address.');
    if (!params.password || params.password.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }

    for (const u of this.users.values()) {
      if (u.email.toLowerCase() === email) {
        throw new Error('An account with this email already exists.');
      }
    }

    const city: City = CITIES.includes(params.city as City) ? (params.city as City) : 'Bengaluru';
    const dietaryPreferences = (params.dietaryPreferences ?? []).filter((t): t is DietaryTag =>
      ALL_DIETARY_TAGS.includes(t)
    );
    const allergens = (params.allergens ?? []).filter((a): a is Allergen =>
      ALL_ALLERGENS.includes(a)
    );

    const id = `usr_${crypto.randomBytes(6).toString('hex')}`;
    const rawToken = generateMcpToken();
    const user: StoredUser = {
      id,
      email,
      name,
      city,
      dietaryPreferences,
      allergens,
      maxBudget: 350,
      preferredSpice: 'medium',
      addresses: [
        {
          id: `addr_${id}_1`,
          label: 'Home',
          line1: '101 Residency Lane',
          area: 'Central District',
          city,
          pincode: '560001',
          isDefault: true,
        },
      ],
      paymentMethods: [
        {
          id: `pm_${id}_cod`,
          type: 'COD',
          label: 'Cash on Delivery',
          isDefault: true,
          createdAt: new Date().toISOString(),
        },
      ],
      passwordHash: hashPassword(params.password),
      tokenHash: hashToken(rawToken),
      tokenPrefix: rawToken.slice(0, 12),
      tokenLast4: rawToken.slice(-4),
      createdAt: new Date().toISOString(),
    };

    this.users.set(user.id, user);
    this.ephemeralMcpTokens.set(user.id, rawToken);
    const sessionToken = generateSessionToken();
    this.sessions.set(sessionToken, { userId: user.id, createdAt: Date.now() });
    this.persist();

    return { user: this.toPublicUser(user), sessionToken, mcpToken: rawToken };
  }

  public loginWithPassword(
    emailRaw: string,
    password: string
  ): { user: UserProfile; sessionToken: string; mcpToken: string } {
    const email = emailRaw.trim().toLowerCase();
    const found = Array.from(this.users.values()).find((u) => u.email.toLowerCase() === email);
    if (!found || !found.passwordHash || !verifyPassword(password, found.passwordHash)) {
      throw new Error('Invalid email or password.');
    }
    const sessionToken = generateSessionToken();
    this.sessions.set(sessionToken, { userId: found.id, createdAt: Date.now() });
    return {
      user: this.toPublicUser(found),
      sessionToken,
      mcpToken: this.getOrIssueMcpToken(found.id),
    };
  }

  public loginDemo(userId: string): { user: UserProfile; sessionToken: string; mcpToken: string } {
    const isSeed = SEED_DEMO_ACCOUNTS.some((a) => a.id === userId);
    const found = this.users.get(userId);
    if (!isSeed || !found) {
      throw new Error('Demo account not found.');
    }
    const sessionToken = generateSessionToken();
    this.sessions.set(sessionToken, { userId: found.id, createdAt: Date.now() });
    return {
      user: this.toPublicUser(found),
      sessionToken,
      mcpToken: this.getOrIssueMcpToken(found.id),
    };
  }

  public logout(sessionToken: string): void {
    this.sessions.delete(sessionToken);
  }

  public getUserById(userId: string): UserProfile | null {
    const u = this.users.get(userId);
    return u ? this.toPublicUser(u) : null;
  }

  public authenticateBearer(authHeader?: string | null): {
    user: UserProfile;
    authType: 'session' | 'mcp_token';
  } | null {
    if (!authHeader) return null;
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) return null;
    const token = match[1].trim();
    if (!token) return null;

    // 1. Check session token first
    const session = this.sessions.get(token);
    if (session) {
      const user = this.users.get(session.userId);
      if (user) return { user: this.toPublicUser(user), authType: 'session' };
    }

    // 2. Check per-user MCP Bearer token (constant-time SHA-256 comparison)
    const digest = hashToken(token);
    const digestBuf = Buffer.from(digest, 'hex');
    for (const user of this.users.values()) {
      if (!user.tokenHash) continue;
      const storedBuf = Buffer.from(user.tokenHash, 'hex');
      if (storedBuf.length === digestBuf.length && crypto.timingSafeEqual(storedBuf, digestBuf)) {
        return { user: this.toPublicUser(user), authType: 'mcp_token' };
      }
    }

    return null;
  }

  public updateProfile(
    userId: string,
    patch: {
      city?: City;
      dietaryPreferences?: DietaryTag[];
      allergens?: Allergen[];
      maxBudget?: number | null;
      preferredSpice?: SpiceLevel | 'any';
      name?: string;
    }
  ): UserProfile {
    const user = this.users.get(userId);
    if (!user) throw new Error('User not found.');

    if (patch.name && patch.name.trim().length >= 2) {
      user.name = patch.name.trim();
    }
    if (patch.city && CITIES.includes(patch.city)) {
      user.city = patch.city;
      // Update default address city if switching cities in the demo workspace
      if (user.addresses.length > 0 && user.addresses[0].city !== patch.city) {
        const cityRest = this.restaurants.find((r) => r.city === patch.city);
        user.addresses[0] = {
          ...user.addresses[0],
          city: patch.city,
          area: cityRest?.area || 'Central District',
        };
      }
    }
    if (Array.isArray(patch.dietaryPreferences)) {
      user.dietaryPreferences = Array.from(
        new Set(patch.dietaryPreferences.filter((t): t is DietaryTag => ALL_DIETARY_TAGS.includes(t)))
      );
    }
    if (Array.isArray(patch.allergens)) {
      user.allergens = Array.from(
        new Set(patch.allergens.filter((a): a is Allergen => ALL_ALLERGENS.includes(a)))
      );
    }
    if (patch.maxBudget !== undefined) {
      if (patch.maxBudget === null) {
        user.maxBudget = null;
      } else {
        const n = Number(patch.maxBudget);
        if (Number.isFinite(n) && n >= 50 && n <= 10000) {
          user.maxBudget = Math.round(n);
        }
      }
    }
    if (
      patch.preferredSpice &&
      ['any', 'mild', 'medium', 'spicy', 'extra-spicy'].includes(patch.preferredSpice)
    ) {
      user.preferredSpice = patch.preferredSpice;
    }

    this.persist();
    return this.toPublicUser(user);
  }

  // ---- Catalog & Safety ----

  public checkDishSafety(
    dish: Dish,
    user: UserProfile,
    extraConstraints?: {
      excludeAllergens?: Allergen[];
      vegOnly?: boolean;
      veganOnly?: boolean;
      jainOnly?: boolean;
      glutenFreeOnly?: boolean;
    }
  ): SafetyCheck {
    const blockedAllergens = new Set<Allergen>([
      ...user.allergens,
      ...(extraConstraints?.excludeAllergens ?? []),
    ]);

    const allergenConflicts = dish.allergens.filter((a) => blockedAllergens.has(a));
    const dietaryConflicts: string[] = [];
    const reasons: string[] = [];
    const warnings: string[] = [];

    const requireVeg =
      extraConstraints?.vegOnly || user.dietaryPreferences.includes('vegetarian');
    const requireVegan =
      extraConstraints?.veganOnly || user.dietaryPreferences.includes('vegan');
    const requireJain =
      extraConstraints?.jainOnly || user.dietaryPreferences.includes('jain');
    const requireGF =
      extraConstraints?.glutenFreeOnly || user.dietaryPreferences.includes('gluten-free');

    if (requireVeg && !dish.isVeg) dietaryConflicts.push('Contains meat/non-vegetarian ingredients');
    if (requireVegan && !dish.isVegan) dietaryConflicts.push('Not vegan (may contain dairy/animal products)');
    if (requireJain && !dish.isJain) dietaryConflicts.push('Not certified Jain');
    if (requireGF && !dish.isGlutenFree) dietaryConflicts.push('Contains gluten');

    if (allergenConflicts.length > 0) {
      warnings.push(`Allergen alert: contains ${allergenConflicts.join(', ')}.`);
    } else if (blockedAllergens.size > 0) {
      reasons.push(`Free from ${Array.from(blockedAllergens).join(', ')}`);
    } else {
      reasons.push('No allergen restrictions flagged');
    }

    if (dietaryConflicts.length > 0) {
      warnings.push(...dietaryConflicts);
    } else {
      if (dish.isVegan) reasons.push('Vegan compatible');
      else if (dish.isVeg) reasons.push('Vegetarian compatible');
    }

    if (dish.allergens.length > 0 && allergenConflicts.length === 0) {
      reasons.push(`Disclosed allergens: ${dish.allergens.join(', ')}`);
    }

    return {
      dishId: dish.id,
      dishName: dish.name,
      safe: allergenConflicts.length === 0 && dietaryConflicts.length === 0,
      allergenConflicts,
      dietaryConflicts,
      warnings,
      reasons,
    };
  }

  public searchRestaurants(filters: {
    city?: string;
    query?: string;
    cuisine?: string;
    maxDeliveryMinutes?: number;
    minRating?: number;
    vegOnly?: boolean;
    openOnly?: boolean;
    sortBy?: 'rating' | 'delivery_time' | 'cost_low' | 'cost_high';
  }): Restaurant[] {
    let list = [...this.restaurants];
    if (filters.city && filters.city !== 'All') {
      const c = filters.city.toLowerCase();
      list = list.filter((r) => r.city.toLowerCase() === c);
    }
    if (filters.openOnly) {
      list = list.filter((r) => r.isOpen);
    }
    if (filters.vegOnly) {
      list = list.filter((r) => r.isPureVeg);
    }
    if (filters.cuisine && filters.cuisine !== 'All') {
      const cu = filters.cuisine.toLowerCase();
      list = list.filter((r) => r.cuisines.some((c) => c.toLowerCase().includes(cu)));
    }
    if (typeof filters.maxDeliveryMinutes === 'number' && Number.isFinite(filters.maxDeliveryMinutes)) {
      list = list.filter((r) => r.deliveryMinutes <= filters.maxDeliveryMinutes!);
    }
    if (typeof filters.minRating === 'number' && Number.isFinite(filters.minRating)) {
      list = list.filter((r) => r.rating >= filters.minRating!);
    }
    if (filters.query?.trim()) {
      const q = filters.query.trim().toLowerCase();
      list = list.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          r.area.toLowerCase().includes(q) ||
          r.tagline.toLowerCase().includes(q) ||
          r.cuisines.some((c) => c.toLowerCase().includes(q)) ||
          this.dishes.some((d) => d.restaurantId === r.id && d.name.toLowerCase().includes(q))
      );
    }

    switch (filters.sortBy) {
      case 'delivery_time':
        list.sort((a, b) => a.deliveryMinutes - b.deliveryMinutes || b.rating - a.rating);
        break;
      case 'cost_low':
        list.sort((a, b) => a.costForTwo - b.costForTwo);
        break;
      case 'cost_high':
        list.sort((a, b) => b.costForTwo - a.costForTwo);
        break;
      case 'rating':
      default:
        list.sort((a, b) => b.rating - a.rating || a.deliveryMinutes - b.deliveryMinutes);
        break;
    }

    return list;
  }

  public getRestaurantWithMenu(
    restaurantId: string,
    user: UserProfile | null,
    filters?: {
      vegOnly?: boolean;
      maxPrice?: number;
      spiceLevel?: SpiceLevel;
      excludeAllergens?: Allergen[];
      query?: string;
    }
  ): { restaurant: Restaurant; dishes: Array<Dish & { safety?: SafetyCheck }> } | null {
    const restaurant = this.restaurants.find((r) => r.id === restaurantId);
    if (!restaurant) return null;

    let dishes = this.dishes.filter((d) => d.restaurantId === restaurantId);
    if (filters?.vegOnly) dishes = dishes.filter((d) => d.isVeg);
    if (typeof filters?.maxPrice === 'number' && Number.isFinite(filters.maxPrice)) {
      dishes = dishes.filter((d) => d.price <= filters.maxPrice!);
    }
    if (filters?.spiceLevel) {
      const targetRank = SPICE_RANK[filters.spiceLevel];
      dishes = dishes.filter((d) => SPICE_RANK[d.spiceLevel] >= targetRank);
    }
    if (filters?.excludeAllergens?.length) {
      const blocked = new Set(filters.excludeAllergens.map((a) => a.toLowerCase()));
      dishes = dishes.filter((d) => !d.allergens.some((a) => blocked.has(a.toLowerCase())));
    }
    if (filters?.query?.trim()) {
      const q = filters.query.trim().toLowerCase();
      dishes = dishes.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.description.toLowerCase().includes(q) ||
          d.category.toLowerCase().includes(q) ||
          d.tags.some((t) => t.toLowerCase().includes(q))
      );
    }

    return {
      restaurant,
      dishes: dishes.map((d) => ({
        ...d,
        safety: user
          ? this.checkDishSafety(d, user, { excludeAllergens: filters?.excludeAllergens })
          : undefined,
      })),
    };
  }

  public searchDishes(
    user: UserProfile | null,
    filters: {
      city?: string;
      query?: string;
      cuisine?: string;
      vegOnly?: boolean;
      veganOnly?: boolean;
      maxPrice?: number;
      maxDeliveryMinutes?: number;
      spiceLevel?: SpiceLevel;
      excludeAllergens?: Allergen[];
      sortBy?: 'rating' | 'price_low' | 'price_high' | 'delivery_time';
      limit?: number;
    }
  ): {
    matches: Array<Dish & { safety?: SafetyCheck }>;
    excludedForSafety: Array<{ id: string; name: string; restaurantName: string; reason: string }>;
  } {
    const restMap = new Map(this.restaurants.map((r) => [r.id, r]));
    let list = this.dishes.filter((d) => d.available);

    if (filters.city && filters.city !== 'All') {
      const c = filters.city.toLowerCase();
      list = list.filter((d) => d.city.toLowerCase() === c);
    }
    if (filters.cuisine && filters.cuisine !== 'All') {
      const cu = filters.cuisine.toLowerCase();
      list = list.filter((d) => {
        const rest = restMap.get(d.restaurantId);
        return rest ? rest.cuisines.some((c) => c.toLowerCase().includes(cu)) : false;
      });
    }
    if (typeof filters.maxPrice === 'number' && Number.isFinite(filters.maxPrice)) {
      list = list.filter((d) => d.price <= filters.maxPrice!);
    }
    if (typeof filters.maxDeliveryMinutes === 'number' && Number.isFinite(filters.maxDeliveryMinutes)) {
      list = list.filter((d) => d.deliveryMinutes <= filters.maxDeliveryMinutes!);
    }
    if (filters.spiceLevel) {
      const minRank = SPICE_RANK[filters.spiceLevel];
      // For "spicy", include both spicy and extra-spicy. For mild, allow mild/medium.
      if (filters.spiceLevel === 'mild') {
        list = list.filter((d) => SPICE_RANK[d.spiceLevel] <= 2);
      } else {
        list = list.filter((d) => SPICE_RANK[d.spiceLevel] >= minRank);
      }
    }
    if (filters.query?.trim()) {
      const tokens = filters.query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length > 1);
      list = list.filter((d) => {
        const rest = restMap.get(d.restaurantId);
        const hay = `${d.name} ${d.description} ${d.category} ${d.tags.join(' ')} ${d.restaurantName} ${rest?.cuisines.join(' ') || ''}`.toLowerCase();
        return tokens.every((tok) => hay.includes(tok));
      });
    }

    const excludedForSafety: Array<{
      id: string;
      name: string;
      restaurantName: string;
      reason: string;
    }> = [];

    const blockedAllergens = new Set<Allergen>([
      ...(filters.excludeAllergens ?? []),
      ...(user?.allergens ?? []),
    ]);
    const mustBeVeg = Boolean(filters.vegOnly || user?.dietaryPreferences.includes('vegetarian'));
    const mustBeVegan = Boolean(filters.veganOnly || user?.dietaryPreferences.includes('vegan'));

    const safeMatches: Array<Dish & { safety?: SafetyCheck }> = [];
    for (const d of list) {
      const allergenHit = d.allergens.filter((a) => blockedAllergens.has(a));
      if (allergenHit.length > 0) {
        excludedForSafety.push({
          id: d.id,
          name: d.name,
          restaurantName: d.restaurantName,
          reason: `Excluded — contains ${allergenHit.join(', ')}`,
        });
        continue;
      }
      if (mustBeVegan && !d.isVegan) {
        excludedForSafety.push({
          id: d.id,
          name: d.name,
          restaurantName: d.restaurantName,
          reason: 'Excluded — not vegan',
        });
        continue;
      }
      if (mustBeVeg && !d.isVeg) {
        excludedForSafety.push({
          id: d.id,
          name: d.name,
          restaurantName: d.restaurantName,
          reason: 'Excluded — non-vegetarian',
        });
        continue;
      }

      safeMatches.push({
        ...d,
        safety: user
          ? this.checkDishSafety(d, user, {
              excludeAllergens: Array.from(blockedAllergens),
              vegOnly: mustBeVeg,
              veganOnly: mustBeVegan,
            })
          : undefined,
      });
    }

    switch (filters.sortBy) {
      case 'price_low':
        safeMatches.sort((a, b) => a.price - b.price || b.rating - a.rating);
        break;
      case 'price_high':
        safeMatches.sort((a, b) => b.price - a.price);
        break;
      case 'delivery_time':
        safeMatches.sort((a, b) => a.deliveryMinutes - b.deliveryMinutes || b.rating - a.rating);
        break;
      case 'rating':
      default:
        safeMatches.sort((a, b) => b.rating - a.rating || a.deliveryMinutes - b.deliveryMinutes);
        break;
    }

    const limit = Math.min(Math.max(filters.limit ?? 12, 1), 50);
    return {
      matches: safeMatches.slice(0, limit),
      excludedForSafety: excludedForSafety.slice(0, 8),
    };
  }

  public getDishById(dishId: string): Dish | null {
    return this.dishes.find((d) => d.id === dishId) ?? null;
  }

  // ---- Cart ----

  private getOrCreateCart(userId: string): StoredCart {
    let cart = this.carts.get(userId);
    if (!cart) {
      cart = {
        restaurantId: null,
        items: [],
        couponCode: null,
        updatedAt: new Date().toISOString(),
      };
      this.carts.set(userId, cart);
    }
    return cart;
  }

  public getCartSummary(userId: string): CartSummary {
    const user = this.users.get(userId);
    if (!user) throw new Error('User not found.');
    const publicUser = this.toPublicUser(user);
    const cart = this.getOrCreateCart(userId);
    const restaurant = cart.restaurantId
      ? this.restaurants.find((r) => r.id === cart.restaurantId) ?? null
      : null;

    const items: CartItem[] = [];
    const safetyWarnings: string[] = [];

    for (const entry of cart.items) {
      const dish = this.dishes.find((d) => d.id === entry.dishId);
      if (!dish) continue;
      const safety = this.checkDishSafety(dish, publicUser);
      if (!safety.safe) {
        safetyWarnings.push(`${dish.name}: ${safety.warnings.join(' ')}`);
      }
      items.push({
        dishId: dish.id,
        restaurantId: dish.restaurantId,
        restaurantName: dish.restaurantName,
        name: dish.name,
        price: dish.price,
        quantity: entry.quantity,
        isVeg: dish.isVeg,
        spiceLevel: dish.spiceLevel,
        allergens: dish.allergens,
        instructions: entry.instructions,
        safety,
      });
    }

    const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
    let deliveryFee = items.length === 0 ? 0 : subtotal >= 399 ? 0 : 35;
    let discount = 0;
    let couponError: string | null = null;
    let activeCouponCode: string | null = cart.couponCode;
    let isFreeDeliveryCoupon = false;

    if (activeCouponCode && items.length > 0) {
      const codeUpper = activeCouponCode.toUpperCase();
      const coupon = this.coupons.find((c) => c.code === codeUpper);
      if (!coupon) {
        couponError = `Coupon "${activeCouponCode}" is not recognized.`;
        activeCouponCode = null;
      } else if (subtotal < coupon.minOrder) {
        couponError = `Add ₹${coupon.minOrder - subtotal} more to unlock ${coupon.code}.`;
        activeCouponCode = null;
      } else if (coupon.type === 'free_delivery') {
        isFreeDeliveryCoupon = true;
        discount = deliveryFee;
        deliveryFee = 0;
      } else if (coupon.type === 'flat') {
        discount = Math.min(coupon.value, subtotal);
      } else if (coupon.type === 'percent') {
        discount = Math.min(Math.round((subtotal * coupon.value) / 100), coupon.maxDiscount);
      }
    }

    const subtotalDiscount = isFreeDeliveryCoupon ? 0 : discount;
    const taxable = Math.max(0, subtotal - subtotalDiscount);
    const taxes = items.length === 0 ? 0 : Math.round(taxable * 0.05);
    const total = Math.max(0, taxable + deliveryFee + taxes);

    return {
      userId,
      restaurantId: restaurant?.id ?? null,
      restaurantName: restaurant?.name ?? null,
      city: restaurant?.city ?? null,
      estimatedDeliveryMinutes: restaurant?.deliveryMinutes ?? null,
      items,
      itemCount,
      subtotal,
      deliveryFee,
      taxes,
      discount,
      total,
      couponCode: activeCouponCode,
      couponError,
      allSafe: safetyWarnings.length === 0,
      safetyWarnings,
      updatedAt: cart.updatedAt,
    };
  }

  public addToCart(
    userId: string,
    params: {
      dishId: string;
      quantity?: number;
      instructions?: string;
      replaceCart?: boolean;
      overrideAllergenWarning?: boolean;
    }
  ): {
    ok: boolean;
    cart: CartSummary;
    error?: string;
    code?: 'NOT_FOUND' | 'ALLERGEN_BLOCK' | 'DIETARY_BLOCK' | 'RESTAURANT_CONFLICT';
    safety?: SafetyCheck;
  } {
    const user = this.users.get(userId);
    if (!user) throw new Error('User not found.');
    const publicUser = this.toPublicUser(user);
    const dish = this.dishes.find((d) => d.id === params.dishId);
    if (!dish || !dish.available) {
      return {
        ok: false,
        cart: this.getCartSummary(userId),
        error: `Dish "${params.dishId}" was not found or is currently unavailable.`,
        code: 'NOT_FOUND',
      };
    }

    const safety = this.checkDishSafety(dish, publicUser);
    if (!safety.safe && !params.overrideAllergenWarning) {
      return {
        ok: false,
        cart: this.getCartSummary(userId),
        error: `Blocked by safety guard: ${safety.warnings.join(' ')} Pass override_allergen_warning=true only if the user explicitly insists.`,
        code: safety.allergenConflicts.length > 0 ? 'ALLERGEN_BLOCK' : 'DIETARY_BLOCK',
        safety,
      };
    }

    const cart = this.getOrCreateCart(userId);
    if (cart.restaurantId && cart.restaurantId !== dish.restaurantId && cart.items.length > 0) {
      if (!params.replaceCart) {
        const currentRest = this.restaurants.find((r) => r.id === cart.restaurantId);
        return {
          ok: false,
          cart: this.getCartSummary(userId),
          error: `Your cart already has items from ${currentRest?.name ?? 'another restaurant'}. Confirm replace_cart=true to switch to ${dish.restaurantName}.`,
          code: 'RESTAURANT_CONFLICT',
          safety,
        };
      }
      cart.items = [];
      cart.couponCode = null;
    }

    const qty = Math.min(Math.max(Math.round(params.quantity ?? 1), 1), 20);
    cart.restaurantId = dish.restaurantId;
    const existing = cart.items.find((i) => i.dishId === dish.id);
    if (existing) {
      existing.quantity = Math.min(existing.quantity + qty, 20);
      if (params.instructions !== undefined) {
        existing.instructions = params.instructions.slice(0, 160);
      }
    } else {
      cart.items.push({
        dishId: dish.id,
        quantity: qty,
        instructions: params.instructions?.slice(0, 160),
      });
    }
    cart.updatedAt = new Date().toISOString();
    this.persist();

    return { ok: true, cart: this.getCartSummary(userId), safety };
  }

  public updateCartItem(
    userId: string,
    dishId: string,
    params: { quantity: number; instructions?: string }
  ): CartSummary {
    const cart = this.getOrCreateCart(userId);
    const idx = cart.items.findIndex((i) => i.dishId === dishId);
    if (idx === -1) return this.getCartSummary(userId);

    if (params.quantity <= 0) {
      cart.items.splice(idx, 1);
      if (cart.items.length === 0) {
        cart.restaurantId = null;
        cart.couponCode = null;
      }
    } else {
      cart.items[idx].quantity = Math.min(Math.round(params.quantity), 20);
      if (params.instructions !== undefined) {
        cart.items[idx].instructions = params.instructions.slice(0, 160);
      }
    }
    cart.updatedAt = new Date().toISOString();
    this.persist();
    return this.getCartSummary(userId);
  }

  public clearCart(userId: string): CartSummary {
    const cart = this.getOrCreateCart(userId);
    cart.restaurantId = null;
    cart.items = [];
    cart.couponCode = null;
    cart.updatedAt = new Date().toISOString();
    this.persist();
    return this.getCartSummary(userId);
  }

  public applyCoupon(userId: string, codeRaw: string): {
    ok: boolean;
    message: string;
    cart: CartSummary;
  } {
    const cart = this.getOrCreateCart(userId);
    const code = codeRaw.trim().toUpperCase();
    if (!code) {
      cart.couponCode = null;
      cart.updatedAt = new Date().toISOString();
      this.persist();
      return { ok: true, message: 'Coupon removed.', cart: this.getCartSummary(userId) };
    }

    const coupon = this.coupons.find((c) => c.code === code);
    if (!coupon) {
      return {
        ok: false,
        message: `Unknown coupon "${code}". Try TWIGGY50, SPICE100, FREEDEL, or FIRST15.`,
        cart: this.getCartSummary(userId),
      };
    }

    const current = this.getCartSummary(userId);
    if (current.subtotal < coupon.minOrder) {
      return {
        ok: false,
        message: `${code} requires a minimum subtotal of ₹${coupon.minOrder}. Current subtotal is ₹${current.subtotal}.`,
        cart: current,
      };
    }

    cart.couponCode = coupon.code;
    cart.updatedAt = new Date().toISOString();
    this.persist();
    const updated = this.getCartSummary(userId);
    return {
      ok: true,
      message: `Applied ${coupon.code}: ${coupon.title}.`,
      cart: updated,
    };
  }

  // ---- Saved Payment Methods (tokenized / masked only — never raw PAN or CVV) ----

  public listPaymentMethods(userId: string): SavedPaymentMethod[] {
    const user = this.users.get(userId);
    if (!user) throw new Error('User not found.');
    if (!Array.isArray(user.paymentMethods) || user.paymentMethods.length === 0) {
      user.paymentMethods = buildDefaultPaymentMethods(user.id, user.name);
      this.persist();
    }
    return user.paymentMethods.map((p) => ({ ...p }));
  }

  public addPaymentMethod(
    userId: string,
    params: {
      type: PaymentMethod;
      label?: string;
      upiId?: string;
      cardNumber?: string;
      cardExpiry?: string;
      setDefault?: boolean;
    }
  ): { user: UserProfile; paymentMethod: SavedPaymentMethod } {
    const user = this.users.get(userId);
    if (!user) throw new Error('User not found.');
    if (!Array.isArray(user.paymentMethods)) user.paymentMethods = [];

    const now = new Date().toISOString();
    const id = `pm_${crypto.randomBytes(6).toString('hex')}`;
    let created: SavedPaymentMethod;

    if (params.type === 'UPI') {
      const upi = String(params.upiId || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{2,64}@[a-z0-9]{2,32}$/i.test(upi)) {
        throw new Error('Enter a valid UPI ID (for example: name@okhdfcbank).');
      }
      created = {
        id,
        type: 'UPI',
        label: params.label?.trim().slice(0, 32) || 'UPI',
        upiId: upi,
        isDefault: Boolean(params.setDefault) || user.paymentMethods.length === 0,
        createdAt: now,
      };
    } else if (params.type === 'CARD') {
      const digits = String(params.cardNumber || '').replace(/\D/g, '');
      if (digits.length < 13 || digits.length > 19) {
        throw new Error('Enter a valid card number (13 to 19 digits).');
      }
      const expiry = String(params.cardExpiry || '').trim();
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) {
        throw new Error('Enter card expiry in MM/YY format.');
      }
      const brand = detectCardBrand(digits);
      // Store only masked metadata — full card number and CVV are discarded immediately.
      created = {
        id,
        type: 'CARD',
        label: params.label?.trim().slice(0, 32) || `${brand} Card`,
        cardBrand: brand,
        cardLast4: digits.slice(-4),
        cardExpiry: expiry,
        isDefault: Boolean(params.setDefault) || user.paymentMethods.length === 0,
        createdAt: now,
      };
    } else if (params.type === 'COD') {
      const existingCod = user.paymentMethods.find((p) => p.type === 'COD');
      if (existingCod) {
        if (params.setDefault) {
          user.paymentMethods.forEach((p) => {
            p.isDefault = p.id === existingCod.id;
          });
          this.persist();
        }
        return { user: this.toPublicUser(user), paymentMethod: { ...existingCod } };
      }
      created = {
        id,
        type: 'COD',
        label: 'Cash on Delivery',
        isDefault: Boolean(params.setDefault) || user.paymentMethods.length === 0,
        createdAt: now,
      };
    } else {
      throw new Error('Unsupported payment method type.');
    }

    if (created.isDefault) {
      user.paymentMethods.forEach((p) => {
        p.isDefault = false;
      });
    }
    user.paymentMethods.unshift(created);
    this.persist();
    return { user: this.toPublicUser(user), paymentMethod: { ...created } };
  }

  public setDefaultPaymentMethod(userId: string, paymentMethodId: string): UserProfile {
    const user = this.users.get(userId);
    if (!user) throw new Error('User not found.');
    const found = (user.paymentMethods ?? []).find((p) => p.id === paymentMethodId);
    if (!found) throw new Error('Payment method not found.');
    user.paymentMethods.forEach((p) => {
      p.isDefault = p.id === paymentMethodId;
    });
    this.persist();
    return this.toPublicUser(user);
  }

  public removePaymentMethod(userId: string, paymentMethodId: string): UserProfile {
    const user = this.users.get(userId);
    if (!user) throw new Error('User not found.');
    const list = user.paymentMethods ?? [];
    const idx = list.findIndex((p) => p.id === paymentMethodId);
    if (idx === -1) throw new Error('Payment method not found.');
    const [removed] = list.splice(idx, 1);
    if (removed.isDefault && list.length > 0) {
      list[0].isDefault = true;
    }
    this.persist();
    return this.toPublicUser(user);
  }

  private resolvePaymentSelection(
    user: StoredUser,
    params?: { paymentMethodId?: string; paymentMethod?: PaymentMethod }
  ): { paymentMethod: PaymentMethod; paymentMethodId?: string; paymentLabel: string } {
    const list = user.paymentMethods ?? [];
    if (params?.paymentMethodId) {
      const byId = list.find((p) => p.id === params.paymentMethodId);
      if (byId) {
        return {
          paymentMethod: byId.type,
          paymentMethodId: byId.id,
          paymentLabel: formatPaymentLabel(byId),
        };
      }
    }
    if (params?.paymentMethod && ['UPI', 'CARD', 'COD'].includes(params.paymentMethod)) {
      const match =
        list.find((p) => p.type === params.paymentMethod && p.isDefault) ||
        list.find((p) => p.type === params.paymentMethod);
      if (match) {
        return {
          paymentMethod: match.type,
          paymentMethodId: match.id,
          paymentLabel: formatPaymentLabel(match),
        };
      }
      return {
        paymentMethod: params.paymentMethod,
        paymentLabel: params.paymentMethod === 'COD' ? 'Cash on Delivery' : params.paymentMethod,
      };
    }
    const def = list.find((p) => p.isDefault) || list[0];
    if (def) {
      return {
        paymentMethod: def.type,
        paymentMethodId: def.id,
        paymentLabel: formatPaymentLabel(def),
      };
    }
    return { paymentMethod: 'UPI', paymentLabel: 'UPI' };
  }

  // ---- Checkout & Orders ----

  public createOrderPreview(
    userId: string,
    params?: { addressId?: string; paymentMethod?: PaymentMethod; paymentMethodId?: string }
  ): { ok: boolean; preview?: OrderPreview; error?: string } {
    const user = this.users.get(userId);
    if (!user) throw new Error('User not found.');
    const cart = this.getCartSummary(userId);
    if (cart.items.length === 0 || !cart.restaurantId) {
      return { ok: false, error: 'Your cart is empty. Add at least one dish before previewing checkout.' };
    }

    const address: Address =
      user.addresses.find((a) => a.id === params?.addressId) ||
      user.addresses.find((a) => a.isDefault) ||
      user.addresses[0];

    const resolvedPay = this.resolvePaymentSelection(user, params);

    const token = `qt_${crypto.randomBytes(10).toString('hex')}`;
    const expiresAt = Date.now() + 10 * 60 * 1000;
    this.quotes.set(token, {
      token,
      userId,
      addressId: address.id,
      paymentMethod: resolvedPay.paymentMethod,
      paymentMethodId: resolvedPay.paymentMethodId,
      paymentLabel: resolvedPay.paymentLabel,
      total: cart.total,
      expiresAt,
    });

    const preview: OrderPreview = {
      quoteToken: token,
      expiresAt: new Date(expiresAt).toISOString(),
      address,
      paymentMethod: resolvedPay.paymentMethod,
      paymentMethodId: resolvedPay.paymentMethodId,
      paymentLabel: resolvedPay.paymentLabel,
      cart,
      safetyVerified: cart.allSafe,
      requiresConfirmation: true,
      confirmationPrompt: `Ready to place ₹${cart.total} order from ${cart.restaurantName} to ${address.label} (${address.area}, ${address.city}) via ${resolvedPay.paymentLabel}. Confirm to proceed.`,
    };
    return { ok: true, preview };
  }

  public placeOrder(
    userId: string,
    params: {
      confirm?: boolean;
      quoteToken?: string;
      addressId?: string;
      paymentMethod?: PaymentMethod;
      paymentMethodId?: string;
      autoSimulate?: boolean;
    }
  ): { ok: boolean; order?: Order; preview?: OrderPreview; error?: string } {
    if (params.confirm !== true) {
      const previewResult = this.createOrderPreview(userId, {
        addressId: params.addressId,
        paymentMethod: params.paymentMethod,
        paymentMethodId: params.paymentMethodId,
      });
      return {
        ok: false,
        preview: previewResult.preview,
        error:
          'Confirmation required: place_order only executes when confirm=true after user approval. Returning order preview instead.',
      };
    }

    const user = this.users.get(userId);
    if (!user) throw new Error('User not found.');
    const cart = this.getCartSummary(userId);
    if (cart.items.length === 0 || !cart.restaurantId || !cart.restaurantName || !cart.city) {
      return { ok: false, error: 'Cannot place order: your cart is empty.' };
    }

    let resolvedAddressId = params.addressId;
    let resolvedPay = this.resolvePaymentSelection(user, {
      paymentMethod: params.paymentMethod,
      paymentMethodId: params.paymentMethodId,
    });

    if (params.quoteToken) {
      const q = this.quotes.get(params.quoteToken);
      if (q && q.userId === userId && q.expiresAt > Date.now()) {
        resolvedAddressId = resolvedAddressId || q.addressId;
        if (!params.paymentMethodId && !params.paymentMethod) {
          resolvedPay = {
            paymentMethod: q.paymentMethod,
            paymentMethodId: q.paymentMethodId,
            paymentLabel: q.paymentLabel,
          };
        }
        this.quotes.delete(params.quoteToken);
      }
    }

    const address: Address =
      user.addresses.find((a) => a.id === resolvedAddressId) ||
      user.addresses.find((a) => a.isDefault) ||
      user.addresses[0];

    const orderId = `TWG-${this.orderCounter++}`;
    const partner = DELIVERY_PARTNERS[this.orderCounter % DELIVERY_PARTNERS.length];
    const nowIso = new Date().toISOString();
    const paymentStatus: PaymentStatus =
      resolvedPay.paymentMethod === 'COD' ? 'pending_cod' : 'paid';

    const order: Order = {
      id: orderId,
      userId,
      restaurantId: cart.restaurantId,
      restaurantName: cart.restaurantName,
      city: cart.city,
      address: { ...address },
      items: cart.items.map((i) => ({ ...i })),
      subtotal: cart.subtotal,
      deliveryFee: cart.deliveryFee,
      taxes: cart.taxes,
      discount: cart.discount,
      total: cart.total,
      couponCode: cart.couponCode,
      paymentMethod: resolvedPay.paymentMethod,
      paymentLabel: resolvedPay.paymentLabel,
      paymentStatus,
      status: 'confirmed',
      estimatedDeliveryMinutes: cart.estimatedDeliveryMinutes ?? 25,
      deliveryPartner: partner,
      autoSimulate: params.autoSimulate !== false,
      safetyAudit: {
        dietaryPreferences: [...user.dietaryPreferences],
        declaredAllergens: [...user.allergens],
        verifiedSafe: cart.allSafe,
        warningsAcknowledged: [...cart.safetyWarnings],
      },
      timeline: [
        {
          status: 'confirmed',
          label: STAGE_LABELS.confirmed,
          timestamp: nowIso,
          note:
            user.allergens.length > 0
              ? `Paid via ${resolvedPay.paymentLabel}. Strict allergen note sent: no ${user.allergens.join(', ')}.`
              : `Payment method: ${resolvedPay.paymentLabel}. ${STAGE_NOTES.confirmed}`,
        },
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.orders.set(order.id, order);
    this.clearCart(userId);
    this.persist();

    if (order.autoSimulate) {
      this.scheduleAutoAdvance(order.id);
    }

    return { ok: true, order };
  }

  public listOrders(userId: string): Order[] {
    return Array.from(this.orders.values())
      .filter((o) => o.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public getOrder(userId: string, orderId: string): Order | null {
    const order = this.orders.get(orderId);
    if (!order || order.userId !== userId) return null;
    return order;
  }

  public advanceOrderStatus(userId: string, orderId: string): {
    ok: boolean;
    order?: Order;
    error?: string;
  } {
    const order = this.getOrder(userId, orderId);
    if (!order) return { ok: false, error: `Order "${orderId}" not found.` };
    if (order.status === 'cancelled' || order.status === 'delivered') {
      return { ok: false, error: `Order ${orderId} is already ${order.status}.`, order };
    }

    const idx = ORDER_STAGE_SEQUENCE.indexOf(order.status);
    if (idx === -1 || idx >= ORDER_STAGE_SEQUENCE.length - 1) {
      return { ok: false, error: `Cannot advance order ${orderId} further.`, order };
    }

    const nextStatus = ORDER_STAGE_SEQUENCE[idx + 1];
    order.status = nextStatus;
    const nowIso = new Date().toISOString();
    order.updatedAt = nowIso;
    order.timeline.push({
      status: nextStatus,
      label: STAGE_LABELS[nextStatus],
      timestamp: nowIso,
      note:
        nextStatus === 'out_for_delivery'
          ? `${order.deliveryPartner.name} picked up your order (${order.deliveryPartner.vehicle}).`
          : STAGE_NOTES[nextStatus],
    });

    if (nextStatus === 'delivered') {
      order.autoSimulate = false;
      this.clearAutoTimer(order.id);
    }

    this.persist();
    return { ok: true, order };
  }

  public cancelOrder(userId: string, orderId: string): {
    ok: boolean;
    order?: Order;
    error?: string;
  } {
    const order = this.getOrder(userId, orderId);
    if (!order) return { ok: false, error: `Order "${orderId}" not found.` };
    if (order.status === 'delivered' || order.status === 'cancelled') {
      return { ok: false, error: `Order ${orderId} is already ${order.status}.`, order };
    }
    if (order.status === 'out_for_delivery') {
      return {
        ok: false,
        error: `Order ${orderId} is already out for delivery and cannot be cancelled.`,
        order,
      };
    }

    this.clearAutoTimer(order.id);
    order.autoSimulate = false;
    order.status = 'cancelled';
    if (order.paymentStatus === 'paid') {
      order.paymentStatus = 'refunded';
    }
    const nowIso = new Date().toISOString();
    order.updatedAt = nowIso;
    order.timeline.push({
      status: 'cancelled',
      label: STAGE_LABELS.cancelled,
      timestamp: nowIso,
      note:
        order.paymentStatus === 'refunded'
          ? `Refund initiated to ${order.paymentLabel || order.paymentMethod}.`
          : 'Order cancelled before payment collection.',
    });
    this.persist();
    return { ok: true, order };
  }

  public setOrderAutoSimulate(userId: string, orderId: string, enabled: boolean): Order | null {
    const order = this.getOrder(userId, orderId);
    if (!order) return null;
    if (order.status === 'delivered' || order.status === 'cancelled') {
      order.autoSimulate = false;
      this.clearAutoTimer(order.id);
      return order;
    }
    order.autoSimulate = enabled;
    if (enabled) this.scheduleAutoAdvance(order.id);
    else this.clearAutoTimer(order.id);
    this.persist();
    return order;
  }

  private clearAutoTimer(orderId: string): void {
    const existing = this.autoTimers.get(orderId);
    if (existing) {
      clearInterval(existing);
      this.autoTimers.delete(orderId);
    }
  }

  private scheduleAutoAdvance(orderId: string): void {
    this.clearAutoTimer(orderId);
    const timer = setInterval(() => {
      const order = this.orders.get(orderId);
      if (!order || !order.autoSimulate || order.status === 'delivered' || order.status === 'cancelled') {
        this.clearAutoTimer(orderId);
        return;
      }
      this.advanceOrderStatus(order.userId, order.id);
    }, 9000);
    this.autoTimers.set(orderId, timer);
  }
}

export const store = new TwiggyStore();
