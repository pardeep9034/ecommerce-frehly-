import { DataTypes } from "sequelize";

// Money paid back on an order outside a return: goodwill after delivery, a cancel, items the store didn't have
// (refundOrder). Rows are never deleted or edited, except a FAILED one turning SENT when an admin retries it;
// no updated_at on purpose.
export default (sequelize) => {
  const OrderRefund = sequelize.define(
    "OrderRefunds",
    {
      id: {
        type: DataTypes.BIGINT,
        primaryKey: true,
        autoIncrement: true
      },
      order_id: {
        type: DataTypes.BIGINT,
        allowNull: false
      },
      amount: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false
      },
      reason: {
        type: DataTypes.STRING(30),
        allowNull: false
      },
      note: {
        type: DataTypes.TEXT
      },
      refunded_by: {
        type: DataTypes.BIGINT // auth-service user, so no FK
      },
      gateway_refund_id: {
        type: DataTypes.STRING(100)
      },
      // SENT | FAILED (the gateway refused; retryRefund)
      status: {
        type: DataTypes.STRING(10),
        allowNull: false,
        defaultValue: "SENT"
      }
    },
    {
      tableName: "order_refunds",
      timestamps: true,
      createdAt: "created_at",
      updatedAt: false
    }
  );

  OrderRefund.associate = (models) => {
    OrderRefund.belongsTo(models.Order, { foreignKey: "order_id", as: "order" });
  };

  return OrderRefund;
};
