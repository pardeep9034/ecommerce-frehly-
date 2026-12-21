import React, { useState } from "react";
import {
  ArrowLeft, 
  MapPin, 
  CreditCard, 
  Calendar, 
  Package, 
  CheckCircle2, 
  Clock, 
  Truck, 
  XCircle,
  Receipt,
  Download,
  ShoppingCart,
  Undo2,
  HelpCircle,
  Phone,
  RotateCcw
} from "lucide-react";
import ReturnForm, { RETURN_TERMS } from "@/components/freshly/ReturnForm";
import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useOrderDetail, useConfirmPartialOrder, useRetryPayment, useCancelOrder } from "@/hooks/use-order";
import { useMyRider } from "@/hooks/use-delivery";
import { useVariantImages } from "@/hooks/use-variant";
import { useOrderAgain } from "@/hooks/use-addToCart";
import { openRazorpayCheckout } from "@/lib/razorpay";
import OrderApi from "@/apis/orderApi";
import { customerStatus, ORDER_STAGES, orderTime } from "@/lib/customerStatus";
import { toast } from "@/components/ui/sonner";

const RETRYABLE_STATUSES = ["PENDING_PAYMENT", "PAYMENT_FAILED", "PAYMENT_EXPIRED"];
// A rider is on the order: assigned, carrying it, or mid-handover.
const RIDER_STATUSES = ["ASSIGNED", "PICKED_UP", "OUT_FOR_DELIVERY", "HANDOVER_IN_PROGRESS"];
const ORDER_AGAIN_STATUSES = ["DELIVERED", "CANCELLED"];
// payments.status as the customer reads it, and its badge colour.
const PAYMENT_TEXT = {
  SUCCESS: ["Paid", "bg-success/10 text-success"],
  PENDING: ["Pending", "bg-yellow-100 text-yellow-700"],
  FAILED: ["Failed", "bg-destructive/10 text-destructive"],
  EXPIRED: ["Timed out", "bg-destructive/10 text-destructive"],
  REFUNDED: ["Refunded", "bg-success/10 text-success"],
};

// A returned line's refund, as the customer sees it. NOT_NEEDED: paid at the door, so nothing was taken for it.
const REFUND_TEXT = {
  PENDING: "Refund once the store checks it",
  SENT: "Refunded",
  DUE: "Refund on its way",
  FAILED: "Refund on its way",
  NOT_NEEDED: "Not charged",
};
// A customer's return before the refund step. REJECTED never shows the store's internal reason.
const REVIEW_TEXT = {
  REQUESTED: "Waiting for review",
  APPROVED: "A rider will collect it",
  REJECTED: "Doesn't comply with our return terms",
};
const RETURN_WINDOW_MS = 24 * 60 * 60 * 1000;
// The customer can cancel until the store finishes picking (order.service CUSTOMER_CANCEL_STATUSES).
const CANCELLABLE_STATUSES = ["PLACED", "CONFIRMED"];
const CANCEL_REASONS = ["Ordered by mistake", "Changed my mind", "Delivery is taking too long", "Found a better price", "Other"];

const OrderDetail = () => {
  const { orderId } = useParams();
  const queryClient = useQueryClient();
  const { order, isLoading, isError } = useOrderDetail(orderId);
  const confirmPartialOrder = useConfirmPartialOrder(orderId);
  const retryPayment = useRetryPayment(orderId);
  const cancelOrder = useCancelOrder(orderId);
  const orderAgain = useOrderAgain();
  const images = useVariantImages(order?.items);
  // Also while an approved return waits for collection: the rider coming for it shows here too.
  const rider = useMyRider(orderId, order?.status,
    RIDER_STATUSES.includes(order?.status) || Boolean(order?.returns?.some((row) => row.status === "APPROVED")));
  // null = closed; otherwise the item to preselect ("" = none).
  const [returnItemId, setReturnItemId] = useState(null);
  // null = closed; otherwise the picked reason ("" = none yet).
  const [cancelReason, setCancelReason] = useState(null);

  const handleCancel = () => {
    cancelOrder.mutate(cancelReason, {
      onSuccess: () => {
        setCancelReason(null);
        toast.success("Order cancelled.");
      },
      onError: (error) => toast.error(error?.response?.data?.message || "Unable to cancel, please try again"),
    });
  };

  const handleRetryPayment = () => {
    retryPayment.mutate({}, {
      onSuccess: (result) => {
        const { payment_session } = result.data;
        const refresh = () => queryClient.invalidateQueries({ queryKey: ["order-detail", orderId] });
        if (payment_session?.provider_session_id) {
          openRazorpayCheckout({
            paymentSession: payment_session,
            onDone: () => OrderApi.verifyPayment(orderId).catch(() => {}).finally(refresh)
          });
        } else {
          // the server found the earlier payment had gone through
          toast.success("Payment received, your order is placed.");
        }
      },
      onError: () => toast.error("Unable to retry payment, please try again"),
    });
  };

  const handleConfirmPartial = (decision) => {
    confirmPartialOrder.mutate(decision, {
      onSuccess: () => {
        toast.success(
          decision === "ACCEPT_PARTIAL"
            ? "Continuing with the available items."
            : "Order cancelled."
        );
      },
      onError: () => toast.error("Unable to process your choice, please try again"),
    });
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-muted py-12">
        <div className="mx-auto max-w-5xl px-4">
          <div className="mb-8 h-8 w-48 skeleton-shimmer rounded" />
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
            <div className="lg:col-span-2 space-y-6">
              <div className="h-64 skeleton-shimmer rounded-xl shadow-sm" />
              <div className="h-96 skeleton-shimmer rounded-xl shadow-sm" style={{ animationDelay: "120ms" }} />
            </div>
            <div className="h-96 skeleton-shimmer rounded-xl shadow-sm" style={{ animationDelay: "240ms" }} />
          </div>
        </div>
      </div>
    );
  }

  if (isError || !order) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-muted p-4 text-center">
        <XCircle className="mb-4 h-12 w-12 text-destructive" />
        <h2 className="text-xl font-bold text-gray-900">Order Not Found</h2>
        <p className="mt-2 text-gray-600">We couldn't find the details for this order.</p>
        <Link to="/orders" className="mt-6 font-medium text-primary hover:underline">
          Back to My Orders
        </Link>
      </div>
    );
  }

  // Returns: open for 24 h from the first DELIVERED row (the server checks the same).
  const returns = order.returns || [];
  // Return events are logged as DELIVERED -> DELIVERED rows; the Returns card shows those, so the timeline skips them.
  const timeline = (order.statusHistory || []).filter((step) => step.old_status !== step.new_status);
  const deliveredAt = (order.statusHistory || [])
    .filter((step) => step.new_status === "DELIVERED")
    .map((step) => new Date(step.created_at).getTime())
    .sort((a, b) => a - b)[0];
  const canReturn = order.status === "DELIVERED" && deliveredAt && Date.now() - deliveredAt < RETURN_WINDOW_MS;
  const returnable = (order.items || [])
    .map((item) => ({
      ...item,
      remaining: Number(item.quantity) - returns
        .filter((row) => String(row.order_item_id) === String(item.id) && row.status !== "REJECTED")
        .reduce((sum, row) => sum + Number(row.quantity), 0),
    }))
    .filter((item) => item.status !== "NOT_AVAILABLE" && item.remaining > 0);
  const openReturns = returns.filter((row) => row.status !== "REJECTED");
  const refunded = openReturns
    .filter((row) => ["SENT", "DUE"].includes(row.refund_status))
    .reduce((sum, row) => sum + Number(row.refund_amount || 0), 0);
  const returnBadge = order.status === "DELIVERED" && openReturns.length > 0 &&
    `${returnable.length === 0 ? "Fully returned" : "Partly returned"}${refunded > 0 ? ` · ₹${refunded.toFixed(2)} refunded` : ""}`;
  // Cash on delivery charges nothing up front, so there is nothing to refund before delivery.
  const paidOnline = Boolean(order.latest_payment) && order.latest_payment.payment_method !== "COD";
  const canCancel = CANCELLABLE_STATUSES.includes(order.status);
  const { stage } = customerStatus(order.status);
  // Cash on delivery stays PENDING until the rider collects it.
  const payment = order.latest_payment?.payment_method === "COD" && order.latest_payment.status === "PENDING"
    ? ["Pay on delivery", "bg-yellow-100 text-yellow-700"]
    : PAYMENT_TEXT[order.latest_payment?.status] ?? [order.latest_payment?.status, "bg-gray-100 text-gray-700"];
  // What finalize pays back for the items the store didn't have (refunded_amount stays 0 if that refund failed).
  const missingTotal = (order.items || [])
    .filter((item) => item.status === "NOT_AVAILABLE")
    .reduce((sum, item) => sum + Number(item.line_total || 0), 0);

  return (
    <div className="min-h-screen bg-muted py-12">
      <div className="mx-auto max-w-5xl px-4">
        
        {/* Header */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link to="/orders" className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-gray-600 shadow-sm transition-colors hover:bg-gray-50">
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div>
              <h1 className="text-2xl font-extrabold text-foreground">Order Details</h1>
              <p className="text-sm text-gray-500">{order.order_number ?? `Order ${order.id}`}</p>
              {returnBadge && (
                <span className="mt-1 inline-block rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">{returnBadge}</span>
              )}
            </div>
          </div>
          {order.status === "DELIVERED" && (
            <Link
              to={`/orders/${order.id}/receipt`}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-bold text-gray-700 transition-colors hover:bg-gray-50"
            >
              <Download className="h-4 w-4" />
              Order summary
            </Link>
          )}
          {ORDER_AGAIN_STATUSES.includes(order.status) && (
            <button
              type="button"
              disabled={orderAgain.isPending}
              onClick={() => orderAgain.mutate(order)}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
            >
              <RotateCcw className="h-4 w-4" />
              Order again
            </button>
          )}
          {canCancel && cancelReason === null && (
            <button
              type="button"
              onClick={() => setCancelReason("")}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-bold text-gray-700 transition-colors hover:bg-gray-50"
            >
              <XCircle className="h-4 w-4" />
              Cancel order
            </button>
          )}
        </div>

        {canCancel && cancelReason !== null && (
          <div className="mb-8 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
            <h3 className="font-bold text-gray-900">Cancel this order?</h3>
            <p className="mt-1 text-sm text-gray-600">
              {paidOnline
                ? `₹${(Number(order.total_amount) - Number(order.refunded_amount || 0)).toFixed(2)} goes back to the way you paid. Banks usually take 5–7 working days.`
                : "You chose cash on delivery, so nothing was charged."}
            </p>
            <label htmlFor="cancel-reason" className="mt-4 block text-sm font-semibold text-gray-700">Why are you cancelling?</label>
            <select
              id="cancel-reason"
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              className="mt-1 w-full max-w-sm rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
            >
              <option value="" disabled>Pick a reason</option>
              {CANCEL_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
            </select>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                disabled={!cancelReason || cancelOrder.isPending}
                onClick={handleCancel}
                className="rounded-lg bg-destructive px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-destructive/90 disabled:opacity-60"
              >
                {cancelOrder.isPending ? "Cancelling..." : "Cancel order"}
              </button>
              <button
                type="button"
                onClick={() => setCancelReason(null)}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-bold text-gray-700 transition-colors hover:bg-gray-50"
              >
                Keep order
              </button>
            </div>
          </div>
        )}

        {RETRYABLE_STATUSES.includes(order.status) && (
          <div className="mb-8 rounded-2xl border border-yellow-200 bg-yellow-50 p-6">
            <h3 className="flex items-center gap-2 font-bold text-gray-900">
              <Clock className="h-5 w-5 text-yellow-600" />
              {order.status === "PENDING_PAYMENT" ? "Waiting for payment confirmation" : "Payment didn't go through"}
            </h3>
            <p className="mt-2 text-sm text-gray-600">
              {order.status === "PENDING_PAYMENT"
                ? "If you already paid, this page updates automatically once it's confirmed. Didn't finish paying, or want to try again?"
                : "You can retry payment for this order without re-adding your items."}
            </p>
            <button
              type="button"
              disabled={retryPayment.isPending}
              onClick={handleRetryPayment}
              className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
            >
              {retryPayment.isPending ? "Starting payment..." : "Retry Payment"}
            </button>
          </div>
        )}

        {order.status === "AWAITING_CUSTOMER_CONFIRMATION" && (
          <div className="mb-8 rounded-2xl border border-yellow-200 bg-yellow-50 p-6">
            <h3 className="flex items-center gap-2 font-bold text-gray-900">
              <XCircle className="h-5 w-5 text-yellow-600" />
              Some items in your order are unavailable
            </h3>
            <ul className="mt-3 space-y-1 text-sm text-gray-700">
              {(order.items || [])
                .filter((item) => item.status === "NOT_AVAILABLE")
                .map((item) => (
                  <li key={item.id}>
                    <span className="font-semibold">{item.product_name}</span>
                    {item.admin_remarks ? ` — ${item.admin_remarks}` : ""}
                  </li>
                ))}
            </ul>
            <p className="mt-3 text-sm text-gray-600">
              {!paidOnline
                ? `You won't pay the ₹${missingTotal.toFixed(2)} for these.`
                : (order.refunds || []).some((row) => row.status === "FAILED")
                  ? `₹${missingTotal.toFixed(2)} for these will come back to you; the refund is delayed, we're on it.`
                  : `₹${missingTotal.toFixed(2)} for these is on its way back to you.`}{" "}
              Do you want to continue with the remaining items, or cancel the whole order?
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                disabled={confirmPartialOrder.isPending}
                onClick={() => handleConfirmPartial("ACCEPT_PARTIAL")}
                className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
              >
                Continue with available items
              </button>
              <button
                type="button"
                disabled={confirmPartialOrder.isPending}
                onClick={() => handleConfirmPartial("CANCEL_ORDER")}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-bold text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-60"
              >
                Cancel entire order
              </button>
            </div>
          </div>
        )}

        {/* Only sent while the order is on its way, and only to the customer: the rider asks for it at the door. */}
        {order.delivery_code && (
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary/20 bg-white p-6 shadow-sm">
            <div>
              <h3 className="flex items-center gap-2 font-bold text-gray-900">
                <Truck className="h-5 w-5 text-primary" />
                Your delivery code
              </h3>
              <p className="mt-1 text-sm text-gray-600">Share it with the delivery partner when they hand over your order.</p>
            </div>
            <p className="font-mono text-3xl font-extrabold tracking-[0.4em] text-primary">{order.delivery_code}</p>
          </div>
        )}

        {rider && (
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-gray-400">Your delivery partner</p>
              <p className="mt-1 font-bold text-gray-900">{rider.name}</p>
              <p className="text-sm text-gray-600">{rider.phone}</p>
            </div>
            <a
              href={`tel:${rider.phone}`}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary/90"
            >
              <Phone className="h-4 w-4" />
              Call
            </a>
          </div>
        )}

        {returns.length > 0 && (
          <div className="mb-8 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
            <h3 className="flex items-center gap-2 font-bold text-gray-900">
              <Undo2 className="h-5 w-5 text-primary" />
              {order.status === "CANCELLED" ? "Returned to the store" : "Returns"}
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-gray-700">
              {returns.map((row) => {
                const item = (order.items || []).find((i) => String(i.id) === String(row.order_item_id));
                return (
                  <li key={row.id} className="flex flex-wrap justify-between gap-2">
                    <span>
                      <span className="font-semibold">{item?.product_name ?? "Item"}</span> × {Number(row.quantity)}
                    </span>
                    <span className="text-gray-500">{REVIEW_TEXT[row.status] ?? REFUND_TEXT[row.refund_status] ?? ""}</span>
                  </li>
                );
              })}
            </ul>
            {returns.some((row) => row.status === "REJECTED") && (
              <details className="mt-3 text-xs text-gray-500">
                <summary className="cursor-pointer font-medium text-primary">Our return terms</summary>
                <p className="mt-1">{RETURN_TERMS}</p>
              </details>
            )}
          </div>
        )}

        {/* Refunds outside a return (cancel, unavailable items, goodwill): amount, reason and where it stands. */}
        {order.refunds?.length > 0 && (
          <div className="mb-8 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
            <h3 className="flex items-center gap-2 font-bold text-gray-900">
              <Receipt className="h-5 w-5 text-primary" />
              Refunds
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-gray-700">
              {order.refunds.map((row, index) => (
                <li key={index} className="flex flex-wrap justify-between gap-2">
                  <span>{row.reason_label}</span>
                  <span className="font-semibold">
                    ₹{Number(row.amount).toFixed(2)} {row.status === "FAILED" ? "· delayed, we're on it" : "refunded"}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-gray-500">A refund reaches your account in 5–7 working days, the way you paid.</p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">

          {/* Main Content */}
          <div className="lg:col-span-2 space-y-6">
            
            {/* Status Stepper */}
            <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
              <div className="border-b border-gray-100 bg-gray-50/50 px-6 py-4">
                <h3 className="flex items-center gap-2 font-bold text-gray-900">
                  <Package className="h-5 w-5 text-primary" />
                  Delivery Status
                </h3>
              </div>
              <div className="p-8">
                {/* Where the order is now and what comes next; orders off this path (cancelled, failed) show only the history. */}
                {stage !== undefined && (
                  <ol className="mb-8 grid grid-cols-4 gap-2">
                    {ORDER_STAGES.map((name, index) => (
                      <li key={name} aria-current={index === stage ? "step" : undefined} className="flex flex-col gap-2">
                        <span className={`h-1.5 rounded-full ${index <= stage ? "bg-primary" : "bg-gray-200"}`} />
                        <span className={`text-xs ${index === stage ? "font-extrabold text-primary" : index < stage ? "font-semibold text-gray-700" : "text-gray-400"}`}>
                          {name}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
                <div className="relative">
                  {/* Every history row has already happened, so each is shown done; a stop (failed, cancelled) gets a red X. */}
                  {timeline.map((step, index) => {
                    const { label, tone } = customerStatus(step.new_status);
                    const stopped = tone === "stopped";
                    return (
                    <div key={index} className="flex gap-4 pb-8 last:pb-0">
                      <div className="relative flex flex-col items-center">
                         <div className={`z-10 flex h-8 w-8 items-center justify-center rounded-full border-4 border-white text-white shadow-sm ${
                           stopped ? 'bg-destructive' : 'bg-primary'
                         }`}>
                           {stopped ? <XCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                         </div>
                         {index !== timeline.length - 1 && (
                            <div className="absolute top-8 h-full w-0.5 bg-primary" />
                         )}
                      </div>
                      <div className="flex flex-col">
                        <p className={`text-sm font-bold ${stopped ? 'text-destructive' : 'text-gray-900'}`}>
                          {label}
                        </p>
                        <p className="text-xs text-gray-500">{orderTime(step.created_at)}</p>
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Items List */}
            <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
               <div className="border-b border-gray-100 bg-gray-50/50 px-6 py-4">
                <h3 className="flex items-center gap-2 font-bold text-gray-900">
                  <ShoppingCart className="h-5 w-5 text-primary" />
                  Order Items ({order.items.length})
                </h3>
              </div>
              <div className="divide-y divide-gray-100">
                {order.items.map((item) => (
                  <div key={item.id} className="flex items-center gap-6 p-6">
                    <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-gray-100 bg-gray-50">
                      {images.get(Number(item.variant_id)) ? (
                        <img src={images.get(Number(item.variant_id))} alt={item.product_name} className="h-full w-full object-cover" />
                      ) : (
                        <Package className="h-8 w-8 text-gray-300" />
                      )}
                    </div>
                    <div className="flex flex-1 flex-col">
                      <h4 className="font-bold text-gray-900">{item.product_name}</h4>
                      <p className="text-sm text-gray-500">Unit: {item.unit}</p>
                      <p className="mt-1 text-xs font-medium text-gray-400">Qty: {Number(item.quantity)}</p>
                      {canReturn && returnable.some((i) => i.id === item.id) && (
                        <button type="button" onClick={() => setReturnItemId(item.id)}
                          className="mt-1 self-start text-xs font-bold text-primary hover:underline no-print">
                          Report a problem
                        </button>
                      )}
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-bold text-primary">₹{item.line_total}</p>
                      <p className="text-xs text-gray-400">₹{item.selling_price} / unit</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Sidebar Info */}
          <div className="space-y-6">

            {/* Help: returns now; "Talk to us" is the support ticket (later). */}
            <div className="rounded-2xl border border-gray-200 bg-white shadow-sm no-print">
              <div className="border-b border-gray-100 bg-gray-50/50 px-6 py-4">
                <h3 className="flex items-center gap-2 font-bold text-gray-900">
                  <HelpCircle className="h-5 w-5 text-primary" />
                  Help
                </h3>
              </div>
              <div className="space-y-2 p-6">
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400">Order related</p>
                {canReturn && returnable.length > 0 ? (
                  <button type="button" onClick={() => setReturnItemId("")}
                    className="w-full rounded-lg border border-gray-200 px-4 py-2 text-left text-sm font-bold text-gray-700 hover:bg-gray-50">
                    Return the item
                  </button>
                ) : (
                  <p className="text-sm text-gray-500">
                    {order.status === "DELIVERED" ? "Returns close 24 hours after delivery." : "Returns open once the order is delivered."}
                  </p>
                )}
                <button type="button" disabled className="w-full rounded-lg border border-gray-200 px-4 py-2 text-left text-sm font-bold text-gray-400">
                  Talk to us · coming soon
                </button>
              </div>
            </div>

            {/* Payment Summary */}
            <div className="rounded-2xl border border-gray-200 bg-white shadow-sm">
              <div className="border-b border-gray-100 bg-gray-50/50 px-6 py-4">
                <h3 className="flex items-center gap-2 font-bold text-gray-900">
                  <Receipt className="h-5 w-5 text-primary" />
                  Order Summary
                </h3>
              </div>
              <div className="p-6 space-y-4">
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Bag Total (MRP)</span>
                  <span className="font-medium text-gray-900">₹{order.subtotal}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Bag Discount</span>
                  <span className="font-medium text-success">-₹{order.discount_amount}</span>
                </div>
                {/* <div className="flex justify-between text-sm">
                  <span className="text-gray-500">GST (Estimated)</span>
                  <span className="font-medium text-gray-900">₹{order.priceBreakdown.gst}</span>
                </div> */}
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Delivery Charges</span>
                  <span className="font-medium text-gray-900">₹{order.delivery_fee}</span>
                </div>
                <div className="border-t border-dashed border-gray-200 pt-4 flex justify-between">
                  <span className="text-base font-bold text-gray-900">Total Amount</span>
                  <span className="text-xl font-extrabold text-primary">₹{order.total_amount}</span>
                </div>
                {Number(order.discount_amount) > 0 && (
                  <div className="mt-4 rounded-lg bg-success p-3 text-center">
                    <p className="text-xs font-bold text-yellow-300">You saved ₹{order.discount_amount} on this order!</p>
                  </div>
                )}
              </div>
            </div>

            {/* Shipping Info */}
            <div className="rounded-2xl border border-gray-200 bg-white shadow-sm">
              <div className="border-b border-gray-100 bg-gray-50/50 px-6 py-4">
                <h3 className="flex items-center gap-2 font-bold text-gray-900">
                  <MapPin className="h-5 w-5 text-primary" />
                  Shipping Address
                </h3>
              </div>
              <div className="p-6">
                <p className="font-bold text-gray-900">{order.address.full_name}</p>
                <p className="mt-1 text-sm text-gray-600">{order.address.address_line_1}</p>
                <p className="text-sm text-gray-600">{order.address.city}, {order.address.state} - {order.address.postal_code}</p>
                <p className="mt-3 text-sm font-medium text-gray-900">{order.address.phone}</p>
              </div>
            </div>

            {/* Payment Info: no payment row yet (an order still being set up) shows nothing. */}
            {order.latest_payment && (
            <div className="rounded-2xl border border-gray-200 bg-white shadow-sm">
               <div className="border-b border-gray-100 bg-gray-50/50 px-6 py-4">
                <h3 className="flex items-center gap-2 font-bold text-gray-900">
                  <CreditCard className="h-5 w-5 text-primary" />
                  Payment Info
                </h3>
              </div>
              <div className="p-6">
                <div className="flex items-center justify-between mb-2">
                   <p className="text-sm text-gray-500">Method</p>
                   <p className="text-sm font-bold text-gray-900">
                     {order.latest_payment.payment_method === "COD" ? "Cash on delivery" : order.latest_payment.payment_method}
                   </p>
                </div>
                <div className="flex items-center justify-between">
                   <p className="text-sm text-gray-500">Status</p>
                   <p className={`text-xs font-bold px-2 py-0.5 rounded-full ${payment[1]}`}>
                     {payment[0]}
                   </p>
                </div>
              </div>
            </div>
            )}

          </div>
        </div>

      </div>

      {returnItemId !== null && (
        <ReturnForm orderId={orderId} items={returnable} itemId={returnItemId || undefined} onClose={() => setReturnItemId(null)} />
      )}

    </div>
  );
};

export default OrderDetail;
