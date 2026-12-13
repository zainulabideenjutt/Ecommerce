import { eq, sql, type SQL } from "drizzle-orm";
import type { Conn } from "../db/client";
import { orders } from "../db/schema";

// What counts as a sale (FR-A1.1, FR-A7.1): the money an order really keeps. One rule for the
// dashboard, reports and customer totals:
//  - cancelled orders and parcels refused at the door keep nothing;
//  - after a return, only the refunded part is taken off, not the whole order. Until the refund is
//    saved, the value of the returned pieces is taken off;
//  - an exchange keeps its full amount: the Rs. 0 replacement order isn't a second sale (D5).
//
// The SQL names its tables in full ("orders", "order_items"), so it works in any query that reads
// them under their own names, including correlated subqueries.

const RECEIVED = sql.raw(`('received', 'completed')`);

/** Value of the pieces a customer sent back for a refund: their price, minus their share of the coupon. */
const returnedPiecesValue = sql<number | null>`(
  select case
    when sum(rri.qty) >= (select sum(oi2.qty) from order_items oi2 where oi2.order_id = orders.id) then orders.grand_total
    else min(orders.grand_total, cast(round(
      sum(oi.line_total * 1.0 * rri.qty / oi.qty) * (1 - coalesce(orders.discount_total * 1.0 / nullif(orders.subtotal, 0), 0))
      + case when orders.prices_include_tax then 0 else sum(oi.line_tax * 1.0 * rri.qty / oi.qty) end
    ) as integer))
  end
  from return_request_items rri
  join return_requests rr on rr.id = rri.return_request_id
  join order_items oi on oi.id = rri.order_item_id
  where rr.order_id = orders.id and rr.type = 'return' and rr.status in ${RECEIVED}
)`;

/** The part of grand_total the store doesn't keep. */
const notKept = sql`(case
  when orders.status = 'cancelled' then orders.grand_total
  when orders.status not in ('returned', 'refunded') then 0
  when orders.delivered_at is null then orders.grand_total
  else coalesce((select sum(rf.amount) from refunds rf where rf.order_id = orders.id), ${returnedPiecesValue}, 0)
end)`;

/** Paisa this order really keeps. Select from "orders". */
export const netSales = sql<number>`(orders.grand_total - ${notKept})`.mapWith(Number);

/** Subtotal left after returns, so subtotal − discounts + delivery still equals net sales. */
export const keptSubtotal = sql<number>`(orders.subtotal - ${notKept})`.mapWith(Number);

/** True for orders that count as a sale. */
export const isSale: SQL = sql`(orders.replacement_for_order_id is null and orders.status <> 'cancelled' and (orders.status not in ('returned', 'refunded') or ${netSales} > 0))`;

const sentBack = (types: SQL) => sql`coalesce((
  select sum(rri.qty) from return_request_items rri
  join return_requests rr on rr.id = rri.return_request_id
  where rri.order_item_id = order_items.id and rr.type in ${types} and rr.status in ${RECEIVED}
), 0)`;

/** Pieces of a line that stayed sold (an exchanged piece is still a sale). Select from "order_items". */
export const soldQty = sql<number>`(order_items.qty - ${sentBack(sql.raw(`('return')`))})`.mapWith(Number);

/** Pieces of a line the customer still has: neither returned nor exchanged. Select from "order_items". */
export const keptQty = sql<number>`(order_items.qty - ${sentBack(sql.raw(`('return', 'exchange')`))})`.mapWith(Number);

/** The refund that matches what came back: the returned pieces, or the whole amount. Capped at what is left to refund. */
export function suggestedRefund(conn: Conn, orderId: number, refundable: number): number {
  const row = conn.select({ value: returnedPiecesValue }).from(orders).where(eq(orders.id, orderId)).get();
  return Math.min(refundable, row?.value === null || row?.value === undefined ? refundable : Number(row.value));
}
