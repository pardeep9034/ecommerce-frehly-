'use strict';

/**
 * free_delivery_above: an order whose items come to this much or more pays no delivery fee. NULL = the zone always
 * charges its fee. Mohali East (ZONE-MOH-001) starts at 499.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('delivery_zones', 'free_delivery_above', {
      type: Sequelize.DECIMAL(10, 2),
      allowNull: true,
    });
    await queryInterface.sequelize.query(
      "UPDATE delivery_zones SET free_delivery_above = 499 WHERE code = 'ZONE-MOH-001'"
    );
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('delivery_zones', 'free_delivery_above');
  }
};
