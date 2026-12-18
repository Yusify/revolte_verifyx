import { z } from 'zod';
import QRCode from 'qrcode';
import type {
  BillAmounts,
  BillPreview,
  Coupon,
  CouponStatus,
  Receipt,
  User,
} from '../shared/types';
import { audit, lockActor } from './auth';
import { randomCoupon } from './coupon-code';
import { db, transaction } from './db';
import { ApiError, body, codeSchema, uuidSchema } from './http';
import { calculateBill, parseBillAmount } from './money';

export const couponStatus =
  "CASE WHEN r.coupon_id IS NOT NULL THEN 'redeemed' WHEN c.expires_at <= statement_timestamp() THEN 'expired' ELSE 'active' END";
const couponColumns = `c.id,c.business_id,b.name AS business,c.discount,c.is_test,c.created_at,c.expires_at,(${couponStatus}) AS status`;
export const discountSchema = z.number().int().min(1).max(100);
const rules = { discount: discountSchema, expiresAt: z.iso.datetime({ offset: true }) };
const checkoutSchema = z.strictObject({ code: codeSchema, ...rules, billAmount: z.unknown() });

function future(value: string) {
  if (Date.parse(value) < Date.now() + 1000) throw new ApiError(400, 'invalid_expiration');
}

export async function listCoupons(
  user: User,
  selection: string | null,
  test: boolean,
  page: number,
) {
  const rows = (
    await db().query<Coupon>(
      `SELECT ${couponColumns} FROM coupons c JOIN businesses b ON c.business_id=b.id LEFT JOIN redemptions r ON r.coupon_id=c.id
      WHERE ($1::uuid IS NULL OR c.business_id=$1) AND c.is_test=$2 ORDER BY c.created_at DESC,c.id DESC LIMIT 26 OFFSET $3`,
      [user.business_id ?? selection, test, (page - 1) * 25],
    )
  ).rows;
  return { items: rows.slice(0, 25), hasMore: rows.length > 25 };
}

export async function saveCoupon(request: Request, user: User, id?: string) {
  if (!id) {
    const input = await body(
      request,
      z.strictObject({ ...rules, businessId: uuidSchema, isTest: z.boolean().default(true) }),
    );
    future(input.expiresAt);
    return transaction(async (client) => {
      await lockActor(client, user);
      if (
        !(
          await client.query('SELECT id FROM businesses WHERE id=$1 AND enabled FOR SHARE', [
            input.businessId,
          ])
        ).rowCount
      )
        throw new ApiError(404, 'not_found');
      const coupon = (
        await client.query<{ id: string }>(
          'INSERT INTO coupons(code,business_id,discount,expires_at,is_test) VALUES ($1,$2,$3,$4,$5) RETURNING id',
          [randomCoupon(), input.businessId, input.discount, input.expiresAt, input.isTest],
        )
      ).rows[0];
      await audit(client, user, 'coupon.create', coupon.id, input.businessId);
      return coupon;
    });
  }
  const input = await body(request, z.strictObject(rules));
  future(input.expiresAt);
  return transaction(async (client) => {
    await lockActor(client, user);
    const locked = (
      await client.query<{ business_id: string }>(
        'SELECT business_id FROM coupons WHERE id=$1 FOR UPDATE',
        [id],
      )
    ).rows[0];
    if (!locked) throw new ApiError(404, 'not_found');
    if ((await client.query('SELECT coupon_id FROM redemptions WHERE coupon_id=$1', [id])).rowCount)
      throw new ApiError(409, 'already_redeemed');
    future(input.expiresAt);
    await client.query('UPDATE coupons SET discount=$1,expires_at=$2 WHERE id=$3', [
      input.discount,
      input.expiresAt,
      id,
    ]);
    await audit(client, user, 'coupon.update', id, locked.business_id);
    return { id };
  });
}

export async function qrCoupon(user: User, id: string) {
  const row = (
    await db().query<{ code: string; business_id: string }>(
      'SELECT code,business_id FROM coupons WHERE id=$1 AND ($2::uuid IS NULL OR business_id=$2)',
      [id, user.business_id],
    )
  ).rows[0];
  if (!row) throw new ApiError(404, 'not_found');
  const image = await QRCode.toDataURL(row.code, {
    errorCorrectionLevel: 'M',
    width: 320,
    margin: 4,
  });
  await transaction(async (client) => {
    await audit(client, user, 'coupon.qr_view', id, row.business_id);
  });
  return { code: row.code, image };
}

type Quote = {
  business: string;
  discount: number;
  is_test: boolean;
  status: CouponStatus;
  expires_at: Date;
};

async function readQuote(code: string, user: User) {
  const coupon = (
    await db().query<Quote>(
      `SELECT b.name AS business,c.discount,c.is_test,c.expires_at,(${couponStatus}) AS status FROM coupons c
      JOIN businesses b ON c.business_id=b.id LEFT JOIN redemptions r ON r.coupon_id=c.id WHERE c.code=$1 AND c.business_id=$2`,
      [code, user.business_id],
    )
  ).rows[0];
  if (!coupon) throw new ApiError(404, 'coupon_not_found');
  return coupon;
}

export async function verifyCoupon(request: Request, user: User) {
  const input = await body(request, z.strictObject({ code: codeSchema }));
  return readQuote(input.code, user);
}

function checkOffer(coupon: Quote, input: z.infer<typeof checkoutSchema>) {
  if (
    coupon.discount !== input.discount ||
    coupon.expires_at.getTime() !== Date.parse(input.expiresAt)
  )
    throw new ApiError(409, 'coupon_changed');
}

export async function previewCoupon(request: Request, user: User): Promise<BillPreview> {
  const input = await body(request, checkoutSchema);
  const bill = parseBillAmount(input.billAmount);
  const coupon = await readQuote(input.code, user);
  if (coupon.status === 'redeemed') throw new ApiError(409, 'already_redeemed');
  if (coupon.status === 'expired') throw new ApiError(409, 'expired');
  checkOffer(coupon, input);
  return { discount: coupon.discount, ...calculateBill(bill, coupon.discount) };
}

export async function redeemCoupon(request: Request, user: User): Promise<Receipt> {
  const input = await body(request, checkoutSchema);
  const bill = parseBillAmount(input.billAmount);
  return transaction(async (client) => {
    await lockActor(client, user);
    const coupon = (
      await client.query<Quote & { id: string; business_id: string }>(
        `SELECT c.id,c.business_id,c.discount,c.expires_at,c.is_test,b.name AS business
      FROM coupons c JOIN businesses b ON c.business_id=b.id WHERE c.code=$1 AND c.business_id=$2 FOR UPDATE OF c`,
        [input.code, user.business_id],
      )
    ).rows[0];
    if (!coupon) throw new ApiError(404, 'coupon_not_found');
    if ((await client.query('SELECT 1 FROM redemptions WHERE coupon_id=$1', [coupon.id])).rowCount)
      throw new ApiError(409, 'already_redeemed');
    checkOffer(coupon, input);
    const amounts = calculateBill(bill, coupon.discount);
    const result = (
      await client.query<BillAmounts & { redeemed_at: Date; reference: string }>(
        `WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS ts)
      INSERT INTO redemptions(coupon_id,business_id,cashier_id,discount,redeemed_at,id,bill_amount,discount_amount,amount_to_pay)
      SELECT c.id,c.business_id,$2,c.discount,t.ts,gen_random_uuid(),$3,$4,$5 FROM coupons c CROSS JOIN instant t
      WHERE c.id=$1 AND c.expires_at > t.ts
      ON CONFLICT (coupon_id) DO NOTHING RETURNING redeemed_at,bill_amount,discount_amount,amount_to_pay,upper(right(id::text,6)) AS reference`,
        [coupon.id, user.id, amounts.bill_amount, amounts.discount_amount, amounts.amount_to_pay],
      )
    ).rows[0];
    if (!result) throw new ApiError(409, 'expired');
    await audit(client, user, 'coupon.redeem', coupon.id, coupon.business_id);
    return {
      ...result,
      business: coupon.business,
      discount: coupon.discount,
      is_test: coupon.is_test,
      redeemed_at: result.redeemed_at.toISOString(),
      coupon_last4: input.code.slice(-4),
    };
  });
}
