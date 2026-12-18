import { z } from 'zod';
import { defaultFinancialRange } from '../shared/date-range';
import type { Analytics, BusinessFinancials, Redemption, User } from '../shared/types';
import { couponStatus } from './coupons';
import { db } from './db';
import { ApiError } from './http';

export async function analytics(
  user: User,
  business: string | null,
  test: boolean,
): Promise<Analytics> {
  const scope = user.business_id ?? business;
  const result = await db().query<Analytics>(
    `WITH selected AS MATERIALIZED (
    SELECT c.business_id, r.redeemed_at, (${couponStatus}) AS status
    FROM coupons c LEFT JOIN redemptions r ON r.coupon_id=c.id
    WHERE ($1::uuid IS NULL OR c.business_id=$1) AND c.is_test=$2
  ), days AS (
    SELECT ((statement_timestamp() AT TIME ZONE 'UTC')::date - n) AS day FROM generate_series(0,6) n
  ), daily AS (
    SELECT d.day,count(s.redeemed_at)::int AS count FROM days d LEFT JOIN selected s ON
      s.redeemed_at >= (d.day::timestamp AT TIME ZONE 'UTC') AND s.redeemed_at < ((d.day+1)::timestamp AT TIME ZONE 'UTC') GROUP BY d.day
  ), performance AS (
    SELECT b.id,b.name,count(s.business_id)::int AS total,count(s.redeemed_at)::int AS redeemed
    FROM businesses b LEFT JOIN selected s ON s.business_id=b.id WHERE ($1::uuid IS NULL OR b.id=$1)
    GROUP BY b.id ORDER BY redeemed DESC,b.name,b.id LIMIT 20
  ) SELECT (SELECT json_build_object('total',count(*),'active',count(*) FILTER (WHERE status='active'),
      'redeemed',count(*) FILTER (WHERE status='redeemed'),'expired',count(*) FILTER (WHERE status='expired')) FROM selected) AS counts,
    (SELECT json_agg(daily ORDER BY day) FROM daily) AS daily,
    COALESCE((SELECT json_agg(performance ORDER BY redeemed DESC,name,id) FROM performance),'[]') AS businesses`,
    [scope, test],
  );
  return result.rows[0];
}

export async function history(
  user: User,
  business: string | null,
  test: boolean | null,
  page: number,
) {
  const cashier = user.role === 'cashier' ? user.id : null;
  const limit = cashier ? 10 : 25;
  const rows = (
    await db().query<Redemption>(
      `SELECT r.coupon_id,b.name AS business,u.name AS cashier,r.discount,c.is_test,r.redeemed_at
    FROM redemptions r JOIN coupons c ON c.id=r.coupon_id JOIN users u ON u.id=r.cashier_id JOIN businesses b ON b.id=r.business_id
    WHERE ($1::uuid IS NULL OR r.business_id=$1) AND ($2::uuid IS NULL OR r.cashier_id=$2) AND ($3::boolean IS NULL OR c.is_test=$3)
    ORDER BY r.redeemed_at DESC,r.coupon_id DESC LIMIT $4 OFFSET $5`,
      [user.business_id ?? business, cashier, test, limit + 1, (page - 1) * limit],
    )
  ).rows;
  return { items: rows.slice(0, limit), hasMore: rows.length > limit };
}

const calendarDate = z.iso.date().refine((date) => !date.startsWith('0000-'));

function financialRange(params: URLSearchParams) {
  if (!params.has('from') && !params.has('to')) return defaultFinancialRange();
  const range = z
    .object({ from: calendarDate, to: calendarDate })
    .safeParse(Object.fromEntries(params));
  if (!range.success) throw new ApiError(400, 'invalid_date_range');
  const { from, to } = range.data;
  const delta = Date.parse(to) - Date.parse(from);
  if (delta < 0 || delta >= 366 * 86400000) throw new ApiError(400, 'invalid_date_range');
  return { from, to };
}

export async function financials(
  user: User,
  business: string | null,
  test: boolean,
  page: number,
  params: URLSearchParams,
) {
  const { from, to } = financialRange(params);
  const scope = user.business_id ?? business;
  const rows = (
    await db().query<BusinessFinancials>(
      `WITH selected_businesses AS (
      SELECT id,name FROM businesses WHERE ($1::uuid IS NULL OR id=$1)
      ORDER BY name,id LIMIT 26 OFFSET $5
    ), totals AS (
      SELECT r.business_id,count(*)::int AS redemptions,count(r.bill_amount)::int AS recorded_bills,
        sum(r.bill_amount)::text AS total_bill_amount,sum(r.discount_amount)::text AS total_discount_amount,
        div(2 * sum(r.bill_amount)::numeric + count(r.bill_amount), 2 * NULLIF(count(r.bill_amount),0)::numeric)::text AS average_bill_amount
      FROM redemptions r JOIN selected_businesses b ON b.id=r.business_id JOIN coupons c ON c.id=r.coupon_id
      WHERE c.is_test=$2 AND r.redeemed_at >= ($3::date::timestamp AT TIME ZONE 'UTC')
        AND r.redeemed_at < (($4::date+1)::timestamp AT TIME ZONE 'UTC')
      GROUP BY r.business_id
    ) SELECT b.id,b.name,coalesce(t.redemptions,0) AS redemptions,coalesce(t.recorded_bills,0) AS recorded_bills,
      t.total_bill_amount,t.total_discount_amount,t.average_bill_amount
      FROM selected_businesses b LEFT JOIN totals t ON t.business_id=b.id ORDER BY b.name,b.id`,
      [scope, test, from, to, (page - 1) * 25],
    )
  ).rows;
  return { items: rows.slice(0, 25), hasMore: rows.length > 25, from, to };
}
