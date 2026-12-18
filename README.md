# VerifyX

VerifyX is a standalone, bilingual QR coupon platform. It runs as a Next.js application with a Node.js API and PostgreSQL. There is no external service or platform dependency for authentication, verification, QR processing, or reporting.

## Run locally

Requirements: Node.js 22.13 or newer, npm, and PostgreSQL 14 or newer. Create an empty `verifyx` database and a dedicated database user with permission to create its schema. Configure PostgreSQL separately; VerifyX does not start it in production.

```sh
npm ci
cp .env.example .env
```

Edit `.env` with your local `DATABASE_URL`, `APP_ORIGIN=http://localhost:3000`, and a private first-admin email and password. Use at least 12 characters for passwords. Then run:

```sh
npm run db:migrate
npm run db:bootstrap
npm run dev
```

Open `http://localhost:3000` and sign in as the initial super admin. Remove `BOOTSTRAP_PASSWORD` from `.env` once the account has been created. The bootstrap command never overwrites an existing super admin.

### Try the cashier workflow

1. Add a business, a business administrator, and two cashier accounts. In **Coupons**, generate a coupon. Leave **Test coupons** checked to keep it out of live reports.
2. Open the coupon’s **View QR** action. Use the QR image or copy the coupon code for testing.
3. Sign in as an assigned cashier in a separate browser profile. Scan with a camera, select **USB scanner** and focus the field, or enter the code under **Manual entry**. Keyboard-mode USB scanners should be configured to send Enter after the code.
4. Enter the bill total in AZN (0.01–1,000,000.00, up to two decimals). VerifyX calculates the discount and amount to pay on the server as you type. The coupon remains active until you press **Confirm redemption**.
5. Show the customer **Discount applied**, including the amount to pay, operation reference, and masked coupon code. Select **New scan** to return to the scanner. Scanning the redeemed coupon again should show **Redeemed** and no confirmation button.

VerifyX stores money as integer qəpik. It rounds the discount half up to the nearest qəpik (for example, 10% off 1.05 AZN gives a 0.11 AZN discount), then subtracts the rounded discount from the bill. The amount to pay in that example is 0.94 AZN.

Under **Overview → Bill and discount totals**, select the UTC date range to see total bills, total discounts, and average bill per business. The date range defaults to the last 30 calendar days. Use the live/test filter to separate test coupons. Historical redemptions made before bill entry stay in the history but are omitted from amount calculations; the recorded-bills column shows the coverage.

Camera scanning uses `getUserMedia` and requires a secure context (HTTPS or localhost). If a browser or iframe blocks access, open VerifyX in its own tab or use USB/manual entry. To try a phone, serve the app over HTTPS and set `APP_ORIGIN` to that exact origin.

### Synthetic demo data

On a separate local demo database, set a private `DEMO_PASSWORD` in `.env` and run `npm run db:demo` after migration. The command is repeatable without duplicating demo data and refuses `NODE_ENV=production`. It creates three fictional businesses with active, expired, redeemed, and test coupons. The passwords of any existing accounts are not changed.

- `admin.caspian@example.test` / `cashier.caspian@example.test`
- `admin.oldcity@example.test` / `cashier.oldcity@example.test`
- `admin.crescent@example.test` / `cashier.crescent@example.test`

All demo accounts use your chosen `DEMO_PASSWORD`. Use the separately bootstrapped administrator to browse all businesses and open their test QR codes.

## Deploy independently

1. Provision PostgreSQL on a private network. Use a dedicated database role, restrict network access, and enable TLS with verification if connecting across a network. Back up the database before updating a deployment; test restores regularly. Protect backups since they contain coupon credentials and password hashes.
2. Set `DATABASE_URL` and `APP_ORIGIN=https://coupons.your-domain.example` as environment variables. `APP_ORIGIN` must match the public origin exactly, without a trailing slash. Run `npm ci`, `npm run db:migrate`, and `npm run build`. Migrations are forward-only and checksum-checked; use a known-good backup or a forward repair to recover from an incompatible schema change.
3. Supply `BOOTSTRAP_EMAIL` and `BOOTSTRAP_PASSWORD` for the one-time `npm run db:bootstrap` command. Remove the bootstrap variables from the service environment afterward. Do not run demo seeding on a production database.
4. Start with `PORT=3000 npm start` behind an HTTPS reverse proxy. Keep the app port private, forward the public hostname, and use `/api/v1/health` for readiness. Set cookie-, body-, and log-handling at your proxy so request bodies and `Cookie`/`Set-Cookie` headers are never recorded. For internet deployments, add edge rate limiting in addition to VerifyX’s database-backed limits.
5. Schedule `npm run db:prune` to remove expired rate-limit buckets and session records. Restrict access to `audit_events`; retain audit history per your organization’s policy.

No Revolte tooling is needed. The optional Preview tab uses a separate synthetic database and a random password stored in the sandbox’s private `.revolte/verifyx-private/password` file. Its super-admin username is `preview-admin@example.test`. If camera permissions are blocked by an embedded preview, use the top-level preview URL.

When upgrading an existing install, apply `002_redemption_amounts.sql` through `npm run db:migrate` **before** starting the new app. Pause confirmations while switching versions to prevent the old app from creating amount-less rows. The migration takes a table lock to add and validate the new constraints and index; rehearse it on a representative copy before updating a busy deployment. If you roll back the application, keep the migration and recorded amounts, and pause confirmations until a compatible version is running.

### Source and ownership

All application logic, migrations, tests, and the lockfile are in the repository. Save the changes in your own Git repository and push that repository to GitHub if desired. Once committed, generate a complete source ZIP locally with `git archive --format=zip --output=verifyx-source.zip HEAD`. This excludes ignored credentials and generated build output. The archive contains the same source needed to install and deploy independently.

## Developer checks

```sh
npm run format:check
npm run lint
npm run typecheck
npm run build
npm audit
```

Create a **fresh disposable** PostgreSQL database with a name beginning `verifyx_test_`. Supply `TEST_DATABASE_URL` inline or export it in your shell and run `npm test`. The suite refuses a database that already has tables in the public schema, rehearses an upgrade with historical data, and uses real independent PostgreSQL connections to verify concurrent redemption. Tests cover the server calculation, customer receipt markup, input adapters, and synthetic QR decoding; a physical USB scanner and camera still need device testing.

## Code map

- `src/app`: Next.js screens, global styles, and Node API route adapter.
- `src/server`: authentication, scoped administration, coupons, reporting, and PostgreSQL access.
- `src/shared` and `src/ui`: input normalization, UI types, bilingual interface, and scanner integration.
- `db/migrations` and `scripts`: schema, bootstrap, demo seeding, and optional preview setup.
- [API reference](docs/api.md): endpoints, request examples, permissions, and errors.
