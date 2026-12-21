import { Link, useLocation, useParams } from "react-router-dom";
import { ArrowLeft, Printer } from "lucide-react";
import { useOrderDetail } from "@/hooks/use-order";

// The order summary of a delivered order (not a tax invoice), for the customer (/orders/:id/receipt; the API only
// returns their own orders) and the admin (/admin/orders/:id/receipt). Print / Save as PDF is the browser's own.
// Rendered without the site chrome, so printing needs nothing hidden but the toolbar.
const rupees = (value) => `₹${Number(value || 0).toFixed(2)}`;
const date = (value) => (value ? new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");

const OrderReceipt = () => {
  const { orderId } = useParams();
  const { pathname } = useLocation();
  const { order, isLoading, isError } = useOrderDetail(orderId);
  const back = pathname.startsWith("/admin") ? `/admin/orders/${orderId}` : `/orders/${orderId}`;

  const toolbar = (
    <div className="mx-auto mb-4 flex max-w-3xl items-center justify-between px-4 print:hidden">
      <Link to={back} className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" />
        Back to order
      </Link>
      {order?.status === "DELIVERED" && (
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary/90"
        >
          <Printer className="h-4 w-4" />
          Print / Save as PDF
        </button>
      )}
    </div>
  );

  if (isLoading) {
    return <div className="flex h-screen items-center justify-center bg-muted text-sm text-muted-foreground">Loading…</div>;
  }
  if (isError || !order || order.status !== "DELIVERED") {
    return (
      <div className="min-h-screen bg-muted py-8">
        {toolbar}
        <p className="mx-auto max-w-3xl px-4 text-sm text-foreground">
          {isError || !order ? "We couldn't load this order." : "The order summary is available once the order is delivered."}
        </p>
      </div>
    );
  }

  const items = order.items || [];
  const itemName = (id) => items.find((item) => String(item.id) === String(id))?.product_name ?? "Item";
  const unitPrice = (item) => Number(item.line_total) / Number(item.quantity);
  // Everything taken off the total, the way it went back (or was never charged).
  const refunds = [
    ...items
      .filter((item) => item.status === "NOT_AVAILABLE" && Number(item.refund_amount) > 0)
      .map((item) => ({ key: `i${item.id}`, label: `Not available: ${item.product_name}`, amount: Number(item.refund_amount) })),
    ...(order.returns || []).flatMap((row) => {
      const label = `${itemName(row.order_item_id)} × ${Number(row.quantity)}`;
      if (["SENT", "DUE"].includes(row.refund_status) && Number(row.refund_amount) > 0) {
        return [{ key: `r${row.id}`, label: `Returned: ${label}`, amount: Number(row.refund_amount) }];
      }
      // Turned away at the door on a pay-on-delivery order: left out of what was collected.
      if (row.source === "DOORSTEP" && row.refund_status === "NOT_NEEDED") {
        const item = items.find((i) => String(i.id) === String(row.order_item_id));
        return item ? [{ key: `r${row.id}`, label: `Turned away at the door, not charged: ${label}`, amount: unitPrice(item) * Number(row.quantity) }] : [];
      }
      return [];
    }),
    ...(order.refunds || []).map((row, index) => ({ key: `g${index}`, label: `Refund: ${row.reason_label} (${date(row.created_at)})`, amount: Number(row.amount) })),
  ];
  const netPaid = Number(order.total_amount) - refunds.reduce((sum, row) => sum + row.amount, 0);
  const deliveredAt = (order.statusHistory || []).find((step) => step.new_status === "DELIVERED")?.created_at;
  const address = order.address || {};

  return (
    <div className="min-h-screen bg-muted py-8 print:min-h-0 print:bg-white print:py-0">
      {toolbar}
      <article className="mx-auto max-w-3xl bg-white p-6 text-sm text-gray-900 shadow-card sm:p-10 print:max-w-none print:p-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-200 pb-5">
          <div>
            <p className="text-xl font-bold">{order.seller?.business_name || "Freshly"}</p>
            {order.seller?.gstin && <p className="mt-1 text-gray-600">GSTIN: {order.seller.gstin}</p>}
          </div>
          <div className="text-right">
            <h1 className="text-lg font-bold">Order summary</h1>
            <p className="mt-1 text-gray-600">{order.order_number}</p>
            <p className="text-gray-600">Ordered {date(order.placed_at || order.created_at)}</p>
            <p className="text-gray-600">Delivered {date(deliveredAt)}</p>
          </div>
        </header>

        <section className="border-b border-gray-200 py-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Delivered to</h2>
          <p className="mt-1 font-semibold">{address.full_name}</p>
          <p className="text-gray-700">
            {[address.address_line_1, address.address_line_2, address.landmark, address.city, address.state, address.postal_code].filter(Boolean).join(", ")}
          </p>
          {address.phone && <p className="text-gray-700">{address.phone}</p>}
        </section>

        <table className="mt-5 w-full">
          <thead>
            <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
              <th className="py-2 font-semibold">Item</th>
              <th className="py-2 font-semibold">Pack</th>
              <th className="py-2 text-right font-semibold">Qty</th>
              <th className="py-2 text-right font-semibold">Unit price</th>
              <th className="py-2 text-right font-semibold">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {items.map((item) => (
              <tr key={item.id}>
                <td className="py-2 pr-2">{item.product_name}</td>
                <td className="py-2 pr-2 text-gray-600">{item.variant_name || item.unit || "—"}</td>
                <td className="py-2 text-right">{Number(item.quantity)}</td>
                <td className="py-2 text-right">{rupees(unitPrice(item))}</td>
                <td className="py-2 text-right">{rupees(item.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="ml-auto mt-5 w-full max-w-xs space-y-1.5">
          <div className="flex justify-between"><dt className="text-gray-600">Subtotal</dt><dd>{rupees(order.subtotal)}</dd></div>
          {Number(order.discount_amount) > 0 && (
            <div className="flex justify-between"><dt className="text-gray-600">Discount</dt><dd>−{rupees(order.discount_amount)}</dd></div>
          )}
          <div className="flex justify-between"><dt className="text-gray-600">Delivery fee</dt><dd>{rupees(order.delivery_fee)}</dd></div>
          <div className="flex justify-between border-t border-gray-200 pt-1.5 font-semibold"><dt>Order total</dt><dd>{rupees(order.total_amount)}</dd></div>
          {refunds.map((row) => (
            <div key={row.key} className="flex justify-between gap-4"><dt className="text-gray-600">{row.label}</dt><dd className="shrink-0">−{rupees(row.amount)}</dd></div>
          ))}
          <div className="flex justify-between border-t border-gray-900 pt-1.5 text-base font-bold"><dt>Amount paid</dt><dd>{rupees(netPaid)}</dd></div>
        </dl>

        <p className="mt-10 text-center text-xs text-gray-500">This is an order summary, not a tax invoice.</p>
      </article>
    </div>
  );
};

export default OrderReceipt;
