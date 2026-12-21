import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useGoodwillRefund } from "@/hooks/use-order";
import { notify } from "@/lib/notify";

const GHOST = "h-9 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50";
const SOLID = "h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-border disabled:text-muted-foreground";
const FIELD = "mt-1 w-full rounded-lg border border-border bg-white px-3 text-sm outline-none focus:border-primary";

// order-service GOODWILL_REASONS has the same codes and labels.
const GOODWILL_REASONS = [
  { value: "DAMAGED", label: "Damaged / spoiled item" },
  { value: "WRONG_OR_MISSING", label: "Wrong or missing item" },
  { value: "OTHER", label: "Other" },
];

// Part of a delivered, online-paid order paid back to the customer's original payment. `max`: what is still
// unrefunded (the server checks it again). Mounted only while open.
const GoodwillRefundDialog = ({ orderId, orderLabel, max, onClose }) => {
  const refund = useGoodwillRefund(orderId);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("DAMAGED");
  const [note, setNote] = useState("");
  const value = Number(amount);
  const ready = value > 0 && value <= max && (reason !== "OTHER" || note.trim().length >= 3);

  const save = (event) => {
    event.preventDefault();
    if (!ready) return;
    refund.mutate(
      { amount: Math.round(value * 100) / 100, reason, note: note.trim() || undefined },
      {
        onSuccess: () => {
          notify.success(`₹${value.toFixed(2)} refunded on ${orderLabel}`);
          onClose();
        },
        onError: (error) => notify.apiError(error, "Could not send the refund"),
      }
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Issue refund on {orderLabel}</DialogTitle>
            <DialogDescription>Goes back to the customer's original payment. It can't be undone.</DialogDescription>
          </DialogHeader>
          <label className="block text-sm font-medium text-foreground">
            Amount (₹)
            <input
              type="number"
              inputMode="decimal"
              min="0.01"
              max={max}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={`Up to ₹${max.toFixed(2)}`}
              className={`${FIELD} h-10`}
            />
            <span className="mt-1 block text-xs text-muted-foreground">Up to ₹{max.toFixed(2)}</span>
          </label>
          <label className="block text-sm font-medium text-foreground">
            Reason
            <select value={reason} onChange={(e) => setReason(e.target.value)} className={`${FIELD} h-10`}>
              {GOODWILL_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium text-foreground">
            Note {reason === "OTHER" ? "(required)" : "(optional, staff only)"}
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="What happened"
              className={`${FIELD} py-2`}
            />
          </label>
          <DialogFooter className="gap-2">
            <button type="button" onClick={onClose} className={GHOST}>Cancel</button>
            <button type="submit" disabled={!ready || refund.isPending} className={SOLID}>
              {refund.isPending ? "Refunding…" : value > 0 ? `Refund ₹${value.toFixed(2)}` : "Refund"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default GoodwillRefundDialog;
