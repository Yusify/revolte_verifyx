import { transaction } from './db';
import { hashPassword } from './password';
import { randomCoupon } from './coupon-code';

export async function bootstrap(email: string, password: string) {
  const hash = await hashPassword(password);
  return transaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(278601450)');
    const exists = (await client.query("SELECT id FROM users WHERE role='super_admin' LIMIT 1"))
      .rowCount;
    if (exists) return false;
    const result = await client.query<{ id: string }>(
      "INSERT INTO users(email,name,password_hash,role) VALUES ($1,'VerifyX Administrator',$2,'super_admin') RETURNING id",
      [email, hash],
    );
    await client.query(
      "INSERT INTO audit_events(actor_id,action,target_id) VALUES ($1,'account.bootstrap',$1)",
      [result.rows[0].id],
    );
    return true;
  });
}

export async function seedDemo(password: string) {
  if (process.env.NODE_ENV === 'production')
    throw new Error('Demo seeding is disabled in production');
  const hash = await hashPassword(password);
  await transaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(278601451)');
    const existing = (
      await client.query("SELECT id FROM audit_events WHERE action='demo.seed' LIMIT 1")
    ).rowCount;
    if (existing) return;
    for (const [index, label, slug] of [
      [0, 'Caspian Coffee', 'caspian'],
      [1, 'Old City Market', 'oldcity'],
      [2, 'Crescent Books', 'crescent'],
    ] as const) {
      const { id: business } = (
        await client.query<{ id: string }>(
          'INSERT INTO businesses(name) VALUES ($1) RETURNING id',
          [label],
        )
      ).rows[0];
      await client.query(
        "INSERT INTO users(email,name,password_hash,role,business_id) VALUES ($1,$2,$3,'business_admin',$4)",
        [`admin.${slug}@example.test`, `${label} Manager`, hash, business],
      );
      const { id: cashier } = (
        await client.query<{ id: string }>(
          "INSERT INTO users(email,name,password_hash,role,business_id) VALUES ($1,$2,$3,'cashier',$4) RETURNING id",
          [`cashier.${slug}@example.test`, `${label} Cashier`, hash, business],
        )
      ).rows[0];
      for (let i = 0; i < 42 + index * 9; i++) {
        const test = i < 3;
        const expired = i % 5 === 4;
        const discount = [10, 15, 20, 25, 30][i % 5];
        const { id } = (
          await client.query<{ id: string }>(
            `INSERT INTO coupons(code,business_id,discount,is_test,created_at,expires_at) VALUES ($1,$2,$3,$4,now()-interval '35 days',now()+($5::int * interval '1 day')) RETURNING id`,
            [randomCoupon(), business, discount, test, expired ? -2 : 30],
          )
        ).rows[0];
        if (!test && !expired && (i * (i + 3) + index) % 11 < 6) {
          const days = (i * 3 + index * 2) % 7;
          await client.query(
            "INSERT INTO redemptions(coupon_id,business_id,cashier_id,discount,redeemed_at) VALUES ($1,$2,$3,$4,now()-($5::int * interval '1 day'))",
            [id, business, cashier, discount, days],
          );
          await client.query(
            "INSERT INTO audit_events(actor_id,business_id,action,target_id,occurred_at) VALUES ($1,$2,'coupon.redeem',$3,now()-($4::int * interval '1 day'))",
            [cashier, business, id, days],
          );
        }
      }
    }
    await client.query("INSERT INTO audit_events(action) VALUES ('demo.seed')");
  });
}
