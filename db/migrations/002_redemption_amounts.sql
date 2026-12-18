SET LOCAL lock_timeout = '3s';

ALTER TABLE redemptions
  ADD COLUMN id uuid UNIQUE,
  ADD COLUMN bill_amount integer,
  ADD COLUMN discount_amount integer,
  ADD COLUMN amount_to_pay integer,
  ADD CONSTRAINT redemptions_amounts_check CHECK (
    (id IS NULL AND bill_amount IS NULL AND discount_amount IS NULL AND amount_to_pay IS NULL)
    OR (
      id IS NOT NULL AND bill_amount IS NOT NULL AND discount_amount IS NOT NULL AND amount_to_pay IS NOT NULL
      AND bill_amount BETWEEN 1 AND 100000000
      AND discount_amount = (bill_amount::bigint * discount + 50) / 100
      AND amount_to_pay = bill_amount - discount_amount
    )
  );
