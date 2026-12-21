import api from "./axiosInstance";

const OrderApi = {
  // 10 a page, newest first; the response's pagination says whether there are more.
  async fetchMyOrders(page = 1) {
    const response=await api.get("/orders", { params: { page } });
    return response.data;
    // return new Promise((resolve) => {
    //   setTimeout(() => {
    //     resolve({
    //       success: true,
    //       data: [
    //         {
    //           id: "ORD-2024-001",
    //           date: "2024-03-20T10:30:00Z",
    //           status: "Delivered",
    //           total: 1250,
    //           items: [
    //             {
    //               id: 1,
    //               name: "Organic Spinach",
    //               quantity: 2,
    //               price: 120,
    //               image: "https://images.unsplash.com/photo-1576045057995-568f588f82fb?q=80&w=200&auto=format&fit=crop"
    //             },
    //             {
    //               id: 2,
    //               name: "Fresh Red Tomatoes",
    //               quantity: 1,
    //               price: 80,
    //               image: "https://images.unsplash.com/photo-1592924357228-91a4daadcfea?q=80&w=200&auto=format&fit=crop"
    //             }
    //           ]
    //         },
    //         {
    //           id: "ORD-2024-002",
    //           date: "2024-03-15T14:45:00Z",
    //           status: "Shipped",
    //           total: 850,
    //           items: [
    //             {
    //               id: 3,
    //               name: "Sweet Corn",
    //               quantity: 5,
    //               price: 40,
    //               image: "https://images.unsplash.com/photo-1551754655-cd27e38d2076?q=80&w=200&auto=format&fit=crop"
    //             }
    //           ]
    //         },
    //         {
    //           id: "ORD-2024-003",
    //           date: "2024-03-10T09:15:00Z",
    //           status: "Cancelled",
    //           total: 450,
    //           items: [
    //             {
    //               id: 4,
    //               name: "Broccoli",
    //               quantity: 1,
    //               price: 150,
    //               image: "https://images.unsplash.com/photo-1459411621453-7b03977f4bfc?q=80&w=200&auto=format&fit=crop"
    //             }
    //           ]
    //         }
    //       ]
    //     });
    //   }, 1000);
    // });
  },

  async fetchOrderById(id) {
    const response=await api.get(`/orders/${id}`)
    return response.data;
  },
  // `userId` limits to one customer; then `warehouseId` is optional (their orders may span warehouses).
  async fetchAllOrders(page = 1, limit = 10, status, search, warehouseId, userId) {
    const response = await api.get("/orders/admin/all", { params: { page, limit, status, search, warehouse_id: warehouseId, user_id: userId } });
    return response.data;
  },
  // by = "warehouse" (all stores only) adds `warehouses`: the same figures per store.
  async fetchOrderStats(warehouseId, days = 7, by) {
    const response = await api.get("/orders/admin/stats", { params: { warehouse_id: warehouseId, days, by } });
    return response.data;
  },
  async placeOrder(data){
const response=await api.post("/orders",data)
return response.data
  },
  async updateOrderItemStatus(orderId, itemId, payload) {
    const response = await api.patch(`/orders/${orderId}/items/${itemId}/status`, payload);
    return response.data;
  },
  async finalizeOrderItems(orderId) {
    const response = await api.post(`/orders/${orderId}/items/finalize`);
    return response.data;
  },
  async confirmPartialOrder(orderId, decision) {
    const response = await api.post(`/orders/${orderId}/confirm-partial`, { decision });
    return response.data;
  },
  async retryPayment(orderId, payload = {}) {
    const response = await api.post(`/orders/${orderId}/payment/retry`, payload);
    return response.data;
  },
  // The customer cancels before the store packs it; a paid order is refunded in full.
  async cancelOrder(orderId, reason) {
    const response = await api.patch(`/orders/${orderId}/cancel`, { reason });
    return response.data;
  },
  // Admin: send again a refund the gateway refused.
  async retryRefund(orderId, refundId) {
    const response = await api.post(`/orders/${orderId}/refunds/${refundId}/retry`);
    return response.data;
  },
  // After checkout closes: the server asks Razorpay whether the order was paid and places it if so.
  async verifyPayment(orderId) {
    const response = await api.post(`/orders/${orderId}/payment/verify`);
    return response.data;
  },
  // The customer's own return request: { order_item_id, quantity, reason, note?, photo? (plain base64) }.
  async requestReturn(orderId, body) {
    const response = await api.post(`/orders/${orderId}/returns`, body);
    return response.data;
  },
  // Admin goodwill refund on a delivered order: { amount, reason: DAMAGED | WRONG_OR_MISSING | OTHER, note? }.
  async goodwillRefund(orderId, body) {
    const response = await api.post(`/orders/${orderId}/goodwill-refunds`, body);
    return response.data;
  }
};

export default OrderApi;
