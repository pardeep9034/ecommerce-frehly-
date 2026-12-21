// What the customer reads for each order.status. Staff screens keep the raw codes (or orderStage.js labels).
// tone picks the badge colour: moving, waiting (needs the customer), done, stopped.
// stage: where the order is on the tracking bar (an index into ORDER_STAGES); statuses off the bar have none.
const STATUS = {
  PENDING_PAYMENT: { label: "Waiting for payment", tone: "waiting" },
  PLACED: { label: "Order placed", tone: "moving", stage: 0 },
  CONFIRMED: { label: "Order confirmed", tone: "moving", stage: 1 },
  READY_FOR_ASSIGNMENT: { label: "Packing your order", tone: "moving", stage: 1 },
  AWAITING_CUSTOMER_CONFIRMATION: { label: "Needs your confirmation", tone: "waiting", stage: 1 },
  ASSIGNED: { label: "Delivery partner assigned", tone: "moving", stage: 1 },
  PICKED_UP: { label: "Picked up from store", tone: "moving", stage: 2 },
  OUT_FOR_DELIVERY: { label: "On the way", tone: "moving", stage: 2 },
  // A rider-to-rider swap is an internal step; for the customer the order is still coming.
  HANDOVER_IN_PROGRESS: { label: "On the way", tone: "moving", stage: 2 },
  DELIVERED: { label: "Delivered", tone: "done", stage: 3 },
  DELIVERY_FAILED: { label: "Couldn't deliver", tone: "stopped" },
  RETURNED_TO_STORE: { label: "Returned to store", tone: "stopped" },
  CANCELLED: { label: "Cancelled", tone: "stopped" },
  PAYMENT_FAILED: { label: "Payment failed", tone: "stopped" },
  PAYMENT_EXPIRED: { label: "Payment timed out", tone: "stopped" },
};

export const ORDER_STAGES = ["Placed", "Packing", "On the way", "Delivered"];

// "22 Nov, 10:42 am": a delivery takes minutes, so the time matters more than the day.
export const orderTime = (date) =>
  new Date(date).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// Unknown codes (a status added later) read as "In progress" instead of leaking the raw code.
export const customerStatus = (status) => STATUS[status] ?? { label: "In progress", tone: "moving" };
