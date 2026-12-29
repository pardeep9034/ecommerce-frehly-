/**
 * IPaymentGateway
 *
 * The contract every payment gateway implementation must follow.
 * order.service.js will only ever talk to THIS interface, never to
 * MockGateway/RazorpayGateway/StripeGateway directly.
 *
 * Why this matters: swapping providers later means writing one new class
 * that implements these same four methods. order.service.js, the payment
 * routes, and everything else stay untouched — same pattern as
 * messaging/interfaces/IMessageBroker.js for RabbitMQ.
 *
 * In JS there's no real "interface" keyword, so the contract is enforced
 * by throwing if a subclass forgets to implement a method.
 */
export default class IPaymentGateway {
  /**
   * Start a payment on the gateway's side for one order (the "payment
   * intent" / "checkout session" step — see the "Payment Gateways,
   * Explained Simply" doc). Called from createOrder/retryPayment instead
   * of hand-building payment_session locally.
   * @param {{ orderId: string|number, orderNumber: string, amount: number, currency: string, paymentMethod: string }} params
   * @returns {Promise<{ providerSessionId: string, checkoutUrl: string|null, raw: object }>}
   */
  async createPaymentSession(params) {
    throw new Error("IPaymentGateway.createPaymentSession() must be implemented");
  }

  /**
   * Verify that a webhook actually came from the gateway (HMAC signature
   * check against the raw, unparsed request body). Must run BEFORE
   * parseWebhookEvent/trusting the payload — this is what stops anyone
   * from POSTing a fake "payment succeeded" event.
   * @param {string|Buffer} rawBody - the exact bytes the gateway sent, unparsed
   * @param {string} signatureHeader
   * @returns {boolean}
   */
  verifyWebhookSignature(rawBody, signatureHeader) {
    throw new Error("IPaymentGateway.verifyWebhookSignature() must be implemented");
  }

  /**
   * Turn a verified webhook body into the shape order.service.js expects,
   * regardless of what the underlying gateway calls its fields.
   * @param {string|Buffer} rawBody
   * @returns {{ type: 'payment.succeeded'|'payment.failed'|'refund.processed', orderId: string|number, transactionId: string, amount: number, raw: object }}
   */
  parseWebhookEvent(rawBody) {
    throw new Error("IPaymentGateway.parseWebhookEvent() must be implemented");
  }

  /**
   * Refund a previously successful transaction on the gateway's side.
   * @param {{ transactionId: string, amount: number }} params
   * @returns {Promise<{ refundId: string, status: string, raw: object }>}
   */
  async refund(params) {
    throw new Error("IPaymentGateway.refund() must be implemented");
  }

  /**
   * The finished refunds of a payment, whoever made them (this app or the gateway's dashboard).
   * @param {string} transactionId
   * @returns {Promise<Array<{ refundId: string, amount: number }>>}
   */
  async getRefunds(transactionId) {
    throw new Error("IPaymentGateway.getRefunds() must be implemented");
  }

  /**
   * A single-use, fixed-amount UPI QR the rider shows at the door (pay on delivery).
   * @param {{ orderId: string|number, orderNumber: string, amount: number, closeBy: Date }} params
   * @returns {Promise<{ qrId: string, imageUrl: string, raw: object }>}
   */
  async createDoorQr(params) {
    throw new Error("IPaymentGateway.createDoorQr() must be implemented");
  }

  /**
   * Whether a door QR has been paid, and by which payment (the status-poll fallback for a missed webhook).
   * @param {string} qrId
   * @returns {Promise<{ paid: boolean, paymentId: string|null, amount: number }>}
   */
  async getDoorQr(qrId) {
    throw new Error("IPaymentGateway.getDoorQr() must be implemented");
  }

  /**
   * The captured payment of a checkout session for this amount, or null (the poll fallback for a missed webhook).
   * @param {string} providerSessionId
   * @param {number} amount
   * @returns {Promise<{ paymentId: string, method: string, amount: number }|null>}
   */
  async getPaidPayment(providerSessionId, amount) {
    throw new Error("IPaymentGateway.getPaidPayment() must be implemented");
  }

  /** Stop a door QR taking payments (Retry QR, Switch to cash). Closing an already closed one is not an error. */
  async closeDoorQr(qrId) {
    throw new Error("IPaymentGateway.closeDoorQr() must be implemented");
  }
}
