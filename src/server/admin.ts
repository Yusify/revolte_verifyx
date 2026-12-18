import { z } from 'zod';
import type { Account, Business, User } from '../shared/types';
import { audit, lockActor } from './auth';
import { db, transaction } from './db';
import {
  ApiError,
  body,
  emailSchema,
  nameSchema,
  passwordSchema,
  uniqueError,
  uuidSchema,
} from './http';
import { hashPassword } from './password';

const accountColumns = 'id,name,email,role,business_id,enabled';
const businessColumns = 'id,name,enabled';

export async function listBusinesses(user: User) {
  return (
    await db().query<Business>(
      `SELECT ${businessColumns} FROM businesses WHERE $1::uuid IS NULL OR id=$1 ORDER BY name,id`,
      [user.business_id],
    )
  ).rows;
}

export async function saveBusiness(request: Request, user: User, id?: string) {
  const input = await body(
    request,
    z.strictObject({ name: nameSchema, enabled: z.boolean().default(true) }),
  );
  return transaction(async (client) => {
    await lockActor(client, user);
    const result = id
      ? await client.query<Business>(
          `UPDATE businesses SET name=$1,enabled=$2 WHERE id=$3 RETURNING ${businessColumns}`,
          [input.name, input.enabled, id],
        )
      : await client.query<Business>(
          `INSERT INTO businesses(name,enabled) VALUES ($1,$2) RETURNING ${businessColumns}`,
          [input.name, input.enabled],
        );
    const business = result.rows[0];
    if (!business) throw new ApiError(404, 'not_found');
    if (!business.enabled)
      await client.query(
        'DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE business_id=$1)',
        [business.id],
      );
    await audit(client, user, id ? 'business.update' : 'business.create', business.id, business.id);
    return business;
  });
}

export async function listAccounts(user: User) {
  return (
    await db().query<Account>(
      `SELECT ${accountColumns} FROM users WHERE role <> 'super_admin' AND ($1::uuid IS NULL OR (business_id=$1 AND role='cashier')) ORDER BY name,id`,
      [user.business_id],
    )
  ).rows;
}

export async function createAccount(request: Request, user: User) {
  const input = await body(
    request,
    z.strictObject({
      name: nameSchema,
      email: emailSchema,
      password: passwordSchema,
      businessId: uuidSchema.optional(),
      role: z.enum(['business_admin', 'cashier']),
    }),
  );
  if (
    user.role === 'business_admin' &&
    (input.role !== 'cashier' || (input.businessId && input.businessId !== user.business_id))
  )
    throw new ApiError(403, 'forbidden');
  const business = user.business_id ?? input.businessId;
  if (!business) throw new ApiError(400, 'invalid_input');
  const hash = await hashPassword(input.password);
  try {
    return await transaction(async (client) => {
      await lockActor(client, user);
      if (
        !(
          await client.query('SELECT id FROM businesses WHERE id=$1 AND enabled FOR SHARE', [
            business,
          ])
        ).rowCount
      )
        throw new ApiError(404, 'not_found');
      const account = (
        await client.query<Account>(
          `INSERT INTO users(name,email,password_hash,business_id,role) VALUES ($1,$2,$3,$4,$5) RETURNING ${accountColumns}`,
          [input.name, input.email, hash, business, input.role],
        )
      ).rows[0];
      await audit(client, user, 'account.create', account.id, account.business_id);
      return account;
    });
  } catch (error) {
    uniqueError(error);
  }
}

export async function updateAccount(request: Request, user: User, id: string) {
  const input = await body(
    request,
    z.strictObject({ name: nameSchema, enabled: z.boolean(), password: passwordSchema.optional() }),
  );
  const hash = input.password ? await hashPassword(input.password) : null;
  return transaction(async (client) => {
    await lockActor(client, user);
    const account = (
      await client.query<Account>(
        `UPDATE users SET name=$1,enabled=$2,password_hash=COALESCE($3,password_hash)
       WHERE id=$4 AND role <> 'super_admin' AND ($5::uuid IS NULL OR (business_id=$5 AND role='cashier')) RETURNING ${accountColumns}`,
        [input.name, input.enabled, hash, id, user.business_id],
      )
    ).rows[0];
    if (!account) throw new ApiError(404, 'not_found');
    if (hash || !account.enabled) await client.query('DELETE FROM sessions WHERE user_id=$1', [id]);
    await audit(client, user, 'account.update', account.id, account.business_id);
    return account;
  });
}
