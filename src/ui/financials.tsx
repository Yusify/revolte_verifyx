'use client';

import { useState } from 'react';
import { defaultFinancialRange } from '../shared/date-range';
import type { BusinessFinancials, Page } from '../shared/types';
import { useData } from './client';
import { ErrorMessage, Loading, Pager } from './common';
import { formatAzn } from './format-money';
import type { Locale, Words } from './words';

export function Financials({
  query,
  t,
  locale,
  revision,
}: {
  query: string;
  t: Words;
  locale: Locale;
  revision: number;
}) {
  const [range, setRange] = useState(defaultFinancialRange);
  const [page, setPage] = useState({ query, value: 1 });
  const currentPage = page.query === query ? page.value : 1;
  const [retry, setRetry] = useState(0);
  const params = new URLSearchParams(query);
  params.set('from', range.from);
  params.set('to', range.to);
  params.set('page', String(currentPage));
  const { data, error, loading } = useData<Page<BusinessFinancials>>(
    `analytics/financial?${params}`,
    revision + retry,
  );
  const amount = (value: string | null) =>
    value === null ? <span title={t.noRecordedBills}>—</span> : formatAzn(value, locale);
  return (
    <section className="panel" aria-labelledby="financial-title">
      <header className="panel-head">
        <div>
          <h2 id="financial-title">{t.financial}</h2>
          <p>{t.financialNote}</p>
        </div>
      </header>
      <form
        className="financial-dates"
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          setRange({ from: String(fields.get('from')), to: String(fields.get('to')) });
          setPage({ query, value: 1 });
        }}
      >
        <label>
          {t.dateFrom}
          <input name="from" type="date" defaultValue={range.from} required />
        </label>
        <label>
          {t.dateTo}
          <input name="to" type="date" defaultValue={range.to} required />
        </label>
        <button className="button secondary">{t.applyDates}</button>
      </form>
      <ErrorMessage
        error={error}
        t={t}
        retry={error === 'invalid_date_range' ? undefined : () => setRetry((n) => n + 1)}
      />
      {loading ? (
        <Loading t={t} />
      ) : (
        !error &&
        data &&
        (data.items.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">{t.business}</th>
                    <th scope="col">{t.totalBills}</th>
                    <th scope="col">{t.totalDiscount}</th>
                    <th scope="col">{t.averageBill}</th>
                    <th scope="col">{t.recordedBills}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.name}</strong>
                      </td>
                      <td className="numeric">{amount(item.total_bill_amount)}</td>
                      <td className="numeric">{amount(item.total_discount_amount)}</td>
                      <td className="numeric">{amount(item.average_bill_amount)}</td>
                      <td className="numeric">
                        {item.recorded_bills} / {item.redemptions}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager
              t={t}
              page={currentPage}
              more={data.hasMore}
              change={(value) => setPage({ query, value })}
            />
          </>
        ) : (
          <div className="empty">{t.noBusinesses}</div>
        ))
      )}
    </section>
  );
}
