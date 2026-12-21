import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useReassignRider } from "@/hooks/use-delivery";
import { useAvailableRiders } from "@/hooks/use-store";
import { notify } from "@/lib/notify";

const GHOST = "h-9 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50";
const SOLID = "h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-border disabled:text-muted-foreground";

// Super admin moves an order that is still waiting at the store to another free rider. Mounted only while open.
const ReassignRiderDialog = ({ assignmentId, warehouseId, currentPartnerId, orderLabel, onClose }) => {
  const { riders, isLoading } = useAvailableRiders(warehouseId);
  const others = riders.filter((r) => r.id !== currentPartnerId);
  const reassign = useReassignRider();
  const [riderId, setRiderId] = useState("");
  const [reason, setReason] = useState("");
  const ready = riderId && reason.trim().length >= 3;

  const save = (event) => {
    event.preventDefault();
    if (!ready) return;
    reassign.mutate(
      { assignmentId, new_delivery_partner_id: riderId, reason: reason.trim() },
      {
        onSuccess: () => {
          notify.success(`${orderLabel} moved to ${others.find((r) => r.id === riderId)?.name}`);
          onClose();
        },
        onError: (error) => notify.apiError(error, "Could not change the rider"),
      }
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Change rider for {orderLabel}</DialogTitle>
            <DialogDescription>Only before pickup. The old rider loses the job and the new rider gets their own pickup code.</DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-foreground">New rider</legend>
            {isLoading && <p className="text-sm text-muted-foreground">Loading riders…</p>}
            {!isLoading && others.length === 0 && <p className="text-sm text-muted-foreground">No other rider is free at this store right now.</p>}
            {others.map((r) => (
              <label key={r.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5">
                <input type="radio" name="rider" value={r.id} checked={riderId === r.id} onChange={() => setRiderId(r.id)} className="accent-primary" />
                <span className="flex-1">
                  <span className="block font-semibold text-foreground">{r.name}</span>
                  <span className="block text-xs text-muted-foreground">{r.meta}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="block text-sm font-medium text-foreground">
            Reason
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={255}
              placeholder="Rider's bike broke down"
              className="mt-1 h-10 w-full rounded-lg border border-border bg-white px-3 text-sm outline-none focus:border-primary"
            />
          </label>
          <DialogFooter className="gap-2">
            <button type="button" onClick={onClose} className={GHOST}>Cancel</button>
            <button type="submit" disabled={!ready || reassign.isPending} className={SOLID}>{reassign.isPending ? "Moving…" : "Change rider"}</button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default ReassignRiderDialog;
