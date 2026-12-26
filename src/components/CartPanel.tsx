import { useState } from 'react';
import {
  AlertTriangle,
  Minus,
  Plus,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import type {
  CartSummary,
  City,
  Order,
  OrderPreview,
  PaymentMethod,
  UserProfile,
} from '../types/domain';
import { CITIES } from '../types/domain';
import { api } from '../lib/api';
import { UpiQrCard } from './UpiQrCard';

interface CartPanelProps {
  user: UserProfile;
  cart: CartSummary;
  activeOrder: Order | null;
  onCityChange: (city: City) => Promise<void>;
  onOpenAccount: () => void;
  onOpenPayments: () => void;
  onCartUpdated: (cart: CartSummary) => void;
  onOrderPlaced: (order: Order) => void;
  onNavigateOrders: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function CartPanel({
  user,
  cart,
  activeOrder,
  onCityChange,
  onOpenAccount,
  onOpenPayments,
  onCartUpdated,
  onOrderPlaced,
  onNavigateOrders,
  onNotify,
}: CartPanelProps) {
  const [couponInput, setCouponInput] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const defaultPm =
    user.paymentMethods?.find((p) => p.isDefault) || user.paymentMethods?.[0] || null;
  const [selectedPmId, setSelectedPmId] = useState<string | undefined>(defaultPm?.id);
  const [placing, setPlacing] = useState(false);
  const [showUpiQr, setShowUpiQr] = useState(true);

  const activePm =
    user.paymentMethods?.find((p) => p.id === selectedPmId) || defaultPm;
  const paymentMethod: PaymentMethod = activePm?.type ?? 'UPI';

  const handleQty = async (dishId: string, nextQty: number) => {
    setBusyId(dishId);
    try {
      const res = await api.updateCartItem(dishId, nextQty);
      onCartUpdated(res.cart);
      setPreview(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update cart.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleClear = async () => {
    setBusyId('__clear__');
    try {
      const res = await api.clearCart();
      onCartUpdated(res.cart);
      setPreview(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to clear cart.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCoupon = async (code: string) => {
    setBusyId('__coupon__');
    try {
      const res = await api.applyCoupon(code);
      onCartUpdated(res.cart);
      setPreview(null);
      if (res.ok) {
        onNotify(res.message, 'success');
        if (code) setCouponInput('');
      } else {
        onNotify(res.message, 'error');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Coupon failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleReview = async () => {
    setPlacing(true);
    try {
      const res = await api.previewOrder({
        paymentMethod,
        paymentMethodId: activePm?.id,
      });
      if (res.ok && res.preview) {
        setPreview(res.preview);
      } else {
        onNotify(res.error || 'Could not generate order preview.', 'error');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Preview failed.', 'error');
    } finally {
      setPlacing(false);
    }
  };

  const handleConfirmPlace = async () => {
    if (!preview) return;
    setPlacing(true);
    try {
      const res = await api.placeOrder({
        confirm: true,
        quoteToken: preview.quoteToken,
        paymentMethod,
        paymentMethodId: activePm?.id,
        autoSimulate: true,
      });
      if (res.ok && res.order) {
        onOrderPlaced(res.order);
        const fresh = await api.getCart();
        onCartUpdated(fresh.cart);
        setPreview(null);
        onNotify(`Order ${res.order.id} placed. Live tracker started.`, 'success');
      } else {
        onNotify(res.error || 'Could not place order.', 'error');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Checkout failed.', 'error');
    } finally {
      setPlacing(false);
    }
  };

  return (
    <aside className="flex h-full flex-col border-l border-[#E7E3DC] bg-white">
      {/* City & active safety profile strip */}
      <div className="border-b border-[#E7E3DC] px-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <label className="sr-only" htmlFor="cart-city-select">
            Delivery city
          </label>
          <select
            id="cart-city-select"
            value={user.city}
            onChange={(e) => onCityChange(e.target.value as City)}
            className="rounded-md border border-[#E7E3DC] bg-[#FAF9F7] px-2.5 py-1.5 text-xs font-medium text-[#141210] focus:border-[#D9480F] focus:outline-none"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onOpenAccount}
            className="text-xs font-medium text-[#D9480F] transition-colors hover:text-[#B83B0A] whitespace-nowrap shrink-0"
          >
            Edit rules
          </button>
        </div>

        <div className="mt-2.5 flex items-start gap-2 text-xs text-[#5C564F]">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#15803D]" />
          <span className="leading-snug">
            {user.dietaryPreferences.length
              ? user.dietaryPreferences.join(', ')
              : 'All diets'}
            {' · '}
            {user.allergens.length
              ? `No ${user.allergens.join(', ')}`
              : 'No allergen blocks'}
          </span>
        </div>
      </div>

      {/* Cart header */}
      <div className="flex items-center justify-between border-b border-[#EFECE6] px-5 py-3.5">
        <div className="flex items-baseline gap-2">
          <h2 className="font-display text-base font-semibold text-[#141210]">Live cart</h2>
          <span className="font-mono text-xs tabular-nums text-[#736C64]">
            {cart.itemCount} {cart.itemCount === 1 ? 'item' : 'items'}
          </span>
        </div>
        {cart.items.length > 0 && (
          <button
            type="button"
            disabled={busyId === '__clear__'}
            onClick={handleClear}
            className="inline-flex items-center gap-1 text-xs text-[#736C64] transition-colors hover:text-[#B91C1C]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {cart.items.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center py-8 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[#FAF9F7] text-[#736C64]">
              <ShoppingBag className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium text-[#141210]">Your cart is empty</p>
            <p className="mt-1 max-w-[220px] text-xs leading-relaxed text-[#736C64]">
              Ask Genie to pick a safe meal or add dishes directly from the Restaurants menu.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Restaurant summary */}
            <div className="border-b border-[#EFECE6] pb-3">
              <div className="text-sm font-semibold text-[#141210]">{cart.restaurantName}</div>
              <div className="mt-0.5 text-xs text-[#5C564F]">
                {cart.city} · Est. {cart.estimatedDeliveryMinutes} min
              </div>
            </div>

            {/* Safety alert or verification */}
            {!cart.allSafe ? (
              <div className="flex items-start gap-2 rounded-lg border border-[#B91C1C]/25 bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <div>
                  <div className="font-semibold">Allergen or dietary conflict</div>
                  <div className="mt-0.5">{cart.safetyWarnings.join(' ')}</div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-[#166534]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>All items verified against your safety profile</span>
              </div>
            )}

            {/* Items */}
            <div className="divide-y divide-[#EFECE6]">
              {cart.items.map((item) => (
                <div key={item.dishId} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-1.5">
                      <span
                        className={`mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full ${
                          item.isVeg ? 'bg-[#15803D]' : 'bg-[#B91C1C]'
                        }`}
                        title={item.isVeg ? 'Vegetarian' : 'Non-vegetarian'}
                      />
                      <span className="text-sm font-medium leading-snug text-[#141210]">
                        {item.name}
                      </span>
                    </div>
                    <div className="mt-1 pl-3.5 text-xs text-[#736C64]">
                      <span className="capitalize">{item.spiceLevel}</span>
                      {item.allergens.length > 0 && (
                        <>
                          <span> · Contains </span>
                          <span>{item.allergens.join(', ')}</span>
                        </>
                      )}
                    </div>
                    <div className="mt-1 pl-3.5 font-mono text-xs tabular-nums text-[#3D3832]">
                      ₹{item.price * item.quantity}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center rounded-lg border border-[#E7E3DC] bg-[#FAF9F7]">
                    <button
                      type="button"
                      disabled={busyId === item.dishId}
                      onClick={() => handleQty(item.dishId, item.quantity - 1)}
                      className="flex h-7 w-7 items-center justify-center text-[#5C564F] transition-colors hover:text-[#141210]"
                      aria-label={`Decrease quantity of ${item.name}`}
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-6 text-center font-mono text-xs font-medium tabular-nums text-[#141210]">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={busyId === item.dishId}
                      onClick={() => handleQty(item.dishId, item.quantity + 1)}
                      className="flex h-7 w-7 items-center justify-center text-[#5C564F] transition-colors hover:text-[#141210]"
                      aria-label={`Increase quantity of ${item.name}`}
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Coupon code */}
            <div className="border-t border-[#EFECE6] pt-3">
              {cart.couponCode ? (
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-medium text-[#15803D]">
                    {cart.couponCode} applied
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCoupon('')}
                    className="text-[#736C64] hover:text-[#141210]"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (couponInput.trim()) handleCoupon(couponInput.trim());
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="Coupon (TWIGGY50)"
                    className="min-w-0 flex-1 rounded-lg border border-[#DDD7CD] bg-white px-2.5 py-1.5 font-mono text-xs uppercase text-[#141210] placeholder:normal-case focus:border-[#D9480F] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!couponInput.trim() || busyId === '__coupon__'}
                    className="rounded-lg border border-[#E7E3DC] bg-[#FAF9F7] px-3 py-1.5 text-xs font-medium text-[#141210] transition-colors hover:bg-[#EFECE6] disabled:opacity-50"
                  >
                    Apply
                  </button>
                </form>
              )}
              {cart.couponError && (
                <p className="mt-1.5 text-xs text-[#B91C1C]">{cart.couponError}</p>
              )}
            </div>

            {/* Totals */}
            <div className="space-y-1.5 border-t border-[#EFECE6] pt-3 text-xs">
              <div className="flex justify-between text-[#5C564F]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums text-[#141210]">₹{cart.subtotal}</span>
              </div>
              <div className="flex justify-between text-[#5C564F]">
                <span>Delivery</span>
                <span className="font-mono tabular-nums text-[#141210]">
                  {cart.deliveryFee === 0 ? 'Free' : `₹${cart.deliveryFee}`}
                </span>
              </div>
              <div className="flex justify-between text-[#5C564F]">
                <span>Taxes (GST 5%)</span>
                <span className="font-mono tabular-nums text-[#141210]">₹{cart.taxes}</span>
              </div>
              {cart.discount > 0 && (
                <div className="flex justify-between text-[#15803D]">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums">−₹{cart.discount}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-[#E7E3DC] pt-2 text-sm font-semibold text-[#141210]">
                <span>Total</span>
                <span className="font-mono tabular-nums">₹{cart.total}</span>
              </div>
            </div>

            {/* Two-step checkout preview inside cart */}
            {preview && (
              <div className="space-y-2.5 rounded-lg border border-[#D9480F]/30 bg-[#FFF8F5] p-3 text-xs">
                <div className="font-semibold text-[#141210]">Confirm order placement</div>
                <p className="leading-relaxed text-[#5C564F]">
                  {preview.address.label} · {preview.address.area}, {preview.address.city}
                </p>
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[#5C564F]">Pay using</span>
                    <button
                      type="button"
                      onClick={onOpenPayments}
                      className="text-[11px] font-medium text-[#D9480F] hover:text-[#B83B0A]"
                    >
                      Manage
                    </button>
                  </div>
                  <div className="space-y-1">
                    {(user.paymentMethods ?? []).map((pm) => {
                      const selected = activePm?.id === pm.id;
                      return (
                        <button
                          key={pm.id}
                          type="button"
                          onClick={() => setSelectedPmId(pm.id)}
                          className={`flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                            selected
                              ? 'border-[#141210] bg-[#141210] text-white'
                              : 'border-[#DDD7CD] bg-white text-[#3D3832] hover:bg-[#FAF9F7]'
                          }`}
                        >
                          <span className="truncate font-medium">
                            {pm.type === 'UPI'
                              ? `UPI · ${pm.upiId}`
                              : pm.type === 'CARD'
                              ? `${pm.cardBrand} •••• ${pm.cardLast4}`
                              : 'Cash on Delivery'}
                          </span>
                          {selected && <span className="ml-2 shrink-0 text-[10px]">Selected</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {paymentMethod === 'UPI' && (
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowUpiQr((v) => !v)}
                      className="flex w-full items-center justify-between rounded-md border border-[#DDD7CD] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#141210] hover:bg-[#FAF9F7]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <QrCode className="h-3.5 w-3.5 text-[#D9480F]" />
                        <span>{showUpiQr ? 'Hide UPI QR code' : 'Show UPI QR code'}</span>
                      </span>
                      <span className="font-mono text-[10px] text-[#736C64]">
                        ₹{preview.cart.total}
                      </span>
                    </button>
                    {showUpiQr && (
                      <UpiQrCard
                        amount={preview.cart.total}
                        note={`Twiggy ${preview.cart.restaurantName ?? 'Order'}`}
                        payerUpiId={activePm?.upiId}
                        compact
                        onCopyNotify={(msg) => onNotify(msg, 'success')}
                      />
                    )}
                  </div>
                )}
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPreview(null)}
                    className="flex-1 rounded-lg border border-[#DDD7CD] bg-white py-2 text-xs font-medium text-[#5C564F] hover:text-[#141210]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={placing}
                    onClick={handleConfirmPlace}
                    className="flex-1 rounded-lg bg-[#D9480F] py-2 text-xs font-semibold text-white hover:bg-[#B83B0A] disabled:opacity-60"
                  >
                    {placing
                      ? 'Placing...'
                      : paymentMethod === 'UPI'
                      ? `Paid · Confirm ₹${preview.cart.total}`
                      : `Confirm ₹${preview.cart.total}`}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer CTA / Active order link */}
      <div className="border-t border-[#E7E3DC] bg-[#FAF9F7] px-5 py-4">
        {cart.items.length > 0 && !preview ? (
          <button
            type="button"
            disabled={placing}
            onClick={handleReview}
            className="w-full rounded-lg bg-[#D9480F] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#B83B0A] disabled:opacity-60"
          >
            {placing ? 'Preparing quote...' : `Review & place order · ₹${cart.total}`}
          </button>
        ) : activeOrder && activeOrder.status !== 'delivered' && activeOrder.status !== 'cancelled' ? (
          <button
            type="button"
            onClick={onNavigateOrders}
            className="flex w-full items-center justify-between rounded-lg border border-[#E7E3DC] bg-white px-3.5 py-2.5 text-left transition-colors hover:border-[#CFC8BC]"
          >
            <div>
              <div className="text-xs font-semibold text-[#141210]">
                {activeOrder.id} · {activeOrder.status.replace(/_/g, ' ')}
              </div>
              <div className="text-xs text-[#736C64]">
                {activeOrder.restaurantName} · ETA {activeOrder.estimatedDeliveryMinutes} min
              </div>
            </div>
            <span className="text-xs font-medium text-[#D9480F] whitespace-nowrap shrink-0">
              Track
            </span>
          </button>
        ) : (
          <div className="text-center text-xs text-[#736C64]">
            Same cart state shared with <span className="font-mono">/mcp</span>
          </div>
        )}
      </div>
    </aside>
  );
}
