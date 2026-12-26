import { useState } from 'react';
import { ArrowLeft, Check, ShieldCheck } from 'lucide-react';
import type { Allergen, City, DietaryTag, UserProfile } from '../types/domain';
import { CITIES } from '../types/domain';
import type { DemoAccountSummary } from '../lib/api';
import { api } from '../lib/api';

const HERO_IMAGE = '/src/assets/images/hero_indian_feast_1798305915246.jpg';

const QUICK_ALLERGENS: Allergen[] = ['peanuts', 'dairy', 'gluten', 'shellfish', 'tree-nuts'];
const QUICK_DIETS: DietaryTag[] = ['vegetarian', 'vegan', 'jain', 'gluten-free'];

interface AuthPageProps {
  initialMode?: 'login' | 'register';
  demoAccounts: DemoAccountSummary[];
  canGoBack: boolean;
  onBack: () => void;
  onAuthenticated: (payload: { user: UserProfile; mcpToken: string }) => Promise<void>;
  onSwitchDemo: (userId: string) => Promise<void>;
}

export function AuthPage({
  initialMode = 'login',
  demoAccounts,
  canGoBack,
  onBack,
  onAuthenticated,
  onSwitchDemo,
}: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [city, setCity] = useState<City>('Bengaluru');
  const [diet, setDiet] = useState<DietaryTag[]>([]);
  const [allergens, setAllergens] = useState<Allergen[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [demoBusyId, setDemoBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggleDiet = (tag: DietaryTag) => {
    setDiet((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const toggleAllergen = (a: Allergen) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (mode === 'login') {
        const res = await api.login(email, password);
        await onAuthenticated({ user: res.user, mcpToken: res.mcpToken });
      } else {
        const res = await api.register({
          name,
          email,
          password,
          city,
          dietaryPreferences: diet,
          allergens,
        });
        await onAuthenticated({ user: res.user, mcpToken: res.mcpToken });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async (userId: string) => {
    setDemoBusyId(userId);
    setError(null);
    try {
      await onSwitchDemo(userId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open demo account.');
    } finally {
      setDemoBusyId(null);
    }
  };

  return (
    <div className="grid min-h-screen grid-cols-1 bg-[#FAF9F7] lg:grid-cols-12">
      {/* Left editorial photography column */}
      <div className="relative hidden overflow-hidden bg-[#141210] lg:col-span-6 lg:flex lg:flex-col lg:justify-between">
        <img
          src={HERO_IMAGE}
          alt="Curated Indian meal spread with biryani, paneer curry, and dosa"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-80"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#141210]/90 via-[#141210]/40 to-[#141210]/25" />

        <div className="relative z-10 p-10">
          <span className="font-display text-2xl font-bold tracking-tight text-white">
            Twiggy
          </span>
        </div>

        <div className="relative z-10 max-w-lg p-10">
          <h1 className="font-display text-4xl font-semibold leading-[1.1] tracking-tight text-white [text-wrap:balance]">
            Order food safely from any AI assistant.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-white/80">
            One account syncs your city, dietary preferences, saved payment methods, and personal remote <span className="font-mono text-xs text-white">/mcp</span> token across Genie and external assistants.
          </p>

          <div className="mt-6 space-y-2 border-t border-white/20 pt-5 text-xs text-white/85">
            <div className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-[#F97316]" />
              <span>6 Indian cities · 36 restaurants · 180 safety-tagged dishes</span>
            </div>
            <div className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-[#F97316]" />
              <span>Server-side allergen guard and masked payment storage</span>
            </div>
            <div className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-[#F97316]" />
              <span>Per-user Streamable HTTP MCP token rotatable anytime</span>
            </div>
          </div>
        </div>
      </div>

      {/* Right authentication form column */}
      <div className="flex flex-col justify-center px-6 py-10 sm:px-12 lg:col-span-6 lg:px-16">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-8 flex items-center justify-between">
            <span className="font-display text-xl font-bold tracking-tight text-[#141210] lg:hidden">
              Twiggy
            </span>
            {canGoBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C564F] transition-colors hover:text-[#141210]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to app</span>
              </button>
            )}
          </div>

          <h2 className="font-display text-2xl font-semibold tracking-tight text-[#141210] sm:text-3xl">
            {mode === 'login' ? 'Sign in to Twiggy' : 'Create your account'}
          </h2>
          <p className="mt-1.5 text-sm text-[#5C564F]">
            {mode === 'login'
              ? 'Access your saved safety rules, payment methods, and MCP token.'
              : 'Get instant access to all 6 cities, saved payments, and your personal MCP token.'}
          </p>

          {/* Segmented Login / Sign Up toggle */}
          <div className="mt-6 grid grid-cols-2 gap-1 rounded-lg border border-[#E7E3DC] bg-[#F3F0EA] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                mode === 'login'
                  ? 'bg-white text-[#141210] shadow-xs'
                  : 'text-[#5C564F] hover:text-[#141210]'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                mode === 'register'
                  ? 'bg-white text-[#141210] shadow-xs'
                  : 'text-[#5C564F] hover:text-[#141210]'
              }`}
            >
              Sign up
            </button>
          </div>

          {error && (
            <div className="mt-4 rounded-lg border border-[#B91C1C]/25 bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {mode === 'register' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-[#3D3832]">
                    Full name
                  </span>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Riya Sharma"
                    autoComplete="name"
                    className="w-full rounded-lg border border-[#DDD7CD] bg-white px-3 py-2.5 text-sm text-[#141210] focus:border-[#D9480F] focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-[#3D3832]">City</span>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value as City)}
                    className="w-full rounded-lg border border-[#DDD7CD] bg-white px-3 py-2.5 text-sm text-[#141210] focus:border-[#D9480F] focus:outline-none"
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
              <span className="mb-1.5 block text-xs font-medium text-[#3D3832]">
                Email address
              </span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="w-full rounded-lg border border-[#DDD7CD] bg-white px-3 py-2.5 text-sm text-[#141210] focus:border-[#D9480F] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-[#3D3832]">Password</span>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'Minimum 6 characters' : 'Enter your password'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                className="w-full rounded-lg border border-[#DDD7CD] bg-white px-3 py-2.5 text-sm text-[#141210] focus:border-[#D9480F] focus:outline-none"
              />
            </label>

            {mode === 'register' && (
              <div className="space-y-3 rounded-xl border border-[#E7E3DC] bg-white p-3.5">
                <div>
                  <span className="mb-1.5 block text-[11px] font-medium text-[#5C564F]">
                    Dietary preferences (optional)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_DIETS.map((tag) => {
                      const active = diet.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleDiet(tag)}
                          className={`rounded-md border px-2.5 py-1 text-xs capitalize transition-colors ${
                            active
                              ? 'border-[#15803D] bg-[#F0FDF4] text-[#166534]'
                              : 'border-[#E7E3DC] text-[#5C564F] hover:border-[#CFC8BC]'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <span className="mb-1.5 block text-[11px] font-medium text-[#5C564F]">
                    Allergens to block (optional)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_ALLERGENS.map((a) => {
                      const active = allergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`rounded-md border px-2.5 py-1 text-xs capitalize transition-colors ${
                            active
                              ? 'border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]'
                              : 'border-[#E7E3DC] text-[#5C564F] hover:border-[#CFC8BC]'
                          }`}
                        >
                          No {a}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#D9480F] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#B83B0A] disabled:opacity-60"
            >
              {submitting
                ? 'Please wait...'
                : mode === 'login'
                ? 'Sign in'
                : 'Create account'}
            </button>
          </form>

          {/* One-click test accounts */}
          <div className="mt-7 border-t border-[#E7E3DC] pt-5">
            <div className="mb-3 flex items-center justify-between text-xs text-[#736C64]">
              <span>Quick test accounts</span>
              <span className="inline-flex items-center gap-1 text-[#15803D]">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Pre-seeded</span>
              </span>
            </div>
            <div className="space-y-2">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  disabled={demoBusyId !== null}
                  onClick={() => handleDemo(acc.id)}
                  className="flex w-full items-center justify-between rounded-lg border border-[#E7E3DC] bg-white px-3.5 py-2.5 text-left transition-colors hover:border-[#CFC8BC] hover:bg-[#FAF9F7] disabled:opacity-60"
                >
                  <div>
                    <div className="text-xs font-semibold text-[#141210]">
                      {acc.name} · {acc.city}
                    </div>
                    <div className="text-[11px] text-[#736C64]">
                      {acc.dietaryPreferences.length ? acc.dietaryPreferences.join(', ') : 'All diets'}
                      {' · '}
                      {acc.allergens.length ? `No ${acc.allergens.join(', ')}` : 'No allergens'}
                    </div>
                  </div>
                  <span className="text-xs font-medium text-[#D9480F] whitespace-nowrap shrink-0">
                    {demoBusyId === acc.id ? 'Opening...' : 'Continue'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
