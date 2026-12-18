import { randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import type { Role, User } from '../shared/types';
import { db, transaction } from './db';
import { ApiError, body, emailSchema, json, origin } from './http';
import { digest, matchesPassword } from './password';

const sessionAge = 8 * 60 * 60;
const userColumns = 'u.id, u.name, u.email, u.role, u.business_id, b.name AS business_name';

function token(request: Request) {
  const name = origin().protocol === 'https:' ? '__Host-verifyx' : 'verifyx';
  return request.headers
    .get('cookie')
    ?.split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

function cookie(value: string, seconds: number) {
  const secure = origin().protocol === 'https:';
  const preview = process.env.VERIFYX_PREVIEW === '1' && secure;
  return `${secure ? '__Host-' : ''}verifyx=${value}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=${preview ? 'None' : 'Lax'}${secure ? '; Secure' : ''}${preview ? '; Partitioned' : ''}`;
}

export async function authorize(request: Request, roles?: readonly Role[]) {
  const value = token(request);
  if (!value || !/^[a-f0-9]{64}$/.test(value)) throw new ApiError(401, 'unauthenticated');
  const user = (
    await db().query<User>(
      `SELECT ${userColumns} FROM sessions s JOIN users u ON s.user_id=u.id LEFT JOIN businesses b ON u.business_id=b.id
    WHERE s.token_hash=$1 AND s.expires_at > clock_timestamp() AND u.enabled AND (u.business_id IS NULL OR b.enabled)`,
      [digest(value)],
    )
  ).rows[0];
  if (!user) throw new ApiError(401, 'unauthenticated');
  if (roles && !roles.includes(user.role)) throw new ApiError(403, 'forbidden');
  await rateLimit(`api:${user.id}`, 240, 60);
  return user;
}

export async function rateLimit(key: string, limit: number, seconds: number) {
  const result = await db().query<{ count: number; retry: number }>(
    `INSERT INTO rate_limits(key,count,expires_at) VALUES ($1,1,clock_timestamp()+($2::int * interval '1 second'))
    ON CONFLICT (key) DO UPDATE SET count=CASE WHEN rate_limits.expires_at <= clock_timestamp() THEN 1 ELSE LEAST(rate_limits.count+1,$3::int+1) END,
    expires_at=CASE WHEN rate_limits.expires_at <= clock_timestamp() THEN clock_timestamp()+($2::int * interval '1 second') ELSE rate_limits.expires_at END
    RETURNING count, GREATEST(1,ceil(extract(epoch FROM expires_at-clock_timestamp()))::int) AS retry`,
    [key, seconds, limit],
  );
  if (result.rows[0].count > limit) throw new ApiError(429, 'rate_limited', result.rows[0].retry);
}

export async function audit(
  client: PoolClient,
  actor: User,
  action: string,
  targetId: string,
  businessId = actor.business_id,
) {
  await client.query(
    'INSERT INTO audit_events(actor_id,business_id,action,target_id) VALUES ($1,$2,$3,$4)',
    [actor.id, businessId, action, targetId],
  );
}

export async function login(request: Request) {
  await rateLimit('login:global', 120, 60);
  const input = await body(
    request,
    z.strictObject({ email: emailSchema, password: z.string().min(1).max(128) }),
  );
  await rateLimit(`login:account:${digest(input.email)}`, 8, 300);
  const result = (
    await db().query<User & { password_hash: string }>(
      `SELECT ${userColumns}, u.password_hash FROM users u LEFT JOIN businesses b ON u.business_id=b.id
    WHERE u.email=$1 AND u.enabled AND (u.business_id IS NULL OR b.enabled)`,
      [input.email],
    )
  ).rows[0];
  if (!(await matchesPassword(input.password, result?.password_hash)) || !result)
    throw new ApiError(401, 'invalid_credentials');
  const { id, name, role, email, business_id, business_name } = result;
  const user = { id, name, role, email, business_id, business_name };
  const value = randomBytes(32).toString('hex');
  const previous = token(request);
  await transaction(async (client) => {
    await lockActor(client, user);
    const current = (
      await client.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id=$1', [
        id,
      ])
    ).rows[0];
    if (current.password_hash !== result.password_hash)
      throw new ApiError(401, 'invalid_credentials');
    if (previous && /^[a-f0-9]{64}$/.test(previous))
      await client.query('DELETE FROM sessions WHERE token_hash=$1', [digest(previous)]);
    await client.query(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,clock_timestamp()+($3::int * interval '1 second'))",
      [digest(value), id, sessionAge],
    );
    await audit(client, user, 'session.login', id);
  });
  return json({ user }, 200, { 'Set-Cookie': cookie(value, sessionAge) });
}

export async function logout(request: Request) {
  const value = token(request);
  if (value && /^[a-f0-9]{64}$/.test(value))
    await db().query('DELETE FROM sessions WHERE token_hash=$1', [digest(value)]);
  return json({ user: null }, 200, { 'Set-Cookie': cookie('', 0) });
}

export async function lockActor(client: PoolClient, user: User) {
  if (user.business_id) {
    const business = await client.query(
      'SELECT id FROM businesses WHERE id=$1 AND enabled FOR SHARE',
      [user.business_id],
    );
    if (!business.rowCount) throw new ApiError(403, 'forbidden');
  }
  const account = await client.query('SELECT id FROM users WHERE id=$1 AND enabled FOR SHARE', [
    user.id,
  ]);
  if (!account.rowCount) throw new ApiError(403, 'forbidden');
}
