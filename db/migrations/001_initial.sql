CREATE TYPE account_role AS ENUM ('super_admin', 'business_admin', 'cashier');

CREATE TABLE businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
  password_hash text NOT NULL,
  role account_role NOT NULL,
  business_id uuid REFERENCES businesses(id),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'super_admin') = (business_id IS NULL)),
  UNIQUE (id, business_id, role)
);
CREATE INDEX users_business_role_idx ON users(business_id, role);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE INDEX sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^VX-[A-F0-9]{24}$'),
  business_id uuid NOT NULL REFERENCES businesses(id),
  discount smallint NOT NULL CHECK (discount BETWEEN 1 AND 100),
  is_test boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
  UNIQUE (id, business_id)
);
CREATE INDEX coupons_business_created_idx ON coupons(business_id, created_at DESC, id DESC);
CREATE INDEX coupons_created_idx ON coupons(created_at DESC, id DESC);

CREATE TABLE redemptions (
  coupon_id uuid PRIMARY KEY,
  business_id uuid NOT NULL,
  cashier_id uuid NOT NULL,
  cashier_role account_role NOT NULL DEFAULT 'cashier' CHECK (cashier_role = 'cashier'),
  discount smallint NOT NULL CHECK (discount BETWEEN 1 AND 100),
  redeemed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (coupon_id, business_id) REFERENCES coupons(id, business_id),
  FOREIGN KEY (cashier_id, business_id, cashier_role) REFERENCES users(id, business_id, role)
);
CREATE INDEX redemption_date_idx ON redemptions(redeemed_at DESC, coupon_id DESC);
CREATE INDEX redemption_business_date_idx ON redemptions(business_id, redeemed_at DESC, coupon_id DESC);
CREATE INDEX redemption_cashier_date_idx ON redemptions(cashier_id, redeemed_at DESC, coupon_id DESC);

CREATE TABLE audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES users(id),
  business_id uuid REFERENCES businesses(id),
  action text NOT NULL,
  target_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX audit_business_date_idx ON audit_events(business_id, occurred_at DESC);

CREATE TABLE rate_limits (
  key text PRIMARY KEY,
  count integer NOT NULL CHECK (count > 0),
  expires_at timestamptz NOT NULL
);
CREATE INDEX rate_limits_expiry_idx ON rate_limits(expires_at);
