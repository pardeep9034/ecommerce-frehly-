'use strict';

// order_refunds now holds every refund before delivery too (cancel, unavailable items), not only goodwill ones.
// status: SENT (the gateway took it) or FAILED (it refused; an admin retries, which turns the row SENT).
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("order_refunds", "status", {
      type: Sequelize.STRING(10),
      allowNull: false,
      defaultValue: "SENT"
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("order_refunds", "status");
  }
};
