import { z } from 'zod';
import { couponPattern, normalizeCoupon } from '../shared/coupon-input';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public retryAfter?: number,
  ) {
    super(code);
  }
}

export function json(value: unknown, status = 200, headers?: HeadersInit) {
  const result = new Headers(headers);
  result.set('Cache-Control', 'no-store');
  return Response.json(value, { status, headers: result });
}

export function errorResponse(error: unknown) {
  if (error instanceof ApiError) {
    return json(
      { error: error.code },
      error.status,
      error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : undefined,
    );
  }
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  if (typeof code === 'string' && /^[A-Z0-9_]{2,30}$/.test(code))
    console.error('VerifyX request failed:', code);
  else console.error('VerifyX request failed');
  return json({ error: 'server_error' }, 500);
}

export function origin() {
  const configured = process.env.APP_ORIGIN;
  if (!configured) throw new ApiError(503, 'service_unavailable');
  const parsed = new URL(configured);
  if (
    parsed.origin !== configured ||
    (parsed.protocol !== 'https:' &&
      !(
        parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
      ))
  ) {
    throw new ApiError(503, 'service_unavailable');
  }
  return parsed;
}

export function requireOrigin(request: Request) {
  if (request.headers.get('origin') !== origin().origin) throw new ApiError(403, 'forbidden');
}

export async function body<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
  )
    throw new ApiError(415, 'invalid_input');
  const limit = 8192;
  if (Number(request.headers.get('content-length')) > limit)
    throw new ApiError(413, 'invalid_input');
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, 'invalid_input');
  let value: unknown;
  try {
    let size = 0;
    let raw = '';
    const decoder = new TextDecoder('utf-8', { fatal: true });
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new ApiError(413, 'invalid_input');
      }
      raw += decoder.decode(next.value, { stream: true });
    }
    value = JSON.parse(raw + decoder.decode());
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, 'invalid_input');
  } finally {
    reader.releaseLock();
  }
  return parse(schema, value);
}

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, 'invalid_input');
  return result.data;
}

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const nameSchema = z.string().trim().min(2).max(100);
export const passwordSchema = z.string().min(12).max(128);
export const uuidSchema = z.uuid();
export const codeSchema = z
  .string()
  .max(64)
  .transform((value) => normalizeCoupon(value) ?? '')
  .pipe(z.string().regex(couponPattern));

export function uniqueError(error: unknown): never {
  if (error && typeof error === 'object' && 'code' in error && error.code === '23505')
    throw new ApiError(409, 'duplicate');
  throw error;
}
