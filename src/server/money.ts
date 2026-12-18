import type { BillAmounts } from '../shared/types';
import { ApiError } from './http';

export function parseBillAmount(input: unknown): bigint {
  const match = typeof input === 'string' && /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(input);
  if (!match || match[0] !== input) throw new ApiError(400, 'invalid_bill');
  const amount = BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
  if (amount < 1n || amount > 100_000_000n) throw new ApiError(400, 'invalid_bill');
  return amount;
}

export function calculateBill(bill: bigint, percent: number): BillAmounts {
  const discount = (bill * BigInt(percent) + 50n) / 100n;
  return {
    bill_amount: Number(bill),
    discount_amount: Number(discount),
    amount_to_pay: Number(bill - discount),
  };
}
