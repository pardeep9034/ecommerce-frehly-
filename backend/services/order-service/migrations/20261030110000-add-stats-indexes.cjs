'use strict';

// Admin stats: avg delivery starts from the DELIVERED rows inside the window, avg pack from orders packed today.
// Without these both scanned the whole table.
module.exports = {
  async up(queryInterface) {
    await queryInterface.addIndex("order_status_history", ["new_status", "created_at"], { name: "order_status_history_status_created_at_idx" });
    await queryInterface.addIndex("orders", ["packed_at"], { name: "orders_packed_at_idx" });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex("order_status_history", "order_status_history_status_created_at_idx");
    await queryInterface.removeIndex("orders", "orders_packed_at_idx");
  }
};
