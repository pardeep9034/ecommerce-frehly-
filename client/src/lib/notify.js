import { toast } from "@/components/ui/sonner";
import { getToken, getTokenRole } from "@/lib/tokenStorage";

export const notify = {
  success: (message, options) => toast.success(message, options),
  error: (message, options) => toast.error(message, options),
  info: (message, options) => toast.info(message, options),
  warning: (message, options) => toast.warning(message, options),
  promise: (promise, messages) => toast.promise(promise, messages),
  // For buttons whose backend doesn't exist yet (see BACKEND_REQUIREMENTS.md).
  notWired: (what) => toast(`${what} isn't wired up yet`),
  apiError: (error, fallback = "Something went wrong") =>
    // inventory-service's Joi middleware answers { error: "..." } instead of { message }.
    toast.error(error?.response?.data?.message || error?.response?.data?.error || fallback),
  // After finalize (admin page and store console): says out loud a refund the gateway refused. True when it warned.
  refundNotSent: (result) => {
    const { status, refund } = result?.data || {};
    if (refund?.status !== "FAILED") return false;
    const canRetry = ["ADMIN", "SUPER_ADMIN"].includes(getTokenRole(getToken()));
    toast.warning(
      `${status === "CANCELLED" ? "Order cancelled" : "Customer asked to confirm"}, but the ₹${Number(refund.amount).toFixed(2)} refund wasn't sent. ${canRetry ? "Retry it under Refunds." : "An admin needs to retry it."}`
    );
    return true;
  },
};
