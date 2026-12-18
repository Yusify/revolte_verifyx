import { z } from 'zod';
import { createAccount, listAccounts, listBusinesses, saveBusiness, updateAccount } from './admin';
import { authorize, login, logout, rateLimit } from './auth';
import {
  listCoupons,
  previewCoupon,
  qrCoupon,
  redeemCoupon,
  saveCoupon,
  verifyCoupon,
} from './coupons';
import { db } from './db';
import { ApiError, errorResponse, json, parse, requireOrigin, uuidSchema } from './http';
import { analytics, financials, history } from './reporting';

const admins = ['super_admin', 'business_admin'] as const;
const superAdmin = ['super_admin'] as const;
const cashiers = ['cashier'] as const;
const filters = z.object({
  business: uuidSchema.optional(),
  mode: z.enum(['live', 'test']).default('live'),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export async function api(request: Request, path: string[]) {
  try {
    const method = request.method;
    const route = path.join('/');
    const [segment, id, action] = path;
    if (method === 'GET' && route === 'health') {
      try {
        await db().query(
          'SELECT bill_amount, discount_amount, amount_to_pay FROM redemptions LIMIT 0',
        );
      } catch {
        throw new ApiError(503, 'service_unavailable');
      }
      return json({ status: 'ok' });
    }
    if (method !== 'GET') requireOrigin(request);
    if (method === 'POST' && route === 'auth/login') return await login(request);
    if (method === 'POST' && route === 'auth/logout') return await logout(request);
    if (method === 'GET' && route === 'auth/session')
      return json({ user: await authorize(request) });

    if (route === 'businesses' && method === 'GET')
      return json({ items: await listBusinesses(await authorize(request, admins)) });
    if (route === 'businesses' && method === 'POST')
      return json(await saveBusiness(request, await authorize(request, superAdmin)), 201);
    if (segment === 'businesses' && path.length === 2 && method === 'PATCH')
      return json(
        await saveBusiness(request, await authorize(request, superAdmin), parse(uuidSchema, id)),
      );

    if (route === 'accounts' && method === 'GET')
      return json({ items: await listAccounts(await authorize(request, admins)) });
    if (route === 'accounts' && method === 'POST') {
      const user = await authorize(request, admins);
      await rateLimit(`account:create:${user.id}`, 20, 60);
      return json(await createAccount(request, user), 201);
    }
    if (segment === 'accounts' && path.length === 2 && method === 'PATCH') {
      const user = await authorize(request, admins);
      await rateLimit(`account:update:${user.id}`, 20, 60);
      return json(await updateAccount(request, user, parse(uuidSchema, id)));
    }

    if (route === 'coupons/verify' && method === 'POST') {
      const user = await authorize(request, cashiers);
      await rateLimit(`coupon:verify:${user.id}`, 90, 60);
      return json(await verifyCoupon(request, user));
    }
    if (route === 'coupons/preview' && method === 'POST') {
      const user = await authorize(request, cashiers);
      await rateLimit(`coupon:preview:${user.id}`, 90, 60);
      return json(await previewCoupon(request, user));
    }
    if (route === 'coupons/redeem' && method === 'POST') {
      const user = await authorize(request, cashiers);
      await rateLimit(`coupon:redeem:${user.id}`, 60, 60);
      return json(await redeemCoupon(request, user), 201);
    }
    if (route === 'coupons' && method === 'POST')
      return json(await saveCoupon(request, await authorize(request, superAdmin)), 201);
    if (segment === 'coupons' && path.length === 2 && method === 'PATCH')
      return json(
        await saveCoupon(request, await authorize(request, superAdmin), parse(uuidSchema, id)),
      );
    if (segment === 'coupons' && path.length === 3 && action === 'qr' && method === 'POST')
      return json(await qrCoupon(await authorize(request, admins), parse(uuidSchema, id)));

    if (
      method === 'GET' &&
      ['coupons', 'analytics', 'analytics/financial', 'redemptions'].includes(route)
    ) {
      const user = await authorize(request, route === 'redemptions' ? undefined : admins);
      const params = new URL(request.url).searchParams;
      const query = parse(filters, Object.fromEntries(params));
      if (user.business_id && query.business && query.business !== user.business_id)
        throw new ApiError(403, 'forbidden');
      const business = query.business ?? null;
      const test = query.mode === 'test';
      if (route === 'coupons') return json(await listCoupons(user, business, test, query.page));
      if (route === 'analytics') return json(await analytics(user, business, test));
      if (route === 'analytics/financial')
        return json(await financials(user, business, test, query.page, params));
      return json(
        await history(
          user,
          business,
          user.role === 'cashier' && !params.has('mode') ? null : test,
          query.page,
        ),
      );
    }
    throw new ApiError(404, 'not_found');
  } catch (error) {
    return errorResponse(error);
  }
}
