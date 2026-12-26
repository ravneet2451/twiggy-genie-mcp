export type City =
  | 'Bengaluru'
  | 'Mumbai'
  | 'Delhi NCR'
  | 'Hyderabad'
  | 'Chennai'
  | 'Pune';

export type SpiceLevel = 'mild' | 'medium' | 'spicy' | 'extra-spicy';

export type Allergen =
  | 'peanuts'
  | 'tree-nuts'
  | 'dairy'
  | 'gluten'
  | 'soy'
  | 'shellfish'
  | 'egg'
  | 'sesame';

export type DietaryTag = 'vegetarian' | 'vegan' | 'jain' | 'gluten-free';

export type OrderStatus =
  | 'confirmed'
  | 'preparing'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type PaymentMethod = 'UPI' | 'CARD' | 'COD';

export type PaymentStatus = 'paid' | 'pending_cod' | 'refunded';

export interface SavedPaymentMethod {
  id: string;
  type: PaymentMethod;
  label: string;
  upiId?: string;
  cardBrand?: 'Visa' | 'Mastercard' | 'RuPay' | 'Amex' | 'Card';
  cardLast4?: string;
  cardExpiry?: string;
  isDefault: boolean;
  createdAt: string;
}

export interface Address {
  id: string;
  label: string;
  line1: string;
  area: string;
  city: City;
  pincode: string;
  isDefault: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: City;
  dietaryPreferences: DietaryTag[];
  allergens: Allergen[];
  maxBudget: number | null;
  preferredSpice: SpiceLevel | 'any';
  addresses: Address[];
  paymentMethods: SavedPaymentMethod[];
  tokenPrefix: string;
  tokenLast4: string;
  createdAt: string;
}

export interface Restaurant {
  id: string;
  name: string;
  city: City;
  area: string;
  cuisines: string[];
  rating: number;
  reviewCount: number;
  deliveryMinutes: number;
  costForTwo: number;
  isPureVeg: boolean;
  isOpen: boolean;
  tagline: string;
  imageUrl?: string;
  accentTone: string;
}

export interface Dish {
  id: string;
  restaurantId: string;
  restaurantName: string;
  city: City;
  name: string;
  description: string;
  category: string;
  price: number;
  isVeg: boolean;
  isVegan: boolean;
  isGlutenFree: boolean;
  isJain: boolean;
  spiceLevel: SpiceLevel;
  allergens: Allergen[];
  calories: number;
  deliveryMinutes: number;
  rating: number;
  tags: string[];
  available: boolean;
  imageUrl?: string;
}

export interface SafetyCheck {
  dishId: string;
  dishName: string;
  safe: boolean;
  allergenConflicts: Allergen[];
  dietaryConflicts: string[];
  warnings: string[];
  reasons: string[];
}

export interface CartItem {
  dishId: string;
  restaurantId: string;
  restaurantName: string;
  name: string;
  price: number;
  quantity: number;
  isVeg: boolean;
  spiceLevel: SpiceLevel;
  allergens: Allergen[];
  instructions?: string;
  safety: SafetyCheck;
}

export interface Coupon {
  code: string;
  title: string;
  description: string;
  type: 'flat' | 'percent' | 'free_delivery';
  value: number;
  minOrder: number;
  maxDiscount: number;
}

export interface CartSummary {
  userId: string;
  restaurantId: string | null;
  restaurantName: string | null;
  city: City | null;
  estimatedDeliveryMinutes: number | null;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  discount: number;
  total: number;
  couponCode: string | null;
  couponError: string | null;
  allSafe: boolean;
  safetyWarnings: string[];
  updatedAt: string;
}

export interface OrderPreview {
  quoteToken: string;
  expiresAt: string;
  address: Address;
  paymentMethod: PaymentMethod;
  paymentMethodId?: string;
  paymentLabel: string;
  cart: CartSummary;
  safetyVerified: boolean;
  requiresConfirmation: true;
  confirmationPrompt: string;
}

export interface OrderTimelineEntry {
  status: OrderStatus;
  label: string;
  timestamp: string;
  note: string;
}

export interface Order {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  city: City;
  address: Address;
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  discount: number;
  total: number;
  couponCode: string | null;
  paymentMethod: PaymentMethod;
  paymentLabel?: string;
  paymentStatus?: PaymentStatus;
  status: OrderStatus;
  estimatedDeliveryMinutes: number;
  deliveryPartner: {
    name: string;
    vehicle: string;
    phoneMasked: string;
  };
  autoSimulate: boolean;
  safetyAudit: {
    dietaryPreferences: DietaryTag[];
    declaredAllergens: Allergen[];
    verifiedSafe: boolean;
    warningsAcknowledged: string[];
  };
  timeline: OrderTimelineEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface ToolTraceEvent {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'ok' | 'error';
  durationMs?: number;
  summary?: string;
  result?: unknown;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolTraces?: ToolTraceEvent[];
  dishes?: Dish[];
  orderPreview?: OrderPreview | null;
  placedOrder?: Order | null;
  error?: string;
  createdAt: string;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
  safetyCategory: 'read' | 'write' | 'safety-gated';
}

export const CITIES: City[] = [
  'Bengaluru',
  'Mumbai',
  'Delhi NCR',
  'Hyderabad',
  'Chennai',
  'Pune',
];

export const ALL_ALLERGENS: Allergen[] = [
  'peanuts',
  'tree-nuts',
  'dairy',
  'gluten',
  'soy',
  'shellfish',
  'egg',
  'sesame',
];

export const ALL_DIETARY_TAGS: DietaryTag[] = [
  'vegetarian',
  'vegan',
  'jain',
  'gluten-free',
];

export const ORDER_STAGE_SEQUENCE: OrderStatus[] = [
  'confirmed',
  'preparing',
  'out_for_delivery',
  'delivered',
];
