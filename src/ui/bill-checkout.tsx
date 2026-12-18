'use client';

import { Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { BillPreview } from '../shared/types';
import { apiCall, errorCode } from './client';
import { ErrorMessage } from './common';
import { formatAzn } from './format-money';
import type { Locale, Words } from './words';

export const checkoutConflicts = [
  'already_redeemed',
  'expired',
  'coupon_changed',
  'coupon_not_found',
];

export function BillCheckout({
  code,
  discount,
  expiresAt,
  t,
  locale,
  redeeming,
  onStale,
  onConfirm,
}: {
  code: string;
  discount: number;
  expiresAt: string;
  t: Words;
  locale: Locale;
  redeeming: boolean;
  onStale: (code: string) => void;
  onConfirm: (billAmount: string) => void;
}) {
  const [input, setInput] = useState('');
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ input: string; value?: BillPreview; error?: string }>();
  const field = useRef<HTMLInputElement>(null);
  const billAmount = input.trim().replace(',', '.');
  const current = result?.input === input ? result : undefined;
  useEffect(() => {
    field.current?.focus();
  }, []);
  useEffect(() => {
    if (!billAmount) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      apiCall<BillPreview>(
        'coupons/preview',
        'POST',
        { code, discount, expiresAt, billAmount },
        controller.signal,
      )
        .then((value) => {
          if (!controller.signal.aborted) setResult({ input, value });
        })
        .catch((reason) => {
          if (controller.signal.aborted) return;
          const error = errorCode(reason);
          if (checkoutConflicts.includes(error)) onStale(error);
          else setResult({ input, error });
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [billAmount, code, discount, expiresAt, input, onStale, retry]);

  return (
    <form
      className="bill-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (current?.value && !redeeming) onConfirm(billAmount);
      }}
    >
      <label>
        {t.billTotal} (AZN)
        <input
          ref={field}
          name="bill"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={input}
          maxLength={12}
          disabled={redeeming}
          aria-describedby="bill-hint"
          aria-invalid={current?.error === 'invalid_bill' || undefined}
          onChange={(event) => {
            setInput(event.target.value);
            setResult(undefined);
          }}
        />
      </label>
      <p id="bill-hint">{t.billHint}</p>
      {billAmount && !current && <p role="status">{t.calculating}</p>}
      <ErrorMessage
        t={t}
        error={current?.error}
        retry={
          current?.error && current.error !== 'invalid_bill'
            ? () => {
                setResult(undefined);
                setRetry((n) => n + 1);
              }
            : undefined
        }
      />
      {current?.value && (
        <dl className="bill-preview" aria-live="polite">
          <div>
            <dt>{t.billTotal}</dt>
            <dd>{formatAzn(current.value.bill_amount, locale)}</dd>
          </div>
          <div>
            <dt>
              {t.discountAmount} ({current.value.discount}%)
            </dt>
            <dd>{formatAzn(current.value.discount_amount, locale)}</dd>
          </div>
          <div>
            <dt>{t.amountToPay}</dt>
            <dd>{formatAzn(current.value.amount_to_pay, locale)}</dd>
          </div>
        </dl>
      )}
      <button className="button primary large" disabled={!current?.value || redeeming}>
        <Check size={19} aria-hidden />
        {redeeming ? t.saving : t.confirmation}
      </button>
    </form>
  );
}
