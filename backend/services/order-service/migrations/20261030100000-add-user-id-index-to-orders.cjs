'use strict';

// The only user_id index was partial (rows with an idempotency key), so per-customer lookups (order history,
// customer stats, the Customers "Repeat" filter) scanned the table.
module.exports = {
  async up(queryInterface) {
    await queryInterface.addIndex("orders", ["user_id"], { name: "orders_user_id_idx" });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex("orders", "orders_user_id_idx");
  }
};
