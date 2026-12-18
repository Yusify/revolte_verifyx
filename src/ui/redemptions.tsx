'use client';

import { History } from 'lucide-react';
import type { Page, Redemption } from '../shared/types';
import { useData } from './client';
import { ErrorMessage, Loading, Pager } from './common';
import { formatDate, type Locale, type Words } from './words';

export function Redemptions({
  path,
  t,
  locale,
  revision = 0,
  page,
  onPage,
  preview,
  onView,
}: {
  path: string;
  t: Words;
  locale: Locale;
  revision?: number;
  page?: number;
  onPage?: (value: number) => void;
  preview?: boolean;
  onView?: () => void;
}) {
  const state = useData<Page<Redemption>>(path, revision);
  const rows = preview ? state.data?.items.slice(0, 5) : state.data?.items;
  return (
    <section className="panel">
      {(preview || !onPage) && (
        <header className="panel-head">
          <div>
            <h2>{t.recent}</h2>
            <p>{t.recentNote}</p>
          </div>
          {onView && (
            <button className="button secondary small" onClick={onView}>
              {t.seeAll}
            </button>
          )}
        </header>
      )}
      <ErrorMessage error={state.error} t={t} />
      {state.loading && !rows && <Loading t={t} />}
      {!state.error &&
        rows &&
        (rows.length ? (
          <div className="table-scroll" aria-busy={state.loading}>
            <table>
              <thead>
                <tr>
                  <th scope="col">{t.business}</th>
                  <th scope="col">{t.cashier}</th>
                  <th scope="col">{t.discount}</th>
                  <th scope="col">{t.status}</th>
                  <th scope="col">{t.redeemedAt}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.coupon_id}>
                    <td>
                      <strong>{row.business}</strong>
                      {row.is_test && <span className="badge neutral ml-2">{t.testBadge}</span>}
                    </td>
                    <td>{row.cashier}</td>
                    <td className="numeric">{row.discount}%</td>
                    <td>
                      <span className="badge redeemed">{t.redeemed}</span>
                    </td>
                    <td>{formatDate(row.redeemed_at, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <History size={22} aria-hidden />
            {t.noRecords}
          </div>
        ))}
      {onPage && page && state.data && !state.error && (
        <Pager t={t} page={page} more={state.data.hasMore} change={onPage} />
      )}
    </section>
  );
}
