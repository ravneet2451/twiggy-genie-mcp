import { useEffect, useState } from 'react';
import {
  Banknote,
  Check,
  CreditCard,
  LogOut,
  Plus,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Allergen,
  City,
  DietaryTag,
  PaymentMethod,
  SpiceLevel,
  UserProfile,
} from '../types/domain';
import { ALL_ALLERGENS, ALL_DIETARY_TAGS, CITIES } from '../types/domain';
import type { DemoAccountSummary } from '../lib/api';
import { api } from '../lib/api';

export type AccountModalTab = 'profile' | 'payments' | 'accounts' | 'signin';

interface AccountModalProps {
  open: boolean;
  initialTab?: AccountModalTab;
  onClose: () => void;
  user: UserProfile | null;
  demoAccounts: DemoAccountSummary[];
  onSwitchDemo: (userId: string) => Promise<void>;
  onProfileSaved: (user: UserProfile) => void;
  onAuthenticated: (payload: { user: UserProfile; mcpToken: string }) => Promise<void>;
  onOpenAuthPage: (mode: 'login' | 'register') => void;
  onSignOut: () => Promise<void>;
}

export function AccountModal({
  open,
  initialTab = 'profile',
  onClose,
  user,
  demoAccounts,
  onSwitchDemo,
  onProfileSaved,
  onAuthenticated,
  onOpenAuthPage,
  onSignOut,
}: AccountModalProps) {
  const [tab, setTab] = useState<AccountModalTab>(initialTab);
  const [city, setCity] = useState<City>(user?.city ?? 'Bengaluru');
  const [diet, setDiet] = useState<DietaryTag[]>(user?.dietaryPreferences ?? []);
  const [allergens, setAllergens] = useState<Allergen[]>(user?.allergens ?? []);
  const [maxBudget, setMaxBudget] = useState<string>(user?.maxBudget ? String(user.maxBudget) : '');
  const [preferredSpice, setPreferredSpice] = useState<SpiceLevel | 'any'>(
    user?.preferredSpice ?? 'spicy'
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  // Payment method add state
  const [showAddPay, setShowAddPay] = useState(false);
  const [newPayType, setNewPayType] = useState<PaymentMethod>('UPI');
  const [newPayLabel, setNewPayLabel] = useState('');
  const [newUpiId, setNewUpiId] = useState('');
  const [newCardNumber, setNewCardNumber] = useState('');
  const [newCardExpiry, setNewCardExpiry] = useState('');
  const [payBusyId, setPayBusyId] = useState<string | null>(null);

  // Sign-in / Sign-up form state
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authCity, setAuthCity] = useState<City>('Bengaluru');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setShowAddPay(false);
    }
    if (user) {
      setCity(user.city);
      setDiet(user.dietaryPreferences);
      setAllergens(user.allergens);
      setMaxBudget(user.maxBudget ? String(user.maxBudget) : '');
      setPreferredSpice(user.preferredSpice);
    }
    setError(null);
    setSavedMsg(null);
  }, [user, open, initialTab]);

  if (!open) return null;

  const toggleDiet = (tag: DietaryTag) => {
    setDiet((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const toggleAllergen = (a: Allergen) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSaveProfile = async () => {
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const parsedBudget = maxBudget.trim() ? Number(maxBudget) : null;
      const res = await api.updateProfile({
        city,
        dietaryPreferences: diet,
        allergens,
        maxBudget: parsedBudget && Number.isFinite(parsedBudget) ? parsedBudget : null,
        preferredSpice,
      });
      onProfileSaved(res.user);
      setSavedMsg('Safety preferences saved and synced to MCP.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (authMode === 'register') {
        const res = await api.register({
          name: authName,
          email: authEmail,
          password: authPassword,
          city: authCity,
          dietaryPreferences: [],
          allergens: [],
        });
        await onAuthenticated({ user: res.user, mcpToken: res.mcpToken });
        setAuthName('');
        setAuthEmail('');
        setAuthPassword('');
        setTab('profile');
      } else {
        const res = await api.login(authEmail, authPassword);
        await onAuthenticated({ user: res.user, mcpToken: res.mcpToken });
        setAuthEmail('');
        setAuthPassword('');
        setTab('profile');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await api.addPaymentMethod({
        type: newPayType,
        label: newPayLabel.trim() || undefined,
        upiId: newPayType === 'UPI' ? newUpiId : undefined,
        cardNumber: newPayType === 'CARD' ? newCardNumber : undefined,
        cardExpiry: newPayType === 'CARD' ? newCardExpiry : undefined,
        setDefault: true,
      });
      onProfileSaved(res.user);
      setNewPayLabel('');
      setNewUpiId('');
      setNewCardNumber('');
      setNewCardExpiry('');
      setShowAddPay(false);
      setSavedMsg(`Saved ${res.paymentMethod.label} as default payment method.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add payment method.');
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefaultPayment = async (id: string) => {
    setPayBusyId(id);
    setError(null);
    try {
      const res = await api.setDefaultPaymentMethod(id);
      onProfileSaved(res.user);
      setSavedMsg('Default payment method updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update default.');
    } finally {
      setPayBusyId(null);
    }
  };

  const handleRemovePayment = async (id: string) => {
    setPayBusyId(id);
    setError(null);
    try {
      const res = await api.removePaymentMethod(id);
      onProfileSaved(res.user);
      setSavedMsg('Payment method removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove payment method.');
    } finally {
      setPayBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141210]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Account and safety profile"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-xl border border-[#E7E3DC] bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E7E3DC] px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#141210]">
              Account & safety profile
            </h2>
            <p className="text-xs text-[#5C564F]">
              Synced automatically across Genie chat and your remote /mcp token.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#5C564F] transition-colors hover:bg-[#F3F0EA] hover:text-[#141210]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Segmented tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-[#E7E3DC] bg-[#FAF9F7] px-6 py-2">
          {(
            [
              { id: 'profile', label: 'Safety rules' },
              { id: 'payments', label: 'Payments' },
              { id: 'accounts', label: 'Test accounts' },
              { id: 'signin', label: 'Email sign in' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setError(null);
                setSavedMsg(null);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'bg-white text-[#141210] shadow-xs border border-[#E7E3DC]'
                  : 'text-[#5C564F] hover:text-[#141210]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="max-h-[70vh] overflow-y-auto px-6 py-5">
          {error && (
            <div className="mb-4 rounded-lg border border-[#B91C1C]/25 bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
              {error}
            </div>
          )}
          {savedMsg && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-[#15803D]/25 bg-[#F0FDF4] px-3.5 py-2.5 text-xs text-[#166534]">
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>{savedMsg}</span>
            </div>
          )}

          {tab === 'profile' && user && (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-[#EFECE6] pb-4">
                <div>
                  <div className="text-sm font-semibold text-[#141210]">{user.name}</div>
                  <div className="text-xs text-[#5C564F]">{user.email}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAuthPage('login');
                    }}
                    className="rounded-lg border border-[#E7E3DC] px-3 py-1.5 text-xs font-medium text-[#141210] transition-colors hover:bg-[#F3F0EA] whitespace-nowrap"
                  >
                    Login page
                  </button>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E3DC] px-3 py-1.5 text-xs font-medium text-[#5C564F] transition-colors hover:bg-[#F3F0EA] hover:text-[#141210] whitespace-nowrap"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign out</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-[#3D3832]">
                    Delivery city
                  </span>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value as City)}
                    className="w-full rounded-lg border border-[#DDD7CD] bg-white px-3 py-2 text-sm text-[#141210] focus:border-[#D9480F] focus:outline-none"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-[#3D3832]">
                    Default budget cap (₹)
                  </span>
                  <input
                    type="number"
                    min={50}
                    max={5000}
                    placeholder="e.g. 300"
                    value={maxBudget}
                    onChange={(e) => setMaxBudget(e.target.value)}
                    className="w-full rounded-lg border border-[#DDD7CD] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#141210] focus:border-[#D9480F] focus:outline-none"
                  />
                </label>
              </div>

              <div>
                <span className="mb-2 block text-xs font-medium text-[#3D3832]">
                  Dietary preferences
                </span>
                <div className="flex flex-wrap gap-2">
                  {ALL_DIETARY_TAGS.map((tag) => {
                    const active = diet.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleDiet(tag)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                          active
                            ? 'border-[#15803D] bg-[#F0FDF4] text-[#166534]'
                            : 'border-[#E7E3DC] bg-white text-[#5C564F] hover:border-[#CFC8BC]'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="mb-2 block text-xs font-medium text-[#3D3832]">
                  Declared allergens (strictly blocked by MCP guard)
                </span>
                <div className="flex flex-wrap gap-2">
                  {ALL_ALLERGENS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggleAllergen(a)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                          active
                            ? 'border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]'
                            : 'border-[#E7E3DC] bg-white text-[#5C564F] hover:border-[#CFC8BC]'
                        }`}
                      >
                        No {a}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="mb-2 block text-xs font-medium text-[#3D3832]">
                  Default spice preference
                </span>
                <div className="flex flex-wrap gap-2">
                  {(['any', 'mild', 'medium', 'spicy', 'extra-spicy'] as const).map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setPreferredSpice(sp)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                        preferredSpice === sp
                          ? 'border-[#D9480F] bg-[#FFF4EE] text-[#B83B0A]'
                          : 'border-[#E7E3DC] bg-white text-[#5C564F] hover:border-[#CFC8BC]'
                      }`}
                    >
                      {sp}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-[#EFECE6] pt-4">
                <div className="flex items-center gap-1.5 text-xs text-[#5C564F]">
                  <ShieldCheck className="h-4 w-4 text-[#15803D]" />
                  <span>Enforced server-side on cart &amp; MCP</span>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveProfile}
                  className="rounded-lg bg-[#D9480F] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#B83B0A] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save rules'}
                </button>
              </div>
            </div>
          )}

          {tab === 'payments' && user && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold text-[#141210]">Saved payment methods</div>
                  <div className="text-xs text-[#5C564F]">
                    Cards are masked to last 4 digits only — full card numbers and CVV are never stored.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddPay((v) => !v);
                    setError(null);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#D9480F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#B83B0A] whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{showAddPay ? 'Cancel' : 'Add method'}</span>
                </button>
              </div>

              {showAddPay && (
                <form
                  onSubmit={handleAddPayment}
                  className="space-y-3 rounded-xl border border-[#E7E3DC] bg-[#FAF9F7] p-4"
                >
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['UPI', 'CARD', 'COD'] as PaymentMethod[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setNewPayType(t)}
                        className={`rounded-md border py-1.5 text-xs font-medium transition-colors ${
                          newPayType === t
                            ? 'border-[#141210] bg-[#141210] text-white'
                            : 'border-[#DDD7CD] bg-white text-[#5C564F]'
                        }`}
                      >
                        {t === 'COD' ? 'Cash' : t}
                      </button>
                    ))}
                  </div>

                  {newPayType !== 'COD' && (
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-[#3D3832]">
                        Label (optional)
                      </span>
                      <input
                        type="text"
                        value={newPayLabel}
                        onChange={(e) => setNewPayLabel(e.target.value)}
                        placeholder={newPayType === 'UPI' ? 'e.g. GPay Personal' : 'e.g. HDFC Regalia'}
                        className="w-full rounded-lg border border-[#DDD7CD] bg-white px-3 py-2 text-xs text-[#141210] focus:border-[#D9480F] focus:outline-none"
                      />
                    </label>
                  )}

                  {newPayType === 'UPI' && (
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-[#3D3832]">UPI ID</span>
                      <input
                        type="text"
                        required
                        value={newUpiId}
                        onChange={(e) => setNewUpiId(e.target.value)}
                        placeholder="name@okhdfcbank"
                        className="w-full rounded-lg border border-[#DDD7CD] bg-white px-3 py-2 font-mono text-xs text-[#141210] focus:border-[#D9480F] focus:outline-none"
                      />
                    </label>
                  )}

                  {newPayType === 'CARD' && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <label className="block sm:col-span-2">
                        <span className="mb-1 block text-xs font-medium text-[#3D3832]">
                          Card number
                        </span>
                        <input
                          type="text"
                          required
                          inputMode="numeric"
                          maxLength={23}
                          value={newCardNumber}
                          onChange={(e) => setNewCardNumber(e.target.value)}
                          placeholder="4242 •••• •••• 4242"
                          className="w-full rounded-lg border border-[#DDD7CD] bg-white px-3 py-2 font-mono text-xs text-[#141210] focus:border-[#D9480F] focus:outline-none"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-[#3D3832]">
                          Expiry (MM/YY)
                        </span>
                        <input
                          type="text"
                          required
                          maxLength={5}
                          value={newCardExpiry}
                          onChange={(e) => setNewCardExpiry(e.target.value)}
                          placeholder="08/28"
                          className="w-full rounded-lg border border-[#DDD7CD] bg-white px-3 py-2 font-mono text-xs text-[#141210] focus:border-[#D9480F] focus:outline-none"
                        />
                      </label>
                    </div>
                  )}

                  {newPayType === 'COD' && (
                    <p className="text-xs text-[#5C564F]">
                      Pay cash or scan the delivery partner's QR code when your food arrives.
                    </p>
                  )}

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      disabled={saving}
                      className="rounded-lg bg-[#D9480F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B83B0A] disabled:opacity-60"
                    >
                      {saving ? 'Saving...' : 'Save payment method'}
                    </button>
                  </div>
                </form>
              )}

              <div className="divide-y divide-[#EFECE6] rounded-xl border border-[#E7E3DC] bg-white">
                {(user.paymentMethods ?? []).length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#736C64]">
                    No payment methods saved yet.
                  </div>
                ) : (
                  (user.paymentMethods ?? []).map((pm) => {
                    const Icon =
                      pm.type === 'UPI' ? Smartphone : pm.type === 'CARD' ? CreditCard : Banknote;
                    return (
                      <div key={pm.id} className="flex items-center justify-between gap-3 p-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FAF9F7] text-[#3D3832]">
                            <Icon className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#141210] truncate">
                              {pm.label}
                            </div>
                            <div className="font-mono text-xs text-[#5C564F] truncate">
                              {pm.type === 'UPI'
                                ? pm.upiId
                                : pm.type === 'CARD'
                                ? `${pm.cardBrand} •••• ${pm.cardLast4} · Exp ${pm.cardExpiry}`
                                : 'Pay on delivery'}
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {pm.isDefault ? (
                            <span className="text-xs font-medium text-[#15803D]">Default</span>
                          ) : (
                            <button
                              type="button"
                              disabled={payBusyId === pm.id}
                              onClick={() => handleSetDefaultPayment(pm.id)}
                              className="text-xs font-medium text-[#D9480F] hover:text-[#B83B0A]"
                            >
                              Set default
                            </button>
                          )}
                          {(user.paymentMethods ?? []).length > 1 && (
                            <button
                              type="button"
                              disabled={payBusyId === pm.id}
                              onClick={() => handleRemovePayment(pm.id)}
                              className="p-1 text-[#8E867D] hover:text-[#B91C1C]"
                              aria-label={`Remove ${pm.label}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {tab === 'accounts' && (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-[#5C564F]">
                Switch between pre-seeded personas to test how Genie and the remote MCP server adapt dietary filters and allergen blocks per user.
              </p>
              {demoAccounts.map((acc) => {
                const isActive = user?.id === acc.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={async () => {
                      await onSwitchDemo(acc.id);
                      setTab('profile');
                    }}
                    className={`flex w-full items-center justify-between rounded-xl border p-4 text-left transition-colors ${
                      isActive
                        ? 'border-[#D9480F] bg-[#FFF8F5]'
                        : 'border-[#E7E3DC] bg-white hover:bg-[#FAF9F7]'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-semibold text-[#141210]">{acc.name}</div>
                      <div className="mt-0.5 text-xs text-[#5C564F]">
                        {acc.email} · {acc.city}
                      </div>
                      <div className="mt-1 text-xs text-[#736C64]">
                        {acc.dietaryPreferences.length ? acc.dietaryPreferences.join(', ') : 'All diets'}
                        {' · '}
                        {acc.allergens.length ? `Allergic to ${acc.allergens.join(', ')}` : 'No allergens'}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                        isActive ? 'text-[#D9480F]' : 'text-[#5C564F]'
                      }`}
                    >
                      {isActive ? 'Active' : 'Switch'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'signin' && (
            <form onSubmit={handleAuthSubmit} className="space-y-4">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAuthMode('register')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    authMode === 'register'
                      ? 'border-[#141210] bg-[#141210] text-white'
                      : 'border-[#E7E3DC] text-[#5C564F]'
                  }`}
                >
                  Create account
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    authMode === 'login'
                      ? 'border-[#141210] bg-[#141210] text-white'
                      : 'border-[#E7E3DC] text-[#5C564F]'
                  }`}
                >
                  Sign in
                </button>
              </div>

              {authMode === 'register' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-[#3D3832]">Full name</span>
                    <input
                      type="text"
                      required
                      value={authName}
                      onChange={(e) => setAuthName(e.target.value)}
                      placeholder="Riya Sharma"
                      className="w-full rounded-lg border border-[#DDD7CD] px-3 py-2 text-sm focus:border-[#D9480F] focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-[#3D3832]">City</span>
                    <select
                      value={authCity}
                      onChange={(e) => setAuthCity(e.target.value as City)}
                      className="w-full rounded-lg border border-[#DDD7CD] bg-white px-3 py-2 text-sm focus:border-[#D9480F] focus:outline-none"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#3D3832]">Email</span>
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-[#DDD7CD] px-3 py-2 text-sm focus:border-[#D9480F] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#3D3832]">Password</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full rounded-lg border border-[#DDD7CD] px-3 py-2 text-sm focus:border-[#D9480F] focus:outline-none"
                />
              </label>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#D9480F] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#B83B0A] disabled:opacity-60"
                >
                  {saving ? 'Please wait...' : authMode === 'register' ? 'Create & get MCP token' : 'Sign in'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
