import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { calculateBill, parseBillAmount } from '../src/server/money';
import type { Receipt } from '../src/shared/types';
import { formatAzn } from '../src/ui/format-money';
import { ReceiptView } from '../src/ui/receipt';
import { words } from '../src/ui/words';

test('discount uses exact half-up rounding in qəpik and payable is the remainder', () => {
  assert.deepEqual(calculateBill(parseBillAmount('1.05'), 10), {
    bill_amount: 105,
    discount_amount: 11,
    amount_to_pay: 94,
  });
  assert.equal(calculateBill(parseBillAmount('0.01'), 49).discount_amount, 0);
  assert.equal(calculateBill(parseBillAmount('0.01'), 50).discount_amount, 1);
  assert.equal(calculateBill(parseBillAmount('1000000.00'), 100).amount_to_pay, 0);
  assert.equal(parseBillAmount('23.5'), 2350n);
  assert.equal(parseBillAmount('23'), 2300n);
});

test('bill parsing rejects zero, negative, over-limit, fractional precision, and non-canonical inputs', () => {
  for (const input of [
    '0',
    '0.00',
    '-0.01',
    '1.001',
    '1000000.01',
    '12345678',
    '1e2',
    '0,01',
    '0.01\n',
    0.01,
    undefined,
  ]) {
    assert.throws(() => parseBillAmount(input), { message: 'invalid_bill' });
  }
});

test('customer receipt displays server amounts, both languages, and only the masked coupon suffix', () => {
  const fullCoupon = 'VX-0123456789ABCDEF0123ABCD';
  const receipt: Receipt = {
    business: 'Caspian Coffee',
    discount: 10,
    bill_amount: 105,
    discount_amount: 11,
    amount_to_pay: 94,
    is_test: true,
    redeemed_at: '2026-02-06T13:10:00.000Z',
    reference: '5601CD',
    coupon_last4: fullCoupon.slice(-4),
  };
  const privateFields = {
    code: fullCoupon,
    cashier: 'Private Cashier',
    id: 'private-internal-redemption-id',
  };
  for (const locale of ['en', 'az'] as const) {
    const t = words[locale];
    const html = renderToStaticMarkup(
      createElement(ReceiptView, {
        receipt: { ...receipt, ...privateFields },
        t,
        locale,
        newScan: () => {},
      }),
    );
    for (const value of [
      t.applied,
      t.amountToPay,
      t.newScan,
      t.testBadge,
      'Caspian Coffee',
      '10%',
      '5601CD',
      '•••• ABCD',
      '2026-02-06T13:10:00.000Z',
      formatAzn(105, locale),
      formatAzn(11, locale),
      formatAzn(94, locale),
    ])
      assert.ok(html.includes(value), value);
    for (const value of Object.values(privateFields)) assert.ok(!html.includes(value), value);
    assert.ok(!html.includes('<input'));
  }
  assert.match(formatAzn('900719925474099301', 'en'), /9,007,199,254,740,993\.01/);
});
