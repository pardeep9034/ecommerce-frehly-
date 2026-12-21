import { Op } from "sequelize";
import BaseRepository from "./baseRepository.js";

// Orders that count for a customer: never-paid ones (pending, failed, expired payment) don't. Optionally one store's only.
const placedOrders = (warehouseId) =>
  `status NOT IN ('PENDING_PAYMENT', 'PAYMENT_FAILED', 'PAYMENT_EXPIRED')${warehouseId ? " AND warehouse_id = :warehouseId" : ""}`;

class OrderRepository extends BaseRepository {
  constructor() {
    super("Order");
  }

  async createOrder(orderData, options = {}) {
    return await this.create(orderData, options);
  }

  async getOrderById(id, options = {}) {
    return await this.findById(id, options);
  }

  async findByUserIdempotencyKey(userId, idempotencyKey, options = {}) {
    return await this.findOne({ user_id: userId, idempotency_key: idempotencyKey }, options);
  }

  async getOrderDetails(id, options = {}) {
    return await this.findById(id, {
      include: [
        { association: "items" },
        { association: "address" },
        { association: "payments" },
        { association: "statusHistory" },
        { association: "returns" },
        { association: "refunds" }
      ],
      ...options
    });
  }

  async getOrderWithItems(id, options = {}) {
    return await this.findById(id, {
      include: [{ association: "items" }],
      ...options
    });
  }

  async getOrderHistory(where = {}, limit = 10, offset = 0) {
    return await this.findAndCountAll(where, {
      attributes: { exclude: ["picked_by"] }, // customers read this list too; who picked is on the order detail, for staff
      include: [
        { association: "payments", limit: 1, order: [["created_at", "DESC"]] },
        {association:"items"},
        { association: "address", attributes: ["full_name"] } // recipient name for list rows; 1-to-1, no extra rows
      ],
      distinct: true, // count orders, not order x item rows
      order: [["created_at", "DESC"]],
      limit,
      offset
    });
  }

  // Aggregates for the admin dashboards. All four run in the database and return a handful of rows,
  // so the cost stays small however many orders exist. `warehouseId` null = every warehouse.
  // `byWarehouse`: GROUPING SETS add one group per warehouse next to the all-store one, in the same pass.
  // Every row carries `total` (true = the all-store / requested-store group) and `warehouse_id`.
  async getStats({ warehouseId, days, tz, byWarehouse = false }) {
    const Model = await this.getModel();
    const run = (sql) =>
      Model.sequelize.query(sql, {
        replacements: { warehouseId, days, tz },
        type: Model.sequelize.QueryTypes.SELECT
      });
    const whereWarehouse = warehouseId ? "AND warehouse_id = :warehouseId" : "";
    const since = "((now() AT TIME ZONE :tz)::date - (:days - 1))::timestamp AT TIME ZONE :tz";
    // warehouse_id is nullable, so GROUPING() (not a NULL id) marks the all-store rows.
    const group = byWarehouse ? "warehouse_id, GROUPING(warehouse_id) = 1 AS total" : "NULL::bigint AS warehouse_id, true AS total";
    const groupBy = (cols) =>
      byWarehouse ? `GROUP BY GROUPING SETS ((warehouse_id${cols ? `, ${cols}` : ""}), (${cols}))` : cols ? `GROUP BY ${cols}` : "";

    const [byStatus, perDay, delivery, pack] = await Promise.all([
      run(`SELECT ${group}, status, COUNT(*)::int AS count FROM orders WHERE true ${whereWarehouse} ${groupBy("status")}`),
      // One row per group and calendar day (empty days included) so the chart has no gaps.
      run(`
        WITH days AS (
          SELECT generate_series((now() AT TIME ZONE :tz)::date - (:days - 1), (now() AT TIME ZONE :tz)::date, interval '1 day')::date AS day
        ), agg AS (
          SELECT ${group}, day,
                 COUNT(*)::int AS orders,
                 COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled,
                 COALESCE(SUM(total_amount - refunded_amount)
                   FILTER (WHERE payment_status = 'SUCCESS' AND status <> 'CANCELLED'), 0)::float AS revenue
          FROM (SELECT *, (placed_at AT TIME ZONE :tz)::date AS day FROM orders WHERE placed_at >= ${since} ${whereWarehouse}) o
          ${groupBy("day")}
        ), groups AS (
          SELECT NULL::bigint AS warehouse_id, true AS total
          ${byWarehouse ? "UNION ALL SELECT DISTINCT warehouse_id, false FROM orders" : ""}
        )
        SELECT g.warehouse_id, g.total,
               to_char(d.day, 'YYYY-MM-DD') AS date,
               COALESCE(a.orders, 0) AS orders,
               COALESCE(a.cancelled, 0) AS cancelled,
               COALESCE(a.revenue, 0) AS revenue
        FROM groups g CROSS JOIN days d
        LEFT JOIN agg a ON a.day = d.day AND a.total = g.total AND a.warehouse_id IS NOT DISTINCT FROM g.warehouse_id
        ORDER BY d.day`),
      // Pickup -> delivered, for orders delivered inside the window. Starts from those DELIVERED rows (index on
      // new_status, created_at) rather than looking up the history of every order.
      run(`
        WITH done AS (
          SELECT order_id, MIN(created_at) AS at FROM order_status_history
          WHERE new_status = 'DELIVERED' AND created_at >= ${since} GROUP BY order_id
        ), pick AS (
          SELECT h.order_id, MIN(h.created_at) AS at FROM order_status_history h JOIN done USING (order_id)
          WHERE h.new_status = 'PICKED_UP' GROUP BY h.order_id
        )
        SELECT ${group}, ROUND(AVG(EXTRACT(EPOCH FROM (done.at - pick.at)) / 60))::int AS minutes
        FROM done JOIN pick USING (order_id) JOIN orders o ON o.id = done.order_id
        WHERE true ${whereWarehouse} ${groupBy("")}`),
      // Placed -> packed, for orders packed today (the store's pick + pack time).
      run(`
        SELECT ${group}, ROUND(AVG(EXTRACT(EPOCH FROM (packed_at - placed_at)) / 60))::int AS minutes
        FROM orders
        WHERE packed_at >= (now() AT TIME ZONE :tz)::date::timestamp AT TIME ZONE :tz AND placed_at IS NOT NULL ${whereWarehouse}
        ${groupBy("")}`)
    ]);

    return { byStatus, perDay, delivery, pack };
  }

  // Per-customer numbers for the admin Customers page. Orders that never got paid/placed
  // (pending, failed, expired payment) don't count. Spent = paid, not cancelled, net of refunds
  // (same rule as the dashboard revenue).
  // `warehouseId` (a store manager's store) limits every figure to that store's orders; null = all stores.
  async getCustomerStats({ userIds, tz, warehouseId = null }) {
    const Model = await this.getModel();
    const run = (sql) =>
      Model.sequelize.query(sql, {
        replacements: { userIds, tz, warehouseId },
        type: Model.sequelize.QueryTypes.SELECT
      });
    const placed = placedOrders(warehouseId);
    const monthStart = "(date_trunc('month', now() AT TIME ZONE :tz)) AT TIME ZONE :tz";

    const [perUser, recent, summary] = await Promise.all([
      userIds.length
        ? run(`
            SELECT user_id, COUNT(*)::int AS orders,
                   COALESCE(SUM(total_amount - refunded_amount) FILTER (WHERE payment_status = 'SUCCESS' AND status <> 'CANCELLED'), 0)::float AS spent,
                   MAX(placed_at) AS last_order_at
            FROM orders WHERE user_id IN (:userIds) AND ${placed}
            GROUP BY user_id`)
        : [],
      userIds.length
        ? run(`
            SELECT id, user_id, total_amount::float AS total, placed_at AS date FROM (
              SELECT id, user_id, total_amount, placed_at,
                     ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY placed_at DESC, id DESC) AS rn
              FROM orders WHERE user_id IN (:userIds) AND ${placed}
            ) t WHERE rn <= 3 ORDER BY user_id, rn`)
        : [],
      run(`
        SELECT COUNT(*) FILTER (WHERE month_orders > 0)::int AS ordered_this_month,
               COUNT(*) FILTER (WHERE total_orders > 1)::int AS repeat_customers,
               COUNT(*)::int AS customers_with_orders
        FROM (
          SELECT user_id, COUNT(*) AS total_orders, COUNT(*) FILTER (WHERE placed_at >= ${monthStart}) AS month_orders
          FROM orders WHERE ${placed} GROUP BY user_id
        ) t`)
    ]);

    return { perUser, recent, summary: summary[0] };
  }

  // Customers with 2+ counted orders: the Customers page "Repeat" filter (same rule as repeat_customers above).
  // One page by user_id: the ids after `after`, at most `limit` (walks orders_user_id_idx).
  async getRepeatCustomerIds({ warehouseId = null, after = 0, limit }) {
    const Model = await this.getModel();
    const rows = await Model.sequelize.query(
      `SELECT user_id FROM orders WHERE ${placedOrders(warehouseId)} AND user_id > :after
       GROUP BY user_id HAVING COUNT(*) > 1 ORDER BY user_id LIMIT :limit`,
      { replacements: { warehouseId, after, limit }, type: Model.sequelize.QueryTypes.SELECT }
    );
    return rows.map((row) => Number(row.user_id));
  }

  // Timed from the waiting payment, not the order: a retried order starts a new payment and a new window.
  async getExpiredPendingPayments(expiryTime) {
    return await this.findAll({
      status: "PENDING_PAYMENT",
      payment_status: "PENDING"
    }, {
      include: [{ association: "payments", where: { status: "PENDING", created_at: { [Op.lt]: expiryTime } }, required: true }]
    });
  }

  async updateOrder(id, orderData, options = {}) {
    return await this.updateById(id, orderData, options);
  }
}

export default new OrderRepository();
