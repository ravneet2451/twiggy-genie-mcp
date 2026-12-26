import { useEffect, useState } from 'react';
import { FastForward, Pause, Play, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import type { Order, OrderStatus } from '../types/domain';
import { ORDER_STAGE_SEQUENCE } from '../types/domain';
import { api } from '../lib/api';

interface OrdersViewProps {
  orders: Order[];
  onRefresh: () => Promise<void>;
  onOrderUpdated: (order: Order) => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

const STAGE_META: Record<OrderStatus, string> = {
  confirmed: 'Confirmed',
  preparing: 'Preparing',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export function OrdersView({ orders, onRefresh, onOrderUpdated, onNotify }: OrdersViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  // Poll while any active order has auto-simulate running
  useEffect(() => {
    const hasAuto = orders.some(
      (o) => o.autoSimulate && o.status !== 'delivered' && o.status !== 'cancelled'
    );
    if (!hasAuto) return;
    const timer = setInterval(() => {
      onRefresh().catch(() => undefined);
    }, 3500);
    return () => clearInterval(timer);
  }, [orders, onRefresh]);

  const handleAdvance = async (orderId: string) => {
    setBusyId(orderId);
    try {
      const res = await api.advanceOrder(orderId);
      if (res.ok && res.order) {
        onOrderUpdated(res.order);
        onNotify(`${orderId} moved to ${STAGE_META[res.order.status]}.`, 'success');
      } else {
        onNotify(res.error || 'Could not advance order.', 'error');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Advance failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (orderId: string) => {
    setBusyId(orderId);
    try {
      const res = await api.cancelOrder(orderId);
      if (res.ok && res.order) {
        onOrderUpdated(res.order);
        onNotify(`Order ${orderId} cancelled.`, 'info');
      } else {
        onNotify(res.error || 'Could not cancel order.', 'error');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Cancel failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleAuto = async (order: Order) => {
    setBusyId(order.id);
    try {
      const res = await api.setOrderAuto(order.id, !order.autoSimulate);
      onOrderUpdated(res.order);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update simulator.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#FAF9F7]">
      <div className="mx-auto max-w-4xl px-6 py-8">
        <div className="flex items-end justify-between border-b border-[#E7E3DC] pb-6">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#141210] sm:text-3xl">
              Orders &amp; status simulator
            </h1>
            <p className="mt-1 text-sm text-[#5C564F]">
              Advance stages manually or let the server timer simulate live delivery progression.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onRefresh()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E3DC] bg-white px-3 py-2 text-xs font-medium text-[#141210] hover:bg-[#F3F0EA]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        {orders.length === 0 ? (
          <div className="mt-8 rounded-xl border border-[#E7E3DC] bg-white p-10 text-center">
            <p className="text-sm font-medium text-[#141210]">No orders yet</p>
            <p className="mt-1 text-xs text-[#736C64]">
              Place an order through Genie chat, the Restaurants menu, or via <span className="font-mono">/mcp</span>.
            </p>
          </div>
        ) : (
          <div className="mt-6 space-y-5">
            {orders.map((order) => {
              const stageIdx = ORDER_STAGE_SEQUENCE.indexOf(order.status);
              const isTerminal = order.status === 'delivered' || order.status === 'cancelled';

              return (
                <article
                  key={order.id}
                  className="rounded-xl border border-[#E7E3DC] bg-white p-5 sm:p-6"
                >
                  {/* Top meta */}
                  <div className="flex flex-col gap-3 border-b border-[#EFECE6] pb-4 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-[#5C564F]">
                        <span className="font-mono font-medium text-[#141210]">{order.id}</span>
                        <span aria-hidden="true">·</span>
                        <span>{order.city}</span>
                        <span aria-hidden="true">·</span>
                        <span>{order.paymentLabel || order.paymentMethod}</span>
                        {order.paymentStatus && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                order.paymentStatus === 'refunded'
                                  ? 'text-[#B91C1C]'
                                  : order.paymentStatus === 'pending_cod'
                                  ? 'text-[#B45309]'
                                  : 'text-[#15803D]'
                              }
                            >
                              {order.paymentStatus === 'refunded'
                                ? 'Refunded'
                                : order.paymentStatus === 'pending_cod'
                                ? 'Pay on delivery'
                                : 'Paid'}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-semibold ${
                            order.status === 'cancelled'
                              ? 'text-[#B91C1C]'
                              : order.status === 'delivered'
                              ? 'text-[#15803D]'
                              : 'text-[#D9480F]'
                          }`}
                        >
                          {STAGE_META[order.status]}
                        </span>
                      </div>
                      <h2 className="mt-1 font-display text-lg font-semibold text-[#141210]">
                        {order.restaurantName}
                      </h2>
                      <p className="mt-0.5 text-xs text-[#736C64]">
                        {order.address.label} · {order.address.line1}, {order.address.area}
                      </p>
                    </div>

                    <div className="text-left sm:text-right">
                      <div className="font-mono text-lg font-semibold tabular-nums text-[#141210]">
                        ₹{order.total}
                      </div>
                      <div className="text-xs text-[#736C64]">
                        Est. {order.estimatedDeliveryMinutes} min
                      </div>
                    </div>
                  </div>

                  {/* 4-stage simulator bar */}
                  {order.status !== 'cancelled' && (
                    <div className="py-5">
                      <div className="grid grid-cols-4 gap-2">
                        {ORDER_STAGE_SEQUENCE.map((stage, i) => {
                          const completed = stageIdx >= i;
                          return (
                            <div key={stage} className="space-y-1.5">
                              <div
                                className={`h-1.5 w-full rounded-full transition-colors ${
                                  completed ? 'bg-[#D9480F]' : 'bg-[#ECE8E1]'
                                }`}
                              />
                              <div
                                className={`text-xs ${
                                  completed ? 'font-medium text-[#141210]' : 'text-[#8E867D]'
                                }`}
                              >
                                {STAGE_META[stage]}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Items & safety audit */}
                  <div className="grid grid-cols-1 gap-4 border-t border-[#EFECE6] pt-4 sm:grid-cols-12">
                    <div className="space-y-1 sm:col-span-7">
                      {order.items.map((item) => (
                        <div key={item.dishId} className="flex justify-between text-xs text-[#3D3832]">
                          <span>
                            {item.quantity} × {item.name}
                          </span>
                          <span className="font-mono tabular-nums">
                            ₹{item.price * item.quantity}
                          </span>
                        </div>
                      ))}
                      <div className="mt-2 flex items-center gap-1.5 pt-2 text-xs text-[#166534]">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Safety audit:{' '}
                          {order.safetyAudit.declaredAllergens.length
                            ? `verified free of ${order.safetyAudit.declaredAllergens.join(', ')}`
                            : 'no allergen conflicts'}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1 border-t border-[#EFECE6] pt-3 text-xs text-[#5C564F] sm:col-span-5 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
                      <div className="font-medium text-[#141210]">
                        Partner: {order.deliveryPartner.name}
                      </div>
                      <div>{order.deliveryPartner.vehicle}</div>
                      <div className="pt-1 text-[#736C64]">
                        Latest: {order.timeline[order.timeline.length - 1]?.note}
                      </div>
                    </div>
                  </div>

                  {/* Simulator controls */}
                  {!isTerminal && (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE6] pt-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() => handleAdvance(order.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#D9480F] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#B83B0A] disabled:opacity-60"
                        >
                          <FastForward className="h-3.5 w-3.5" />
                          <span>Advance status</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() => handleToggleAuto(order)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E3DC] bg-[#FAF9F7] px-3 py-1.5 text-xs font-medium text-[#141210] transition-colors hover:bg-[#EFECE6]"
                        >
                          {order.autoSimulate ? (
                            <>
                              <Pause className="h-3.5 w-3.5" />
                              <span>Pause auto</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5" />
                              <span>Auto-simulate</span>
                            </>
                          )}
                        </button>
                      </div>

                      {order.status !== 'out_for_delivery' && (
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() => handleCancel(order.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E3DC] px-3 py-1.5 text-xs font-medium text-[#B91C1C] transition-colors hover:bg-[#FEF2F2]"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Cancel</span>
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
