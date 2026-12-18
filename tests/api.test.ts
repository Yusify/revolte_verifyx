import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { api } from '../src/server/api';
import { closeDb, db, transaction } from '../src/server/db';
import { bootstrap } from '../src/server/demo';
import { migrate } from '../src/server/migrate';
import { digest, hashPassword } from '../src/server/password';
import { randomCoupon } from '../src/server/coupon-code';
import { createCouponInput, type InputSource } from '../src/shared/coupon-input';

const root = 'http://localhost:3000';
const password = randomBytes(18).toString('hex');
let business: string;
let other: string;
let cashier: string;
let cashierTwo: string;
let outsider: string;
let admin: string;
let superAdmin: string;
let legacyCoupon: string;

async function request(
  path: string,
  method = 'GET',
  payload?: unknown,
  cookie?: string,
  origin = root,
) {
  return api(
    new Request(`${root}/api/v1/${path}`, {
      method,
      headers: {
        ...(cookie && { cookie }),
        ...(method !== 'GET' && { origin }),
        ...(payload !== undefined && { 'content-type': 'application/json' }),
      },
      ...(payload !== undefined && { body: JSON.stringify(payload) }),
    }),
    path.split('?')[0].split('/'),
  );
}

async function login(email: string) {
  const response = await request('auth/login', 'POST', { email, password });
  assert.equal(response.status, 200);
  const header = response.headers.get('set-cookie');
  assert.ok(header?.includes('HttpOnly'));
  return header!.split(';')[0];
}

async function insertCoupon({ expired = false, scope = business, isTest = false } = {}) {
  const code = randomCoupon();
  const { id } = (
    await db().query<{ id: string }>(
      `INSERT INTO coupons(code,business_id,discount,created_at,expires_at,is_test)
    VALUES ($1,$2,20,now()-interval '2 days',now()+($3::int*interval '1 day'),$4) RETURNING id`,
      [code, scope, expired ? -1 : 1, isTest],
    )
  ).rows[0];
  return { id, code };
}

async function quote(code: string, cookie = cashier) {
  const result = await request('coupons/verify', 'POST', { code }, cookie);
  assert.equal(result.status, 200);
  const { discount, expires_at, status, business, is_test } = await result.json();
  return { discount, expiresAt: expires_at, status, business, is_test };
}

const order = (
  code: string,
  result: { discount: number; expiresAt: string },
  billAmount = '17.53',
) => ({
  code,
  discount: result.discount,
  expiresAt: result.expiresAt,
  billAmount,
});

before(async () => {
  const target = process.env.TEST_DATABASE_URL;
  if (!target)
    throw new Error('TEST_DATABASE_URL must point to an empty disposable verifyx_test_* database');
  const url = new URL(target);
  if (!/^\/verifyx_test_[a-z0-9_]+$/.test(url.pathname))
    throw new Error('Test database name must begin with verifyx_test_');
  process.env.DATABASE_URL = target;
  process.env.APP_ORIGIN = root;
  delete process.env.VERIFYX_PREVIEW;
  const existing = (
    await db().query("SELECT tablename FROM pg_tables WHERE schemaname='public' LIMIT 1")
  ).rowCount;
  if (existing) throw new Error('Test database must start empty');
  const firstMigration = await readFile(
    new URL('../db/migrations/001_initial.sql', import.meta.url),
    'utf8',
  );
  await transaction(async (client) => {
    await client.query(firstMigration);
    await client.query(
      'CREATE TABLE schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    await client.query('INSERT INTO schema_migrations(name,checksum) VALUES ($1,$2)', [
      '001_initial.sql',
      digest(firstMigration),
    ]);
  });
  await bootstrap('root@example.test', password);
  business = (
    await db().query<{ id: string }>(
      "INSERT INTO businesses(name) VALUES ('Caspian Coffee') RETURNING id",
    )
  ).rows[0].id;
  other = (
    await db().query<{ id: string }>(
      "INSERT INTO businesses(name) VALUES ('Old City Market') RETURNING id",
    )
  ).rows[0].id;
  const hash = await hashPassword(password);
  for (const [name, email, role, scope] of [
    ['Register One', 'cashier@example.test', 'cashier', business],
    ['Register Two', 'cashier2@example.test', 'cashier', business],
    ['Other Register', 'outsider@example.test', 'cashier', other],
    ['Caspian Manager', 'manager@example.test', 'business_admin', business],
  ])
    await db().query(
      'INSERT INTO users(name,email,password_hash,role,business_id) VALUES ($1,$2,$3,$4,$5)',
      [name, email, hash, role, scope],
    );
  legacyCoupon = (await insertCoupon()).id;
  await db().query(
    `INSERT INTO redemptions(coupon_id,business_id,cashier_id,discount,redeemed_at)
    SELECT $1,$2,id,20,'2023-01-15T10:00:00Z' FROM users WHERE email='cashier@example.test'`,
    [legacyCoupon, business],
  );
  await db().query(
    `INSERT INTO audit_events(actor_id,business_id,action,target_id)
    SELECT cashier_id,business_id,'coupon.redeem',coupon_id FROM redemptions WHERE coupon_id=$1`,
    [legacyCoupon],
  );
  await migrate();
  await migrate();
  superAdmin = await login('root@example.test');
  cashier = await login('cashier@example.test');
  cashierTwo = await login('cashier2@example.test');
  outsider = await login('outsider@example.test');
  admin = await login('manager@example.test');
});

after(closeDb);

test('migration preserves a legacy redemption and audit and rejects incomplete or inconsistent amounts', async () => {
  assert.equal((await db().query('SELECT name FROM schema_migrations')).rowCount, 2);
  const { rows } = await db().query(
    'SELECT id,bill_amount,discount_amount,amount_to_pay FROM redemptions WHERE coupon_id=$1',
    [legacyCoupon],
  );
  assert.deepEqual(rows, [
    { id: null, bill_amount: null, discount_amount: null, amount_to_pay: null },
  ]);
  assert.equal(
    (
      await db().query("SELECT 1 FROM audit_events WHERE action='coupon.redeem' AND target_id=$1", [
        legacyCoupon,
      ])
    ).rowCount,
    1,
  );
  await assert.rejects(
    db().query('UPDATE redemptions SET bill_amount=100 WHERE coupon_id=$1', [legacyCoupon]),
    { code: '23514' },
  );
  await assert.rejects(
    db().query(
      'UPDATE redemptions SET id=gen_random_uuid(),bill_amount=100,discount_amount=21,amount_to_pay=79 WHERE coupon_id=$1',
      [legacyCoupon],
    ),
    { code: '23514' },
  );
});

test('valid coupon is quoted without redeeming, then confirmed and audited exactly once', async () => {
  const coupon = await insertCoupon();
  const result = await quote(coupon.code);
  assert.equal(result.status, 'active');
  assert.equal(result.business, 'Caspian Coffee');
  assert.equal(result.discount, 20);
  const preview = await request('coupons/preview', 'POST', order(coupon.code, result), cashier);
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get('cache-control'), 'no-store');
  const amounts = await preview.json();
  assert.deepEqual(amounts, {
    discount: 20,
    bill_amount: 1753,
    discount_amount: 351,
    amount_to_pay: 1402,
  });
  assert.equal(
    (await db().query('SELECT 1 FROM redemptions WHERE coupon_id=$1', [coupon.id])).rowCount,
    0,
  );
  assert.equal(
    (
      await db().query("SELECT 1 FROM audit_events WHERE action='coupon.redeem' AND target_id=$1", [
        coupon.id,
      ])
    ).rowCount,
    0,
  );
  const response = await request('coupons/redeem', 'POST', order(coupon.code, result), cashier);
  assert.equal(response.status, 201);
  const stored = (
    await db().query(
      'SELECT id,cashier_id,business_id,discount,redeemed_at,bill_amount,discount_amount,amount_to_pay FROM redemptions WHERE coupon_id=$1',
      [coupon.id],
    )
  ).rows[0];
  assert.ok(stored.cashier_id);
  assert.equal(stored.business_id, business);
  assert.equal(stored.discount, 20);
  assert.ok(stored.redeemed_at);
  assert.deepEqual(await response.json(), {
    ...amounts,
    business: result.business,
    is_test: false,
    redeemed_at: stored.redeemed_at.toISOString(),
    reference: stored.id.slice(-6).toUpperCase(),
    coupon_last4: coupon.code.slice(-4),
  });
  assert.equal(stored.bill_amount, amounts.bill_amount);
  assert.equal(stored.discount_amount, amounts.discount_amount);
  assert.equal(stored.amount_to_pay, amounts.amount_to_pay);
  const audit = (
    await db().query(
      "SELECT actor_id FROM audit_events WHERE action='coupon.redeem' AND target_id=$1",
      [coupon.id],
    )
  ).rows;
  assert.deepEqual(audit, [{ actor_id: stored.cashier_id }]);
  const recent = await request('redemptions', 'GET', undefined, cashier);
  assert.ok(
    (await recent.json()).items.some((row: { coupon_id: string }) => row.coupon_id === coupon.id),
  );
  const notMine = await request('redemptions', 'GET', undefined, cashierTwo);
  assert.ok(
    !(await notMine.json()).items.some((row: { coupon_id: string }) => row.coupon_id === coupon.id),
  );
});

test('expired coupon cannot be redeemed', async () => {
  const coupon = await insertCoupon({ expired: true });
  const result = await quote(coupon.code);
  assert.equal(result.status, 'expired');
  const response = await request('coupons/redeem', 'POST', order(coupon.code, result), cashier);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, 'expired');
});

test('unknown coupon and malformed coupon are rejected', async () => {
  assert.equal(
    (await request('coupons/verify', 'POST', { code: randomCoupon() }, cashier)).status,
    404,
  );
  assert.equal((await request('coupons/verify', 'POST', { code: 'INVALID' }, cashier)).status, 400);
});

test('already redeemed coupon stays redeemed and cannot be confirmed again', async () => {
  const coupon = await insertCoupon();
  const result = await quote(coupon.code);
  assert.equal(
    (await request('coupons/redeem', 'POST', order(coupon.code, result), cashier)).status,
    201,
  );
  assert.equal((await quote(coupon.code)).status, 'redeemed');
  const second = await request('coupons/redeem', 'POST', order(coupon.code, result), cashier);
  assert.equal(second.status, 409);
  assert.equal((await second.json()).error, 'already_redeemed');
});

test('concurrent cashier confirmations persist one redemption and one audit event', async () => {
  const coupon = await insertCoupon();
  const [first, second] = await Promise.all([quote(coupon.code), quote(coupon.code, cashierTwo)]);
  const replies = await Promise.all([
    request('coupons/redeem', 'POST', order(coupon.code, first, '12.05'), cashier),
    request('coupons/redeem', 'POST', order(coupon.code, second, '89.34'), cashierTwo),
  ]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [201, 409]);
  assert.equal((await replies.find((r) => r.status === 409)!.json()).error, 'already_redeemed');
  const winner = await replies.find((r) => r.status === 201)!.json();
  assert.equal(winner.bill_amount, replies[0].status === 201 ? 1205 : 8934);
  const stored = (
    await db().query(
      'SELECT bill_amount,discount_amount,amount_to_pay FROM redemptions WHERE coupon_id=$1',
      [coupon.id],
    )
  ).rows[0];
  assert.deepEqual(stored, {
    bill_amount: winner.bill_amount,
    discount_amount: winner.discount_amount,
    amount_to_pay: winner.amount_to_pay,
  });
  assert.equal(
    (await db().query('SELECT 1 FROM redemptions WHERE coupon_id=$1', [coupon.id])).rowCount,
    1,
  );
  assert.equal(
    (
      await db().query("SELECT 1 FROM audit_events WHERE target_id=$1 AND action='coupon.redeem'", [
        coupon.id,
      ])
    ).rowCount,
    1,
  );
});

test('expiry is checked after waiting for the coupon row lock', async () => {
  const coupon = await insertCoupon();
  const connection = await db().connect();
  let reply: Promise<Response>;
  try {
    await connection.query('BEGIN');
    const { expires_at } = (
      await connection.query<{ expires_at: Date }>(
        "UPDATE coupons SET expires_at=clock_timestamp()+interval '1 second' WHERE id=$1 RETURNING expires_at",
        [coupon.id],
      )
    ).rows[0];
    reply = request(
      'coupons/redeem',
      'POST',
      order(coupon.code, { discount: 20, expiresAt: expires_at.toISOString() }),
      cashier,
    );
    await connection.query('SELECT pg_sleep(1.1)');
    await connection.query('COMMIT');
  } finally {
    connection.release();
  }
  const response = await reply;
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, 'expired');
});

test('roles, business isolation and origin checks protect sensitive APIs', async () => {
  const coupon = await insertCoupon({ scope: other });
  assert.equal((await request('coupons/verify', 'POST', { code: coupon.code })).status, 401);
  assert.equal(
    (await request('coupons/verify', 'POST', { code: coupon.code }, cashier)).status,
    404,
  );
  assert.equal(
    (
      await request(
        'coupons/verify',
        'POST',
        { code: coupon.code },
        outsider,
        'https://elsewhere.example.test',
      )
    ).status,
    403,
  );
  assert.equal((await request('coupons', 'GET', undefined, cashier)).status, 403);
  assert.equal(
    (await request('businesses', 'POST', { name: 'Hidden business' }, admin)).status,
    403,
  );
  assert.equal((await request(`analytics?business=${other}`, 'GET', undefined, admin)).status, 403);
  assert.equal((await request(`coupons/${coupon.id}/qr`, 'POST', undefined, admin)).status, 404);
  assert.equal(
    (
      await request(
        'accounts',
        'POST',
        {
          name: 'Wrong business',
          email: 'other-account@example.test',
          password,
          role: 'cashier',
          businessId: other,
        },
        admin,
      )
    ).status,
    403,
  );
  const result = await request('analytics', 'GET', undefined, admin);
  assert.equal(result.status, 200);
  assert.deepEqual(
    (await result.json()).businesses.map((item: { id: string }) => item.id),
    [business],
  );
});

test('super admins manage business and coupon rules; QR output is explicit and test data stays separate', async () => {
  const created = await request('businesses', 'POST', { name: 'Crescent Books' }, superAdmin);
  assert.equal(created.status, 201);
  const { id: scope } = await created.json();
  const expiry = new Date(Date.now() + 2 * 86400000).toISOString();
  const createdCoupon = await request(
    'coupons',
    'POST',
    { businessId: scope, discount: 15, expiresAt: expiry, isTest: true },
    superAdmin,
  );
  assert.equal(createdCoupon.status, 201);
  const { id } = await createdCoupon.json();
  assert.equal(
    (await request(`coupons/${id}`, 'PATCH', { discount: 25, expiresAt: expiry }, superAdmin))
      .status,
    200,
  );
  const qr = await request(`coupons/${id}/qr`, 'POST', undefined, superAdmin);
  assert.equal(qr.status, 200);
  const payload = await qr.json();
  assert.match(payload.image, /^data:image\/png;base64,/);
  assert.match(payload.code, /^VX-[A-F0-9]{24}$/);
  const testOnly = await (
    await request(`analytics?business=${scope}&mode=test`, 'GET', undefined, superAdmin)
  ).json();
  const liveOnly = await (
    await request(`analytics?business=${scope}&mode=live`, 'GET', undefined, superAdmin)
  ).json();
  assert.equal(testOnly.counts.total, 1);
  assert.equal(liveOnly.counts.total, 0);
  const list = await (
    await request(`coupons?business=${scope}&mode=test`, 'GET', undefined, superAdmin)
  ).json();
  assert.equal(list.items[0].discount, 25);
  assert.ok(!('code' in list.items[0]));
});

test('business administrator manages cashiers and disabling an account revokes its session', async () => {
  const email = 'new-cashier@example.test';
  const created = await request(
    'accounts',
    'POST',
    { name: 'New Cashier', email, password, role: 'cashier' },
    admin,
  );
  assert.equal(created.status, 201);
  const account = await created.json();
  assert.equal(account.business_id, business);
  assert.ok(!('password_hash' in account));
  const cookie = await login(email);
  assert.equal(
    (
      await request(
        `accounts/${account.id}`,
        'PATCH',
        { name: 'New Cashier', enabled: false },
        admin,
      )
    ).status,
    200,
  );
  assert.equal((await request('auth/session', 'GET', undefined, cookie)).status, 401);
});

test('manual, USB, and camera input adapters use the same read-only verification API', async () => {
  const coupon = await insertCoupon({ isTest: true });
  for (const [source, value] of [
    ['manual', coupon.code.toLowerCase()],
    ['usb', `${coupon.code}\r\n`],
    ['camera', coupon.code],
  ] as [InputSource, string][]) {
    let pending: Promise<Response> | undefined;
    createCouponInput(
      (code) => {
        pending = request('coupons/verify', 'POST', { code }, cashier);
      },
      () => assert.fail(source),
    )(source, value);
    assert.ok(pending, source);
    const response = await pending;
    assert.equal(response.status, 200, source);
    assert.equal((await response.json()).status, 'active', source);
  }
  assert.equal(
    (await db().query('SELECT 1 FROM redemptions WHERE coupon_id=$1', [coupon.id])).rowCount,
    0,
  );
});

test('checkout rejects invalid or client-calculated amounts without redeeming', async () => {
  const coupon = await insertCoupon();
  const valid = order(coupon.code, await quote(coupon.code));
  for (const billAmount of ['0', '-0.01', '1.001', '1000000.01', 1.25]) {
    for (const path of ['coupons/preview', 'coupons/redeem']) {
      const response = await request(path, 'POST', { ...valid, billAmount }, cashier);
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, 'invalid_bill');
    }
  }
  assert.equal(
    (await request('coupons/redeem', 'POST', { ...valid, billAmount: undefined }, cashier)).status,
    400,
  );
  assert.equal(
    (await request('coupons/redeem', 'POST', { ...valid, discount_amount: 1 }, cashier)).status,
    400,
  );
  assert.equal(
    (await db().query('SELECT 1 FROM redemptions WHERE coupon_id=$1', [coupon.id])).rowCount,
    0,
  );
});

test('preview cannot cross a business or role, and confirmation rejects a changed offer', async () => {
  const coupon = await insertCoupon();
  const valid = order(coupon.code, await quote(coupon.code));
  assert.equal((await request('coupons/preview', 'POST', valid)).status, 401);
  assert.equal((await request('coupons/preview', 'POST', valid, admin)).status, 403);
  assert.equal((await request('coupons/preview', 'POST', valid, outsider)).status, 404);
  assert.equal((await request('coupons/preview', 'POST', valid, cashier)).status, 200);
  await db().query('UPDATE coupons SET discount=25 WHERE id=$1', [coupon.id]);
  for (const path of ['coupons/preview', 'coupons/redeem']) {
    const reply = await request(path, 'POST', valid, cashier);
    assert.equal(reply.status, 409);
    assert.equal((await reply.json()).error, 'coupon_changed');
  }
  assert.equal(
    (await db().query('SELECT 1 FROM redemptions WHERE coupon_id=$1', [coupon.id])).rowCount,
    0,
  );
});

test('financial reports use inclusive UTC dates, separate test data, and round the average recorded bill', async () => {
  for (const [bill, when, isTest, scope, session] of [
    ['1.01', '2023-01-15T00:00:00Z', false, business, cashier],
    ['1.02', '2023-01-15T23:59:59.999Z', false, business, cashier],
    ['9.00', '2023-01-16T00:00:00Z', false, business, cashier],
    ['8.00', '2023-01-14T23:59:59.999Z', false, business, cashier],
    ['0.01', '2023-01-15T10:00:00Z', true, business, cashier],
    ['3.00', '2023-01-15T12:00:00Z', false, other, outsider],
  ] as const) {
    const coupon = await insertCoupon({ scope, isTest });
    assert.equal(
      (
        await request(
          'coupons/redeem',
          'POST',
          order(coupon.code, await quote(coupon.code, session), bill),
          session,
        )
      ).status,
      201,
    );
    await db().query('UPDATE redemptions SET redeemed_at=$1 WHERE coupon_id=$2', [when, coupon.id]);
  }
  const path = 'analytics/financial?from=2023-01-15&to=2023-01-15';
  const res = await request(path, 'GET', undefined, admin);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.from, '2023-01-15');
  assert.equal(body.to, '2023-01-15');
  assert.deepEqual(body.items, [
    {
      id: business,
      name: 'Caspian Coffee',
      redemptions: 3,
      recorded_bills: 2,
      total_bill_amount: '203',
      total_discount_amount: '40',
      average_bill_amount: '102',
    },
  ]);
  const testReport = await (await request(`${path}&mode=test`, 'GET', undefined, admin)).json();
  assert.equal(testReport.items[0].total_bill_amount, '1');
  assert.equal(testReport.items[0].total_discount_amount, '0');
  assert.equal(testReport.items[0].recorded_bills, 1);
  const noBills = await (
    await request('analytics/financial?from=2023-01-12&to=2023-01-12', 'GET', undefined, admin)
  ).json();
  assert.equal(noBills.items[0].total_bill_amount, null);
  assert.equal(noBills.items[0].recorded_bills, 0);
  const otherReport = await (
    await request(`${path}&business=${other}`, 'GET', undefined, superAdmin)
  ).json();
  assert.equal(otherReport.items[0].total_bill_amount, '300');
  assert.equal((await request(`${path}&business=${other}`, 'GET', undefined, admin)).status, 403);
  assert.equal((await request(path, 'GET', undefined, cashier)).status, 403);
  for (const search of [
    'from=2023-02-29&to=2023-03-01',
    'from=2023-01-16&to=2023-01-15',
    'from=2023-01-15',
    'from=2023-01-15&to=2025-01-15',
  ]) {
    const response = await request(`analytics/financial?${search}`, 'GET', undefined, admin);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'invalid_date_range');
  }
});
