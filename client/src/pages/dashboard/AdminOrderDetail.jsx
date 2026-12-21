import { useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { ArrowLeft, FileText, RotateCcw } from "lucide-react";
import { useOrderDetail, useRetryRefund } from "@/hooks/use-order";
import { useCustomerStats } from "@/hooks/use-customer";
import { StatusBadge, PaymentStatusBadge } from "@/components/dashboard/OrderTable";
import OrderFulfillmentTab from "@/components/dashboard/OrderFulfillmentTab";
import DeliveryAssignmentTab from "@/components/dashboard/DeliveryAssignmentTab";
import useWarehouse from "@/hooks/use-warehouse";
import { useOrderAssignment } from "@/hooks/use-delivery";
import ReassignRiderDialog from "@/components/dashboard/ReassignRiderDialog";
import GoodwillRefundDialog from "@/components/dashboard/GoodwillRefundDialog";
import { getToken, getTokenRole } from "@/lib/tokenStorage";

// Statuses before a delivery partner is chosen: no assignment to look up yet.
const BEFORE_ASSIGNMENT = ["PENDING_PAYMENT", "PLACED", "CONFIRMED", "AWAITING_CUSTOMER_CONFIRMATION", "READY_FOR_ASSIGNMENT"];

const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";

const PaymentRow = ({ label, value, bold }) => (
  <div className="flex items-center justify-between py-1.5 text-sm">
    <span className="text-muted-foreground">{label}</span>
    <span className={bold ? "font-bold text-foreground" : "font-medium text-foreground"}>{value}</span>
  </div>
);

const AdminOrderDetail = () => {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { warehouses } = useWarehouse(1, 100);
  const { order, isLoading, isError } = useOrderDetail(orderId);
  const retryRefund = useRetryRefund(orderId);
  const customerStats = useCustomerStats(order?.user_id);
  const { assignment } = useOrderAssignment(orderId, !!order && !BEFORE_ASSIGNMENT.includes(order.status));
  const [reassignOpen, setReassignOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  // After pickup the rider has the goods, so a change is a handover, not this.
  const canChangeRider = order?.status === "ASSIGNED" && assignment?.kind === "DELIVERY" && assignment?.status === "ACTIVE";

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-5 w-32 rounded skeleton-shimmer" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <div className="h-48 rounded-xl skeleton-shimmer" />
            <div className="h-64 rounded-xl skeleton-shimmer" style={{ animationDelay: "120ms" }} />
          </div>
          <div className="h-64 rounded-xl skeleton-shimmer" style={{ animationDelay: "240ms" }} />
        </div>
      </div>
    );
  }

  if (isError || !order) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-20">
        <p className="text-lg font-medium text-foreground">Order not found or failed to load</p>
        <button
          type="button"
          onClick={() => navigate("/admin/orders")}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Orders
        </button>
      </div>
    );
  }

  const address = order.address;
  const refundedAmount = Number(order.refunded_amount || 0);
  // Goodwill refunds: the server checks the same rules (order.service goodwillRefund).
  const refundLeft = Math.round((Number(order.total_amount) - refundedAmount) * 100) / 100;
  const delivered = order.status === "DELIVERED";
  const canRefund = ["ADMIN", "SUPER_ADMIN"].includes(getTokenRole(getToken()));
  const refundBlock = !canRefund
    ? "Only admins can issue refunds"
    : !delivered
      ? "Refunds open once the order is delivered"
      : order.collected_method === "CASH" || order.latest_payment?.payment_method === "COD"
        ? "Paid in cash — refund outside the system"
        : (order.returns || []).some((row) => row.status !== "REJECTED")
          ? "This order has a return — refund it through the return"
          : refundLeft <= 0
            ? "Nothing left to refund"
            : null;
  const statusHistory = [...(order.statusHistory || [])].sort(
    (a, b) => new Date(a.created_at) - new Date(b.created_at)
  );
  const warehouseName = order.warehouse_id
    ? warehouses.find((warehouse) => String(warehouse.id) === String(order.warehouse_id))?.name ?? `Warehouse #${order.warehouse_id}`
    : "Not assigned";

  return (
    <div className="space-y-6 lg:space-y-7">
      <button
        type="button"
        onClick={() => navigate("/admin/orders")}
        className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Orders
      </button>

      <div className="rounded-xl border border-border bg-white p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl font-bold text-foreground sm:text-2xl">{order.order_number}</h1>
              <StatusBadge status={order.status} />
              <PaymentStatusBadge status={order.payment_status} />
            </div>
            <p className="mt-1.5 text-sm text-muted-foreground">Placed {formatDateTime(order.created_at)}</p>
          </div>

          <div className="flex gap-2">
            {delivered ? (
              <Link
                to={`/admin/orders/${order.id}/receipt`}
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-white px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
              >
                <FileText className="h-4 w-4" />
                Order summary
              </Link>
            ) : (
              <span title="Available once the order is delivered">
                <button
                  type="button"
                  disabled
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-white px-4 py-2 text-sm font-medium text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FileText className="h-4 w-4" />
                  Order summary
                </button>
              </span>
            )}
            {/* A disabled button gets no hover, so the wrapper carries the reason. */}
            <span title={refundBlock ?? undefined}>
              <button
                type="button"
                disabled={!!refundBlock}
                onClick={() => setRefundOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-white px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" />
                Issue refund
              </button>
            </span>
          </div>
        </div>

        {refundedAmount > 0 && (
          <div className="mt-4 rounded-lg bg-violet/10 px-4 py-2.5 text-sm font-medium text-violet">
            ₹{refundedAmount.toFixed(2)} refunded on this order
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <OrderFulfillmentTab order={order} />

          <div className="rounded-xl border border-border bg-white p-5 shadow-card sm:p-6">
            <h2 className="font-display text-base font-semibold text-foreground">Payment</h2>
            <div className="mt-2 divide-y divide-border">
              <PaymentRow label="Subtotal" value={`₹${Number(order.subtotal).toFixed(2)}`} />
              <PaymentRow label="Delivery fee" value={`₹${Number(order.delivery_fee).toFixed(2)}`} />
              <PaymentRow label="Discount" value={`₹${Number(order.discount_amount || 0).toFixed(2)}`} />
              <PaymentRow label="Refunded" value={`₹${refundedAmount.toFixed(2)}`} />
              <PaymentRow label="Total" value={`₹${Number(order.total_amount).toFixed(2)}`} bold />
            </div>
          </div>

          {order.refunds?.length > 0 && (
            <div className="rounded-xl border border-border bg-white p-5 shadow-card sm:p-6">
              <h2 className="font-display text-base font-semibold text-foreground">Refunds</h2>
              <ul className="mt-2 divide-y divide-border">
                {order.refunds.map((row) => (
                  <li key={row.id} className="py-2 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium text-foreground">{row.reason_label}</span>
                      <span className="font-semibold text-foreground">₹{Number(row.amount).toFixed(2)}</span>
                    </div>
                    {row.note && <p className="mt-0.5 text-xs text-muted-foreground">{row.note}</p>}
                    <p className="mt-0.5 text-xs text-muted-foreground">{formatDateTime(row.created_at)}</p>
                    {/* The gateway refused it: the customer is still owed this. */}
                    {row.status === "FAILED" && (
                      <div className="mt-1 flex flex-wrap items-center gap-3">
                        <span className="text-xs font-semibold text-destructive">Not sent: the payment gateway refused it</span>
                        {canRefund && (
                          <button
                            type="button"
                            disabled={retryRefund.isPending}
                            onClick={() => retryRefund.mutate(row.id)}
                            className="text-xs font-semibold text-primary hover:underline disabled:opacity-60"
                          >
                            {retryRefund.isPending ? "Sending..." : "Retry refund"}
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {retryRefund.isError && (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  {retryRefund.error?.response?.data?.message || "Could not send the refund"}
                </p>
              )}
            </div>
          )}
          {refundOpen && (
            <GoodwillRefundDialog orderId={orderId} orderLabel={order.order_number} max={refundLeft} onClose={() => setRefundOpen(false)} />
          )}

          <div className="rounded-xl border border-border bg-white p-5 shadow-card sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-foreground">Customer</h2>
              <button
                type="button"
                onClick={() => navigate(`/admin/customers?customer=${order.user_id}`)}
                className="text-sm font-medium text-primary hover:underline"
              >
                View customer
              </button>
            </div>
            <p className="mt-2 text-sm font-medium text-foreground">{address?.full_name || `Customer #${order.user_id}`}</p>
            <p className="text-xs text-muted-foreground">Customer #{order.user_id}{address?.phone ? ` · ${address.phone}` : ""}</p>
            {customerStats && (
              <p className="mt-2 inline-flex rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground">
                {customerStats.orders} {customerStats.orders === 1 ? "order" : "orders"} · ₹{customerStats.spent.toLocaleString("en-IN")} spent
              </p>
            )}
            {address && (
              <p className="mt-2 text-sm text-muted-foreground">
                {[address.address_line_1, address.address_line_2, address.landmark, address.city, address.state, address.postal_code]
                  .filter(Boolean)
                  .join(", ")}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-xl border border-border bg-white p-5 shadow-card sm:p-6">
            <h2 className="font-display text-base font-semibold text-foreground">Fulfilment</h2>
            <div className="mt-2 divide-y divide-border">
              <PaymentRow label="Warehouse" value={warehouseName} />
              <PaymentRow
                label="Picked by"
                value={order.picked_by ? order.picked_by_name || `Staff #${order.picked_by}` : "Not picked yet"}
              />
              <PaymentRow
                label="Rider"
                value={
                  assignment?.partner ? (
                    <span className="flex items-center gap-3">
                      <Link to={`/admin/delivery-partners/${assignment.partner.id}`} className="text-primary hover:underline">
                        {assignment.partner.name}
                      </Link>
                      {canChangeRider && (
                        <button type="button" onClick={() => setReassignOpen(true)} className="text-xs font-semibold text-primary hover:underline">
                          Change
                        </button>
                      )}
                    </span>
                  ) : (
                    "Not assigned"
                  )
                }
              />
            </div>
          </div>

          <DeliveryAssignmentTab order={order} />
          {reassignOpen && (
            <ReassignRiderDialog
              assignmentId={assignment.assignment_id}
              warehouseId={order.warehouse_id}
              currentPartnerId={assignment.partner.id}
              orderLabel={order.order_number}
              onClose={() => setReassignOpen(false)}
            />
          )}

          <div className="rounded-xl border border-border bg-white p-5 shadow-card sm:p-6">
            <h2 className="font-display text-base font-semibold text-foreground">Status history</h2>
            <ol className="mt-3">
              {statusHistory.map((entry, index) => (
                <li key={entry.id} className="flex gap-3">
                  <span className="flex flex-col items-center">
                    <span
                      className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                        index === statusHistory.length - 1 ? "bg-accent" : "bg-primary"
                      }`}
                    />
                    {index < statusHistory.length - 1 && <span className="w-px flex-1 bg-border" />}
                  </span>
                  <span className="flex-1 pb-4">
                    <p className="text-sm font-medium text-foreground">
                      {String(entry.new_status || "").replaceAll("_", " ").toLowerCase()}
                    </p>
                    {entry.remarks && <p className="mt-0.5 text-xs text-muted-foreground">{entry.remarks}</p>}
                    <p className="mt-0.5 text-xs text-muted-foreground">{formatDateTime(entry.created_at)}</p>
                  </span>
                </li>
              ))}

              {statusHistory.length === 0 && (
                <p className="text-sm text-muted-foreground">No status changes recorded yet.</p>
              )}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminOrderDetail;
