import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Plus,
  Search,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import type {
  CartSummary,
  City,
  Dish,
  Restaurant,
  SafetyCheck,
  UserProfile,
} from '../types/domain';
import { CITIES } from '../types/domain';
import { api } from '../lib/api';

interface RestaurantsViewProps {
  user: UserProfile;
  onCartUpdated: (cart: CartSummary) => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function RestaurantsView({ user, onCartUpdated, onNotify }: RestaurantsViewProps) {
  const [cityFilter, setCityFilter] = useState<string>(user.city);
  const [query, setQuery] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [fastOnly, setFastOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'rating' | 'delivery_time' | 'cost_low'>('rating');
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedRestId, setSelectedRestId] = useState<string | null>(null);
  const [menuData, setMenuData] = useState<{
    restaurant: Restaurant;
    dishes: Array<Dish & { safety?: SafetyCheck }>;
  } | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);

  // Sync city filter when user updates city in cart/account
  useEffect(() => {
    setCityFilter(user.city);
  }, [user.city]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .restaurants({
        city: cityFilter,
        query: query.trim() || undefined,
        vegOnly,
        maxDeliveryMinutes: fastOnly ? 25 : undefined,
        sortBy,
      })
      .then((res) => {
        if (active) setRestaurants(res.restaurants);
      })
      .catch((err) => {
        if (active) onNotify(err instanceof Error ? err.message : 'Failed to load restaurants.', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [cityFilter, query, vegOnly, fastOnly, sortBy]);

  useEffect(() => {
    if (!selectedRestId) {
      setMenuData(null);
      return;
    }
    let active = true;
    setMenuLoading(true);
    api
      .restaurantMenu(selectedRestId)
      .then((data) => {
        if (active) setMenuData(data);
      })
      .catch((err) => {
        if (active) onNotify(err instanceof Error ? err.message : 'Could not load menu.', 'error');
      })
      .finally(() => {
        if (active) setMenuLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedRestId, user.allergens, user.dietaryPreferences]);

  const handleAddDish = async (dish: Dish & { safety?: SafetyCheck }) => {
    setAddingId(dish.id);
    try {
      const res = await api.addToCart({ dishId: dish.id, quantity: 1 });
      if (res.ok) {
        onCartUpdated(res.cart);
        onNotify(`Added ${dish.name} to cart.`, 'success');
      } else {
        onNotify(res.error || 'Blocked by safety guard.', 'error');
      }
    } catch (err) {
      const data = (err as { data?: { code?: string; error?: string } }).data;
      if (data?.code === 'RESTAURANT_CONFLICT') {
        try {
          const replaced = await api.addToCart({
            dishId: dish.id,
            quantity: 1,
            replaceCart: true,
          });
          onCartUpdated(replaced.cart);
          onNotify(`Replaced cart with ${dish.restaurantName}.`, 'success');
        } catch (nested) {
          onNotify(nested instanceof Error ? nested.message : 'Could not switch restaurant.', 'error');
        }
      } else {
        onNotify(data?.error || (err instanceof Error ? err.message : 'Could not add dish.'), 'error');
      }
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#FAF9F7]">
      <div className="mx-auto max-w-5xl px-6 py-8">
        {/* Header */}
        <div className="flex flex-col gap-4 border-b border-[#E7E3DC] pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#141210] sm:text-3xl">
              Restaurants
            </h1>
            <p className="mt-1 text-sm text-[#5C564F]">
              Explore 18 kitchens across 6 cities with live allergen checks for {user.name}.
            </p>
          </div>
          <div className="text-xs text-[#5C564F]">
            <span>{restaurants.length} kitchens shown</span>
          </div>
        </div>

        {/* Filter bar */}
        <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['All', ...CITIES] as Array<'All' | City>).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCityFilter(c)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  cityFilter === c
                    ? 'bg-[#141210] text-white'
                    : 'border border-[#E7E3DC] bg-white text-[#5C564F] hover:text-[#141210]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8E867D]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search dish or cuisine..."
                className="w-48 rounded-lg border border-[#DDD7CD] bg-white py-1.5 pl-8 pr-3 text-xs text-[#141210] focus:border-[#D9480F] focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setVegOnly((v) => !v)}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                vegOnly
                  ? 'border-[#15803D] bg-[#F0FDF4] text-[#166534]'
                  : 'border-[#E7E3DC] bg-white text-[#5C564F] hover:text-[#141210]'
              }`}
            >
              Pure veg
            </button>

            <button
              type="button"
              onClick={() => setFastOnly((v) => !v)}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                fastOnly
                  ? 'border-[#D9480F] bg-[#FFF4EE] text-[#B83B0A]'
                  : 'border-[#E7E3DC] bg-white text-[#5C564F] hover:text-[#141210]'
              }`}
            >
              Under 25 min
            </button>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'rating' | 'delivery_time' | 'cost_low')}
              aria-label="Sort restaurants"
              className="rounded-lg border border-[#DDD7CD] bg-white px-2.5 py-1.5 text-xs text-[#141210] focus:border-[#D9480F] focus:outline-none"
            >
              <option value="rating">Top rated</option>
              <option value="delivery_time">Fastest delivery</option>
              <option value="cost_low">Lowest cost</option>
            </select>
          </div>
        </div>

        {/* Grid */}
        {loading ? (
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div
                key={n}
                className="h-72 animate-pulse rounded-xl border border-[#E7E3DC] bg-white"
              />
            ))}
          </div>
        ) : restaurants.length === 0 ? (
          <div className="mt-10 rounded-xl border border-[#E7E3DC] bg-white p-10 text-center">
            <p className="text-sm font-medium text-[#141210]">No restaurants match these filters</p>
            <button
              type="button"
              onClick={() => {
                setCityFilter('All');
                setQuery('');
                setVegOnly(false);
                setFastOnly(false);
              }}
              className="mt-3 rounded-lg bg-[#D9480F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B83B0A]"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {restaurants.map((rest) => (
              <button
                key={rest.id}
                type="button"
                onClick={() => setSelectedRestId(rest.id)}
                className="group flex flex-col overflow-hidden rounded-xl border border-[#E7E3DC] bg-white text-left transition-all hover:-translate-y-0.5 hover:border-[#CFC8BC]"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#ECE8E1]">
                  {rest.imageUrl ? (
                    <img
                      src={rest.imageUrl}
                      alt={rest.name}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div
                      className="flex h-full w-full items-center justify-center font-display text-2xl font-semibold text-white/90"
                      style={{ backgroundColor: rest.accentTone }}
                    >
                      {rest.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <div className="text-xs text-[#736C64]">
                    {rest.city} · {rest.area}
                  </div>
                  <div className="mt-1 flex items-start justify-between gap-2">
                    <h3 className="font-display text-base font-semibold text-[#141210]">
                      {rest.name}
                    </h3>
                    <span className="inline-flex shrink-0 items-center gap-1 font-mono text-xs font-medium tabular-nums text-[#141210]">
                      <Star className="h-3 w-3 fill-[#D9480F] text-[#D9480F]" />
                      {rest.rating.toFixed(1)}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#5C564F]">
                    {rest.tagline}
                  </p>
                  <div className="mt-auto flex items-center justify-between border-t border-[#EFECE6] pt-3 text-xs text-[#5C564F]">
                    <span className="font-mono tabular-nums">
                      {rest.deliveryMinutes} min · ₹{rest.costForTwo} for two
                    </span>
                    <span className={rest.isPureVeg ? 'text-[#15803D] font-medium' : 'text-[#736C64]'}>
                      {rest.isPureVeg ? 'Pure veg' : 'View menu'}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Menu slide-over drawer */}
      {selectedRestId && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-[#141210]/35 backdrop-blur-[1px]"
          onClick={() => setSelectedRestId(null)}
        >
          <div
            className="flex h-full w-full max-w-xl flex-col border-l border-[#E7E3DC] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-[#E7E3DC] px-6 py-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#141210]">
                  {menuData?.restaurant.name || 'Loading menu...'}
                </h2>
                {menuData && (
                  <p className="mt-0.5 text-xs text-[#5C564F]">
                    {menuData.restaurant.city} · {menuData.restaurant.area} ·{' '}
                    {menuData.restaurant.deliveryMinutes} min · {menuData.restaurant.cuisines.join(', ')}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedRestId(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#5C564F] hover:bg-[#F3F0EA] hover:text-[#141210]"
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4">
              {menuLoading ? (
                <div className="space-y-4">
                  {[1, 2, 3, 4].map((n) => (
                    <div key={n} className="h-24 animate-pulse rounded-lg bg-[#FAF9F7]" />
                  ))}
                </div>
              ) : (
                <div className="divide-y divide-[#EFECE6]">
                  {menuData?.dishes.map((dish) => {
                    const isUnsafe = dish.safety && !dish.safety.safe;
                    return (
                      <div key={dish.id} className="flex items-start justify-between gap-4 py-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-xs text-[#5C564F]">
                            <span
                              className={`inline-block h-2 w-2 rounded-full ${
                                dish.isVeg ? 'bg-[#15803D]' : 'bg-[#B91C1C]'
                              }`}
                            />
                            <span>{dish.isVegan ? 'Vegan' : dish.isVeg ? 'Vegetarian' : 'Non-veg'}</span>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize">{dish.spiceLevel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{dish.calories} kcal</span>
                          </div>
                          <h3 className="mt-1 text-sm font-semibold text-[#141210]">{dish.name}</h3>
                          <p className="mt-1 text-xs leading-relaxed text-[#5C564F]">
                            {dish.description}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                            <span className="font-mono font-semibold tabular-nums text-[#141210]">
                              ₹{dish.price}
                            </span>
                            {dish.allergens.length > 0 ? (
                              <span className="text-[#736C64]">
                                Allergens: {dish.allergens.join(', ')}
                              </span>
                            ) : (
                              <span className="text-[#166534]">No major allergens</span>
                            )}
                          </div>
                          {isUnsafe ? (
                            <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#B91C1C]">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              <span>{dish.safety!.warnings.join(' ')}</span>
                            </div>
                          ) : (
                            <div className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#166534]">
                              <ShieldCheck className="h-3.5 w-3.5" />
                              <span>Safe for your profile</span>
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={addingId === dish.id}
                          onClick={() => handleAddDish(dish)}
                          className={`mt-2 inline-flex shrink-0 items-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                            isUnsafe
                              ? 'border-[#B91C1C]/40 bg-[#FEF2F2] text-[#991B1B] hover:bg-[#FEE2E2]'
                              : 'border-[#E7E3DC] bg-[#FAF9F7] text-[#141210] hover:border-[#D9480F] hover:text-[#D9480F]'
                          }`}
                        >
                          {addingId === dish.id ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Plus className="h-3.5 w-3.5" />
                          )}
                          <span>{isUnsafe ? 'Blocked' : 'Add'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
