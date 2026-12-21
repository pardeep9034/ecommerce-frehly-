'use strict';

// Goodwill refunds: a part of a delivered, gateway-paid order paid back by an admin (damaged, wrong or missing item,
// other). One row per refund, never updated (history), so no updated_at. The amount is also in orders.refunded_amount.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("order_refunds", {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true },
      order_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: "orders", key: "id" }, onDelete: "CASCADE" },
      amount: { type: Sequelize.DECIMAL(12, 2), allowNull: false },
      reason: { type: Sequelize.STRING(30), allowNull: false },
      note: { type: Sequelize.TEXT },
      refunded_by: { type: Sequelize.BIGINT }, // auth-service user, so no FK
      gateway_refund_id: { type: Sequelize.STRING(100) },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("now") },
    });
    await queryInterface.addIndex("order_refunds", ["order_id"]);
  },

  async down(queryInterface) {
    await queryInterface.dropTable("order_refunds");
  }
};
