import { useCallback, useEffect, useState } from 'react';
import { ShoppingBag, X } from 'lucide-react';
import type {
  CartSummary,
  ChatMessage,
  City,
  Order,
  UserProfile,
} from './types/domain';
import type { DemoAccountSummary } from './lib/api';
import { api } from './lib/api';
import { AccountModal, type AccountModalTab } from './components/AccountModal';
import { AuthPage } from './components/AuthPage';
import { CartPanel } from './components/CartPanel';
import { GenieView } from './components/GenieView';
import { McpConsoleView } from './components/McpConsoleView';
import { OrdersView } from './components/OrdersView';
import { RestaurantsView } from './components/RestaurantsView';

type ActiveView = 'genie' | 'restaurants' | 'orders' | 'mcp';

interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'error' | 'success';
}

const EMPTY_CART: CartSummary = {
  userId: '',
  restaurantId: null,
  restaurantName: null,
  city: null,
  estimatedDeliveryMinutes: null,
  items: [],
  itemCount: 0,
  subtotal: 0,
  deliveryFee: 0,
  taxes: 0,
  discount: 0,
  total: 0,
  couponCode: null,
  couponError: null,
  allSafe: true,
  safetyWarnings: [],
  updatedAt: new Date().toISOString(),
};

export default function App() {
  const [view, setView] = useState<ActiveView>('genie');
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [mcpToken, setMcpToken] = useState('');
  const [mcpEndpoint, setMcpEndpoint] = useState('');
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountSummary[]>([]);
  const [cart, setCart] = useState<CartSummary>(EMPTY_CART);
  const [orders, setOrders] = useState<Order[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountTab, setAccountTab] = useState<AccountModalTab>('profile');
  const [showAuthPage, setShowAuthPage] = useState(false);
  const [authPageMode, setAuthPageMode] = useState<'login' | 'register'>('login');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  const openAccountTab = useCallback((tab: AccountModalTab) => {
    setAccountTab(tab);
    setAccountOpen(true);
  }, []);

  const notify = useCallback((message: string, tone: 'info' | 'error' | 'success' = 'info') => {
    const id = Date.now();
    setToast({ id, message, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 3400);
  }, []);

  const hydrateUserState = useCallback(async () => {
    const [meRes, cartRes, ordRes] = await Promise.all([
      api.me(),
      api.getCart(),
      api.listOrders(),
    ]);
    setUser(meRes.user);
    setMcpToken(meRes.mcpToken);
    setMcpEndpoint(meRes.mcpEndpoint);
    setCart(cartRes.cart);
    setOrders(ordRes.orders);
  }, []);

  const refreshOrders = useCallback(async () => {
    const ordRes = await api.listOrders();
    setOrders(ordRes.orders);
  }, []);

  useEffect(() => {
    let active = true;
    async function boot() {
      try {
        const demoRes = await api.listDemoAccounts();
        if (active) setDemoAccounts(demoRes.accounts);
      } catch (err) {
        if (active) {
          notify(err instanceof Error ? err.message : 'Unable to connect to Twiggy API.', 'error');
        }
      } finally {
        if (active) setBooting(false);
      }
    }
    boot();
    return () => {
      active = false;
    };
  }, [notify]);

  const handleSwitchDemo = async (userId: string) => {
    try {
      await api.loginDemo(userId);
      await hydrateUserState();
      setMessages([]);
      setShowAuthPage(false);
      notify('Switched account and synced MCP token.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not switch account.', 'error');
    }
  };

  const handleAuthenticated = async (payload: { user: UserProfile; mcpToken: string }) => {
    setUser(payload.user);
    setMcpToken(payload.mcpToken);
    await hydrateUserState();
    setMessages([]);
    setShowAuthPage(false);
    notify(`Signed in as ${payload.user.name}.`, 'success');
  };

  const handleSignOut = async () => {
    await api.logout();
    setUser(null);
    setMcpToken('');
    setCart(EMPTY_CART);
    setOrders([]);
    setMessages([]);
    setAccountOpen(false);
    setAuthPageMode('login');
    setShowAuthPage(true);
    notify('Signed out. Sign in, create an account, or pick a test profile.', 'info');
  };

  const handleCityChange = async (city: City) => {
    if (!user) return;
    try {
      const res = await api.updateProfile({ city });
      setUser(res.user);
      setCart(res.cart);
      notify(`Delivery city set to ${city}.`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'City update failed.', 'error');
    }
  };

  const handleProfileSaved = async (updated: UserProfile) => {
    setUser(updated);
    const freshCart = await api.getCart();
    setCart(freshCart.cart);
  };

  const handleOrderPlaced = (order: Order) => {
    setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
  };

  const handleOrderUpdated = (updated: Order) => {
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
  };

  const showCartSidebar = (view === 'genie' || view === 'restaurants') && Boolean(user);
  const activeOrder =
    orders.find((o) => o.status !== 'delivered' && o.status !== 'cancelled') ?? null;

  const toastEl = toast ? (
    <div
      role="status"
      className={`fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg border px-4 py-2.5 text-xs font-medium shadow-lg ${
        toast.tone === 'error'
          ? 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#991B1B]'
          : toast.tone === 'success'
          ? 'border-[#15803D]/30 bg-[#F0FDF4] text-[#166534]'
          : 'border-[#E7E3DC] bg-[#141210] text-white'
      }`}
    >
      {toast.message}
    </div>
  ) : null;

  if (showAuthPage || !user) {
    return (
      <>
        <AuthPage
          initialMode={authPageMode}
          demoAccounts={demoAccounts}
          canGoBack={Boolean(user)}
          onBack={() => setShowAuthPage(false)}
          onAuthenticated={handleAuthenticated}
          onSwitchDemo={handleSwitchDemo}
        />
        {toastEl}
      </>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#FAF9F7] text-[#141210]">
      {/* Top Bar Contract: strictly 3 zones */}
      <header className="flex h-16 shrink-0 items-center justify-between gap-8 border-b border-[#E7E3DC] bg-white px-6">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => setView('genie')}
          className="font-display text-xl font-bold tracking-tight text-[#141210] whitespace-nowrap shrink-0"
        >
          Twiggy
        </button>

        {/* Zone 2: 4 clean single-line text nav links */}
        <nav className="flex items-center gap-6 text-sm font-medium">
          {(
            [
              { id: 'genie', label: 'Genie' },
              { id: 'restaurants', label: 'Restaurants' },
              { id: 'orders', label: 'Orders' },
              { id: 'mcp', label: 'MCP' },
            ] as const
          ).map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`relative py-1 transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'text-[#141210]' : 'text-[#736C64] hover:text-[#141210]'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute inset-x-0 -bottom-[19px] h-[2px] bg-[#D9480F]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-2 shrink-0">
          {showCartSidebar && (
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E7E3DC] text-[#141210] lg:hidden"
              aria-label="Open cart"
            >
              <ShoppingBag className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => openAccountTab('profile')}
            className="rounded-lg bg-[#141210] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#2C2824] whitespace-nowrap shrink-0"
          >
            {user ? user.name.split(' ')[0] : 'Sign in'}
          </button>
        </div>
      </header>

      {/* Main workspace */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {booting ? (
          <div className="flex flex-1 items-center justify-center text-sm text-[#736C64]">
            Loading Twiggy Genie...
          </div>
        ) : !user ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <h1 className="font-display text-2xl font-semibold text-[#141210]">
              Sign in to Twiggy Genie
            </h1>
            <p className="mt-2 max-w-md text-sm text-[#5C564F]">
              Choose one of the 3 pre-seeded test profiles or create an account to receive your personal MCP Bearer token.
            </p>
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className="mt-5 rounded-lg bg-[#D9480F] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#B83B0A]"
            >
              Open accounts
            </button>
          </div>
        ) : (
          <>
            <div className="min-w-0 flex-1 overflow-hidden">
              {view === 'genie' && (
                <GenieView
                  user={user}
                  messages={messages}
                  setMessages={setMessages}
                  onCartUpdated={setCart}
                  onOrderPlaced={handleOrderPlaced}
                  onOpenOrders={() => setView('orders')}
                  onNotify={notify}
                />
              )}
              {view === 'restaurants' && (
                <RestaurantsView user={user} onCartUpdated={setCart} onNotify={notify} />
              )}
              {view === 'orders' && (
                <OrdersView
                  orders={orders}
                  onRefresh={refreshOrders}
                  onOrderUpdated={handleOrderUpdated}
                  onNotify={notify}
                />
              )}
              {view === 'mcp' && (
                <McpConsoleView
                  user={user}
                  mcpToken={mcpToken}
                  mcpEndpoint={mcpEndpoint}
                  onTokenRotated={(payload) => {
                    setUser(payload.user);
                    setMcpToken(payload.mcpToken);
                  }}
                  onCartUpdated={setCart}
                  onOrdersChanged={refreshOrders}
                  onNotify={notify}
                />
              )}
            </div>

            {/* Desktop docked live cart panel */}
            {showCartSidebar && (
              <div className="hidden w-[340px] shrink-0 lg:block xl:w-[372px]">
                <CartPanel
                  user={user}
                  cart={cart}
                  activeOrder={activeOrder}
                  onCityChange={handleCityChange}
                  onOpenAccount={() => openAccountTab('profile')}
                  onOpenPayments={() => openAccountTab('payments')}
                  onCartUpdated={setCart}
                  onOrderPlaced={handleOrderPlaced}
                  onNavigateOrders={() => setView('orders')}
                  onNotify={notify}
                />
              </div>
            )}

            {/* Mobile cart drawer */}
            {showCartSidebar && mobileCartOpen && (
              <div
                className="fixed inset-0 z-40 flex justify-end bg-[#141210]/40 lg:hidden"
                onClick={() => setMobileCartOpen(false)}
              >
                <div
                  className="relative h-full w-full max-w-sm bg-white shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => setMobileCartOpen(false)}
                    className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-lg bg-[#FAF9F7] text-[#5C564F]"
                    aria-label="Close cart"
                  >
                    <X className="h-4 w-4" />
                  </button>
                  <CartPanel
                    user={user}
                    cart={cart}
                    activeOrder={activeOrder}
                    onCityChange={handleCityChange}
                    onOpenAccount={() => {
                      setMobileCartOpen(false);
                      openAccountTab('profile');
                    }}
                    onOpenPayments={() => {
                      setMobileCartOpen(false);
                      openAccountTab('payments');
                    }}
                    onCartUpdated={setCart}
                    onOrderPlaced={(ord) => {
                      handleOrderPlaced(ord);
                      setMobileCartOpen(false);
                    }}
                    onNavigateOrders={() => {
                      setMobileCartOpen(false);
                      setView('orders');
                    }}
                    onNotify={notify}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* Account & safety rules modal */}
      <AccountModal
        open={accountOpen}
        initialTab={accountTab}
        onClose={() => setAccountOpen(false)}
        user={user}
        demoAccounts={demoAccounts}
        onSwitchDemo={handleSwitchDemo}
        onProfileSaved={handleProfileSaved}
        onAuthenticated={handleAuthenticated}
        onOpenAuthPage={(mode) => {
          setAuthPageMode(mode);
          setShowAuthPage(true);
        }}
        onSignOut={handleSignOut}
      />

      {/* Toast notification */}
      {toastEl}
    </div>
  );
}
