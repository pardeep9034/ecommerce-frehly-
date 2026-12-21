// Opens Razorpay's Checkout modal in place (no redirect). `onDone` fires
// once the modal closes for ANY reason — paid, dismissed, or timed out —
// because none of those mean the order is confirmed: the caller then asks
// the backend (POST /orders/:id/payment/verify), which checks with Razorpay
// itself. A failed attempt keeps the modal open so the customer can try again.

// checkout.js is loaded here instead of in index.html: there it blocked every
// page for seconds and pulled ~65 Razorpay requests. Only the cart and order
// pages import this module, and the load starts as soon as they do.
let scriptPromise;
const loadRazorpay = () =>
  (scriptPromise ??= new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = resolve;
    script.onerror = () => {
      scriptPromise = null; // allow a retry on the next checkout
      resolve();
    };
    document.head.appendChild(script);
  }));
loadRazorpay();

export function openRazorpayCheckout(options) {
  loadRazorpay().then(() => openCheckout(options));
}

function openCheckout({ paymentSession, profile, onDone }) {
  if (!window.Razorpay) {
    onDone();
    return;
  }

  // Close the modal before the order's payment window ends, so nobody pays for stock already given back.
  const secondsLeft = paymentSession.expires_at
    ? Math.floor((Date.parse(paymentSession.expires_at) - Date.now()) / 1000) - 30
    : null;
  if (secondsLeft !== null && secondsLeft < 60) {
    onDone();
    return;
  }

  const razorpay = new window.Razorpay({
    key: import.meta.env.VITE_RAZORPAY_KEY_ID,
    amount: Math.round(paymentSession.amount * 100),
    currency: "INR",
    name: "Freshly",
    order_id: paymentSession.provider_session_id,
    prefill: {
      name: [profile?.first_name, profile?.last_name].filter(Boolean).join(" "),
      email: profile?.email,
      contact: profile?.phone
    },
    ...(secondsLeft !== null ? { timeout: secondsLeft } : {}),
    handler: onDone,
    modal: { ondismiss: onDone }
  });

  razorpay.open();
}
