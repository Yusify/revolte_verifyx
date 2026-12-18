'use client';

import { CircleCheck, ScanLine } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { Receipt } from '../shared/types';
import { formatAzn } from './format-money';
import { formatDate, type Locale, type Words } from './words';

export function ReceiptView({
  receipt,
  t,
  locale,
  newScan,
}: {
  receipt: Receipt;
  t: Words;
  locale: Locale;
  newScan: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <section className="panel customer-receipt" aria-labelledby="receipt-heading">
      <div className="receipt-mark">
        <CircleCheck size={36} aria-hidden />
      </div>
      <h1 id="receipt-heading" tabIndex={-1} ref={heading}>
        {t.applied}
      </h1>
      <p className="receipt-business">{receipt.business}</p>
      {receipt.is_test && <span className="badge neutral">{t.testBadge}</span>}
      <dl className="receipt-payable">
        <dt>{t.amountToPay}</dt>
        <dd>{formatAzn(receipt.amount_to_pay, locale)}</dd>
      </dl>
      <dl className="receipt-breakdown">
        <div>
          <dt>{t.billTotal}</dt>
          <dd>{formatAzn(receipt.bill_amount, locale)}</dd>
        </div>
        <div>
          <dt>
            {t.discountAmount} ({receipt.discount}%)
          </dt>
          <dd>{formatAzn(receipt.discount_amount, locale)}</dd>
        </div>
      </dl>
      <dl className="receipt-details">
        <div>
          <dt>{t.redeemedAt}</dt>
          <dd>
            <time dateTime={receipt.redeemed_at}>{formatDate(receipt.redeemed_at, locale)}</time>
          </dd>
        </div>
        <div>
          <dt>{t.operationRef}</dt>
          <dd>
            <code>{receipt.reference}</code>
          </dd>
        </div>
        <div>
          <dt>{t.code}</dt>
          <dd>
            <code>•••• {receipt.coupon_last4}</code>
          </dd>
        </div>
      </dl>
      <button className="button primary large" type="button" onClick={newScan}>
        <ScanLine size={20} aria-hidden />
        {t.newScan}
      </button>
    </section>
  );
}
