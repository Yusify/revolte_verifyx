# VerifyX API v1

Base path: `/api/v1`. All API responses are JSON and opt out of HTTP caching. Clients must send the session cookie for protected endpoints. Externally terminated HTTPS still requires the exact public URL in `APP_ORIGIN`; all POST and PATCH requests must send that origin. Send `Content-Type: application/json` on requests with bodies. Maximum JSON body size is 8 KiB.

| Method | Endpoint               | Roles                              | Behavior                                                                                                                                                                                                                           |
| ------ | ---------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/health`              | Public                             | `200 {"status":"ok"}` when PostgreSQL and the current redemptions schema are reachable; otherwise 503.                                                                                                                             |
| POST   | `/auth/login`          | Public                             | Body `{email,password}`; returns `{user}` and sets an opaque eight-hour session cookie.                                                                                                                                            |
| GET    | `/auth/session`        | Any authenticated                  | Returns `{user}` with the current identity and business assignment.                                                                                                                                                                |
| POST   | `/auth/logout`         | Any                                | Revokes the supplied session and clears the cookie.                                                                                                                                                                                |
| GET    | `/businesses`          | Super admin, business admin        | `{items}` with business IDs, names, and enabled state. A business admin only sees their business.                                                                                                                                  |
| POST   | `/businesses`          | Super admin                        | Create using `{name,enabled?}`; returns the business with status 201.                                                                                                                                                              |
| PATCH  | `/businesses/:id`      | Super admin                        | Set `{name,enabled}`. Disabling the business revokes its sessions.                                                                                                                                                                 |
| GET    | `/accounts`            | Super admin, business admin        | `{items}` with the scoped roster. A business admin sees only their assigned cashiers.                                                                                                                                              |
| POST   | `/accounts`            | Super admin, business admin        | Body `{name,email,password,role,businessId?}`. A super admin must supply `businessId` and can create `business_admin` or `cashier`; a business admin creates `cashier` in their own business. Returns the account with status 201. |
| PATCH  | `/accounts/:id`        | Super admin, business admin        | Body `{name,enabled,password?}`. Password changes and disabling revoke existing sessions. Role and business assignment are not changed.                                                                                            |
| GET    | `/coupons`             | Super admin, business admin        | Returns `{items,hasMore}`. Does not return raw codes. Supports reporting parameters below.                                                                                                                                         |
| POST   | `/coupons`             | Super admin                        | Body `{businessId,discount,expiresAt,isTest?}`. Returns `{id}` with status 201. `isTest` defaults to `true`.                                                                                                                       |
| PATCH  | `/coupons/:id`         | Super admin                        | Body `{discount,expiresAt}`. Changes only coupons not already redeemed; an expired coupon can be extended.                                                                                                                         |
| POST   | `/coupons/:id/qr`      | Super admin, scoped business admin | Returns `{code,image}` with a PNG data URL. Audits access and sends `Cache-Control: no-store`. Treat this response as sensitive.                                                                                                   |
| POST   | `/coupons/verify`      | Cashier                            | Body `{code}`. Returns `{business,discount,status,is_test,expires_at}`; `status` is `active`, `redeemed` or `expired`. Lookup never redeems.                                                                                       |
| POST   | `/coupons/preview`     | Cashier                            | Body `{code,discount,expiresAt,billAmount}`. Returns `{discount,bill_amount,discount_amount,amount_to_pay}`. The coupon is not redeemed.                                                                                           |
| POST   | `/coupons/redeem`      | Cashier                            | Same body as preview. On explicit confirmation, returns the customer receipt with 201. Stores calculated amounts with the redemption and audit record.                                                                             |
| GET    | `/analytics`           | Super admin, business admin        | Counts by status, 7 UTC daily totals, and the top 20 ranked businesses.                                                                                                                                                            |
| GET    | `/analytics/financial` | Super admin, business admin        | Paginated bill totals, discount totals, and average bills by business for a UTC date range. Returns `{items,hasMore,from,to}`.                                                                                                     |
| GET    | `/redemptions`         | Any authenticated                  | Returns `{items,hasMore}`. Cashier scope is their own prior confirmations.                                                                                                                                                         |

`discount` is an integer from 1 to 100. Write timestamps are ISO 8601 with a timezone offset, e.g. `2030-06-10T17:00:00Z`; responses serialize as UTC. Coupon payloads are opaque VerifyX codes (`VX-` followed by 24 hexadecimal digits) and are normalized for surrounding whitespace and case. Do not share a live coupon code except with its intended recipient.

### Cashier example

```http
POST /api/v1/coupons/verify
Origin: https://coupons.your-domain.example
Content-Type: application/json

{"code":"VX-0123456789ABCDEF01234567"}
```

Enter a bill and request a preview with the verified offer:

```http
POST /api/v1/coupons/preview
Origin: https://coupons.your-domain.example
Content-Type: application/json

{"code":"VX-0123456789ABCDEF01234567","discount":10,"expiresAt":"2030-06-10T17:00:00.000Z","billAmount":"1.05"}
```

This returns `{"discount":10,"bill_amount":105,"discount_amount":11,"amount_to_pay":94}` and does not consume the coupon. The server accepts a **decimal string** with a decimal point, up to two fractional digits, and a value from `0.01` to `1000000.00` AZN. It rejects JSON numbers, signs, and notation such as `1e2`. The UI accepts a decimal comma and converts it to a point before sending. Amounts in responses and storage are in integer qəpik. Calculate the discount as `(bill_amount × discount + 50) div 100`, rounding half up; subtract it once from `bill_amount` to obtain `amount_to_pay`.

After explicit confirmation, send the same payload to the redemption endpoint:

```http
POST /api/v1/coupons/redeem
Origin: https://coupons.your-domain.example
Content-Type: application/json

{"code":"VX-0123456789ABCDEF01234567","discount":10,"expiresAt":"2030-06-10T17:00:00.000Z","billAmount":"1.05"}
```

The receipt returns the four preview fields plus `business`, `is_test`, `redeemed_at`, `reference`, and `coupon_last4`. `reference` is a six-character display code, not a unique lookup key. The response contains no raw coupon code, cashier identity, or full internal ID. The example omits the session cookie. Only one confirmation may succeed. If a response is lost, look up the coupon again; `redeemed` or `already_redeemed` means no second record was created. A change to discount or expiry yields `coupon_changed`; re-verify and ask for confirmation again.

### Reporting parameters

- `business`: optional UUID for super admins; tenant users cannot query another business.
- `mode`: `live` (default) or `test`. Cashiers see their own live and test redemptions when `mode` is omitted; test records are marked.
- `page`: 1-based integer, max 1000, for coupon, redemption, and financial lists. Pages contain up to 25 rows, or 10 for cashier history. Use `hasMore` to continue.
- `from`, `to` (`/analytics/financial` only): inclusive UTC dates (`YYYY-MM-DD`) for `redeemed_at`. Supply both dates or omit both for the last 30 days including today. A range may span up to 366 calendar days.

Each financial row includes business `id` and `name`, `redemptions`, `recorded_bills`, and `total_bill_amount`, `total_discount_amount`, `average_bill_amount`. Those money fields are decimal strings of integer qəpik (or `null` when no bill amounts were recorded). Average bill divides the bill total by `recorded_bills` and rounds half up to a qəpik. Legacy redemptions without bills count toward `redemptions` but not the amounts. Live queries exclude test coupons; test queries include only test coupons.

### Errors and limits

Errors use `{ "error": "<code>" }`. Common errors: 400 `invalid_input`, `invalid_bill`, `invalid_date_range`, or `invalid_expiration`; 401 `unauthenticated` or `invalid_credentials`; 403 `forbidden`; 404 `not_found` or `coupon_not_found` (including another business’s coupon); 409 `duplicate`, `expired`, `already_redeemed`, or `coupon_changed`; 429 `rate_limited`; 500 `server_error`; 503 `service_unavailable`. JSON size and content-type violations use 413 and 415 with `invalid_input`.

PostgreSQL tracks rolling fixed-window counters by action. Login has a global limit of 120 requests per minute plus 8 per normalized account per five minutes. Authenticated requests have a shared limit of 240 per account per minute, with stricter limits for verification and bill preview (90 each), redemption (60), and account creation/update (20 each). A 429 response includes a `Retry-After` value in seconds. Durable audit records contain actions, internal IDs, and timestamps, not passwords, session tokens, or coupon codes.
