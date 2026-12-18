'use client';

import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  CalendarDays,
  CircleCheck,
  Clock4,
  Ticket,
} from 'lucide-react';
import { useState } from 'react';
import type { Analytics } from '../shared/types';
import { useData } from './client';
import { ErrorMessage, Loading } from './common';
import { Financials } from './financials';
import { Redemptions } from './redemptions';
import type { Locale, Words } from './words';

const stats = [
  { kind: 'total', note: 'totalNote', Icon: Ticket },
  { kind: 'active', note: 'activeNote', Icon: Activity },
  { kind: 'redeemed', note: 'redeemedNote', Icon: CircleCheck },
  { kind: 'expired', note: 'expiredNote', Icon: Clock4 },
] as const;

function DailyChart({ days, t, locale }: { days: Analytics['daily']; t: Words; locale: Locale }) {
  const [point, setPoint] = useState<number>();
  const max = Math.max(1, ...days.map((day) => day.count));
  const step = Math.max(1, Math.ceil(max / 4));
  const scale = step * 4;
  const coords = days.map((day, index) => [index * 100, 144 - (day.count * 144) / scale]);
  const line = coords.map(([x, y]) => `${x},${y}`).join(' ');
  const displayDay = (day: string, long = false) =>
    new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      ...(long ? { dateStyle: 'medium' } : { weekday: 'short' }),
    }).format(new Date(`${day}T00:00:00Z`));
  return (
    <section className="panel trend-panel">
      <header className="panel-head">
        <div>
          <h2>{t.trend}</h2>
          <p>{t.trendNote}</p>
        </div>
        <span className="workspace-pill">
          <CalendarDays size={15} aria-hidden />
          {t.last7}
        </span>
      </header>
      <div className="trend-body">
        <div className="axis-labels" aria-hidden>
          {[4, 3, 2, 1, 0].map((value) => (
            <span key={value}>
              {new Intl.NumberFormat(locale, { notation: 'compact' }).format(value * step)}
            </span>
          ))}
        </div>
        <div className="trend-plot" onMouseLeave={() => setPoint(undefined)}>
          <div className="plot-lines" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} />
            ))}
          </div>
          <svg
            viewBox="0 0 600 144"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="chart-svg"
          >
            <defs>
              <linearGradient id="chart-area" x2="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity=".17" />
                <stop offset="100%" stopColor="currentColor" stopOpacity=".015" />
              </linearGradient>
            </defs>
            <polygon points={`0,144 ${line} 600,144`} fill="url(#chart-area)" />
            <polyline
              points={line}
              vectorEffect="non-scaling-stroke"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </svg>
          {point !== undefined && days[point] && (
            <>
              <div className="chart-cursor" aria-hidden style={{ left: `${(point / 6) * 100}%` }}>
                <span style={{ top: `${(coords[point][1] / 144) * 100}%` }} />
              </div>
              <div
                className="chart-tooltip"
                aria-hidden
                style={{ left: `${Math.min(82, Math.max(18, (point / 6) * 100))}%` }}
              >
                <strong>{days[point].count}</strong> {t.count}
                <small>{displayDay(days[point].day, true)}</small>
              </div>
            </>
          )}
          <div className="chart-hit">
            {days.map((day, index) => (
              <button
                key={day.day}
                type="button"
                aria-label={`${displayDay(day.day, true)}: ${day.count} ${t.count}`}
                onMouseEnter={() => setPoint(index)}
                onFocus={() => setPoint(index)}
                onBlur={() => setPoint(undefined)}
                onClick={() => setPoint(index)}
              />
            ))}
          </div>
          <div className="chart-labels" aria-hidden>
            {days.map((day) => (
              <span key={day.day}>{displayDay(day.day)}</span>
            ))}
          </div>
        </div>
      </div>
      <details className="chart-data">
        <summary>{t.viewData}</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">{t.date}</th>
                <th scope="col">{t.count}</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.day}>
                  <td>{displayDay(day.day, true)}</td>
                  <td>{day.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function Performance({
  items,
  t,
  locale,
}: {
  items: Analytics['businesses'];
  t: Words;
  locale: Locale;
}) {
  const format = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
  return (
    <section className="panel performance-panel">
      <header className="panel-head">
        <div>
          <h2>{t.performance}</h2>
          <p>{t.performanceNote}</p>
        </div>
        <span className="performance-icon">
          <Building2 size={19} aria-hidden />
        </span>
      </header>
      {items.length ? (
        <ul className="performance-list">
          {items.map((item) => {
            const ratio = item.total ? item.redeemed / item.total : 0;
            return (
              <li key={item.id}>
                <div>
                  <strong>{item.name}</strong>
                  <span>{format.format(ratio)}</span>
                </div>
                <meter
                  aria-label={`${item.name} · ${t.redemptionRate}`}
                  min={0}
                  max={1}
                  value={ratio}
                />
                <p>
                  {item.redeemed} / {item.total} {t.coupons.toLocaleLowerCase(locale)}
                </p>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="empty">{t.noPerformance}</div>
      )}
    </section>
  );
}

export function Overview({
  query,
  t,
  locale,
  onHistory,
  revision,
}: {
  query: string;
  t: Words;
  locale: Locale;
  onHistory: () => void;
  revision: number;
}) {
  const [retry, setRetry] = useState(0);
  const result = useData<Analytics>(`analytics?${query}`, revision + retry);
  const data = result.data;
  const format = new Intl.NumberFormat(locale, { notation: 'compact' });
  return (
    <>
      <ErrorMessage error={result.error} t={t} retry={() => setRetry((value) => value + 1)} />
      {result.loading && !data && <Loading t={t} />}
      {data && !result.error && (
        <div className="overview-content" aria-busy={result.loading}>
          <div className="stats-grid">
            {stats.map(({ kind, note, Icon }) => (
              <article className="panel stat" key={kind}>
                <div className="stat-top">
                  <span className={`stat-icon ${kind}`}>
                    <Icon size={19} aria-hidden />
                  </span>
                  {kind === 'expired' ? (
                    <ArrowDownRight className="stat-arrow" size={16} aria-hidden />
                  ) : (
                    <ArrowUpRight className="stat-arrow" size={16} aria-hidden />
                  )}
                </div>
                <h2>{t[kind]}</h2>
                <p className="stat-value" title={String(data.counts[kind])}>
                  {format.format(data.counts[kind])}
                </p>
                <p className="stat-note">{t[note]}</p>
              </article>
            ))}
          </div>
          <div className="analytics-grid">
            <DailyChart days={data.daily} t={t} locale={locale} />
            <Performance items={data.businesses} t={t} locale={locale} />
          </div>
          <Financials query={query} t={t} locale={locale} revision={revision} />
          <Redemptions
            path={`redemptions?${query}`}
            revision={revision}
            t={t}
            locale={locale}
            preview
            onView={onHistory}
          />
        </div>
      )}
    </>
  );
}
