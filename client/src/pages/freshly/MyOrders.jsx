import React from "react";
import {
  Package,
  ChevronRight,
  Clock,
  CheckCircle2,
  Truck,
  XCircle,
  ShoppingBag,
  ArrowLeft,
  RotateCcw
} from "lucide-react";
import { Link } from "react-router-dom";
import { useMyOrders } from "@/hooks/use-order";
import { useVariantImages } from "@/hooks/use-variant";
import { useOrderAgain } from "@/hooks/use-addToCart";
import { getToken } from "@/lib/tokenStorage";
import { customerStatus, orderTime } from "@/lib/customerStatus";

const TONE_COLOR = {
  done: "bg-success/10 text-success border-success/30",
  moving: "bg-blue-100 text-blue-700 border-blue-200",
  waiting: "bg-yellow-100 text-yellow-700 border-yellow-200",
  stopped: "bg-destructive/10 text-destructive border-destructive/30",
};
const TONE_ICON = { done: CheckCircle2, moving: Truck, waiting: Clock, stopped: XCircle };
// Finished orders can be bought again in one tap.
const ORDER_AGAIN_STATUSES = ["DELIVERED", "CANCELLED"];
const THUMBS = 4;

const MyOrders = () => {
  const { orders, isLoading, isError, hasMore, loadMore, loadingMore } = useMyOrders();
  const images = useVariantImages(orders.flatMap((order) => order.items));
  const orderAgain = useOrderAgain();

  // Checks the token, not state.auth: that is only filled once the profile call returns, so a logged-in refresh would see this.
  if (!getToken()) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center px-4 py-16 text-center">
        <div className="mb-4 rounded-full bg-gray-50 p-6 text-gray-400">
          <Package className="h-12 w-12" />
        </div>
        <h3 className="text-xl font-bold text-gray-900">Log in to see your orders</h3>
        <p className="mt-2 text-gray-500">Your orders show up here once you're logged in.</p>
        <Link
          to="/phone-login"
          className="mt-8 rounded-xl bg-primary px-8 py-3 text-sm font-bold text-white transition-colors hover:bg-primary/90"
        >
          Log in
        </Link>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-muted py-12">
        <div className="mx-auto max-w-4xl px-4">
          <div className="mb-8 h-8 w-48 skeleton-shimmer rounded" />
          {[1, 2, 3].map((i) => (
            <div key={i} className="mb-6 h-48 skeleton-shimmer rounded-xl shadow-sm" style={{ animationDelay: `${i * 120}ms` }} />
          ))}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-muted p-4 text-center">
        <XCircle className="mb-4 h-12 w-12 text-destructive" />
        <h2 className="text-xl font-bold text-gray-900">Failed to load orders</h2>
        <p className="mt-2 text-gray-600">Please try again later.</p>
        <Link to="/shop" className="mt-6 font-medium text-primary hover:underline">
          Return to Shop
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted py-12">
      <div className="mx-auto max-w-4xl px-4">
        {/* Header */}
        <div className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-foreground">
              My Orders
            </h1>
            <p className="mt-1 text-gray-500">
              Check the status of your recent orders and manage them.
            </p>
          </div>
          <Link
            to="/shop"
            className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Continue Shopping
          </Link>
        </div>

        {/* Orders List */}
        {orders.length > 0 ? (
          <div className="space-y-4">
            {orders.map((order) => {
              const { label, tone } = customerStatus(order.status);
              const Icon = TONE_ICON[tone];
              const items = order.items || [];
              const names = items.slice(0, 2).map((item) => item.product_name).join(", ");
              return (
                <div
                  key={order.id}
                  className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm transition-all hover:shadow-md"
                >
                  {/* Order Header */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 bg-gray-50/50 px-5 py-3">
                    <div>
                      <p className="text-sm font-bold text-gray-900">{order.order_number ?? `Order ${order.id}`}</p>
                      <p className="text-xs text-gray-500">{orderTime(order.placed_at || order.created_at)}</p>
                    </div>
                    <div className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${TONE_COLOR[tone]}`}>
                      <Icon className="h-4 w-4" />
                      {label}
                    </div>
                  </div>

                  {/* Items: a few pictures, the first names, the count */}
                  <div className="flex flex-wrap items-center gap-4 px-5 py-4">
                    <div className="flex gap-2">
                      {items.slice(0, THUMBS).map((item) => (
                        <div key={item.id} title={item.product_name} className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-lg border border-gray-100 bg-gray-50">
                          {images.get(Number(item.variant_id)) ? (
                            <img src={images.get(Number(item.variant_id))} alt={item.product_name} className="h-full w-full object-cover" />
                          ) : (
                            <Package className="h-5 w-5 text-gray-300" />
                          )}
                        </div>
                      ))}
                      {items.length > THUMBS && (
                        <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-gray-100 text-xs font-bold text-gray-500">
                          +{items.length - THUMBS}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-gray-900">
                        {names}{items.length > 2 ? ` +${items.length - 2} more` : ""}
                      </p>
                      <p className="text-xs text-gray-500">{items.length} {items.length === 1 ? "item" : "items"}</p>
                    </div>
                  </div>

                  {/* Order Footer */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-50 bg-gray-50/30 px-5 py-3">
                    <p className="text-lg font-extrabold text-primary">₹{order.total_amount}</p>
                    <div className="flex gap-2">
                      {ORDER_AGAIN_STATUSES.includes(order.status) && (
                        <button
                          type="button"
                          disabled={orderAgain.isPending}
                          onClick={() => orderAgain.mutate(order)}
                          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-bold text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-60"
                        >
                          <RotateCcw className="h-4 w-4" />
                          Order again
                        </button>
                      )}
                      <Link
                        to={`/orders/${order.id}`}
                        className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary/90"
                      >
                        Details
                        <ChevronRight className="h-4 w-4" />
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
            {hasMore && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => loadMore()}
                className="w-full rounded-xl border border-gray-200 bg-white py-3 text-sm font-bold text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-60"
              >
                {loadingMore ? "Loading..." : "Show more orders"}
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 bg-white p-12 text-center">
            <div className="mb-4 rounded-full bg-gray-50 p-6 text-gray-400">
              <ShoppingBag className="h-12 w-12" />
            </div>
            <h3 className="text-xl font-bold text-gray-900">No orders found</h3>
            <p className="mt-2 text-gray-500">
              You haven't placed any orders yet. Start shopping to fill your list!
            </p>
            <Link
              to="/shop"
              className="mt-8 rounded-xl bg-primary px-8 py-3 text-sm font-bold text-white shadow-lg shadow-primary/20 transition-all hover:scale-105 hover:bg-primary/90"
            >
              Start Shopping
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};

export default MyOrders;
