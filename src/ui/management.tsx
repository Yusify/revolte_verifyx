'use client';

import { Building2, Download, Pencil, QrCode, Ticket, Users } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { Account, Business, Coupon, Page, User } from '../shared/types';
import { apiCall, errorCode, useData } from './client';
import { Badge, ErrorMessage, Loading, Modal, Pager } from './common';
import { formatDate, type Locale, type Words } from './words';

export type Editor =
  | { kind: 'coupon'; item?: Coupon }
  | { kind: 'business'; item?: Business }
  | { kind: 'account'; item?: Account };

function datetimeInput(value: Date) {
  return new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function EditDialog({
  editor,
  user,
  businesses,
  selection,
  t,
  onClose,
  onSave,
}: {
  editor: Editor;
  user: User;
  businesses: Business[];
  selection: string;
  t: Words;
  onClose: () => void;
  onSave: (createdTest?: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [nextWeek] = useState(() => new Date(Date.now() + 7 * 86400000));
  const editing = !!editor.item;
  const path = { coupon: 'coupons', business: 'businesses', account: 'accounts' }[editor.kind];
  const title = {
    coupon: editing ? t.editCoupon : t.newCoupon,
    business: editing ? t.editBusiness : t.newBusiness,
    account: editing ? t.editAccount : t.newAccount,
  }[editor.kind];
  const candidates = businesses.filter((item) => item.enabled);
  const defaultBusiness = candidates.some((item) => item.id === selection)
    ? selection
    : candidates.length === 1
      ? candidates[0].id
      : '';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    const fields = new FormData(event.currentTarget);
    const text = (key: string) => String(fields.get(key) ?? '');
    const flag = (key: string) => fields.get(key) === 'on';
    let createdTest: boolean | undefined;
    try {
      let data: unknown;
      if (editor.kind === 'coupon') {
        const expiresAt = new Date(text('expiresAt')).toISOString();
        data = {
          discount: Number(text('discount')),
          expiresAt,
          ...(!editing && { businessId: text('business'), isTest: flag('test') }),
        };
        if (!editing) createdTest = flag('test');
      } else if (editor.kind === 'business')
        data = { name: text('name'), enabled: flag('enabled') };
      else if (editing)
        data = {
          name: text('name'),
          enabled: flag('enabled'),
          ...(text('password') && { password: text('password') }),
        };
      else
        data = {
          name: text('name'),
          email: text('email'),
          password: text('password'),
          role: user.role === 'super_admin' ? text('role') : 'cashier',
          ...(user.role === 'super_admin' && { businessId: text('business') }),
        };
      await apiCall(
        editing ? `${path}/${editor.item?.id}` : path,
        editing ? 'PATCH' : 'POST',
        data,
      );
      onSave(createdTest);
    } catch (reason) {
      setError(errorCode(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={title}
      t={t}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form className="edit-form" onSubmit={submit}>
        <ErrorMessage error={error} t={t} />
        {!editing &&
          (editor.kind === 'coupon' ||
            (editor.kind === 'account' && user.role === 'super_admin')) && (
            <label>
              {t.business}
              <select name="business" required defaultValue={defaultBusiness}>
                <option value="">{t.selectBusiness}</option>
                {candidates.map((business) => (
                  <option key={business.id} value={business.id}>
                    {business.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        {editor.kind === 'coupon' ? (
          <>
            <label>
              {t.discount} (%)
              <input
                name="discount"
                type="number"
                min={1}
                max={100}
                required
                defaultValue={editor.item?.discount ?? 15}
              />
            </label>
            <label>
              {t.expiresAt}
              <input
                name="expiresAt"
                type="datetime-local"
                required
                defaultValue={datetimeInput(
                  editor.item ? new Date(editor.item.expires_at) : nextWeek,
                )}
              />
              <small>{t.issueDate}</small>
            </label>
            {!editing && (
              <label className="check-label">
                <input name="test" type="checkbox" defaultChecked />
                <span>
                  {t.test}
                  <small>{t.testHint}</small>
                </span>
              </label>
            )}
          </>
        ) : (
          <>
            <label>
              {t.name}
              <input
                name="name"
                minLength={2}
                maxLength={100}
                required
                defaultValue={editor.item?.name}
              />
            </label>
            {editor.kind === 'account' && (
              <>
                {!editing && (
                  <label>
                    {t.email}
                    <input name="email" type="email" maxLength={254} autoComplete="off" required />
                  </label>
                )}
                {!editing && user.role === 'super_admin' && (
                  <label>
                    {t.role}
                    <select name="role">
                      <option value="cashier">{t.cashier}</option>
                      <option value="business_admin">{t.business_admin}</option>
                    </select>
                  </label>
                )}
                <label>
                  {editing ? t.resetPass : t.password}
                  <input
                    name="password"
                    autoComplete="new-password"
                    type="password"
                    required={!editing}
                    minLength={12}
                    maxLength={128}
                  />
                  <small>{t.passwordHint}</small>
                </label>
              </>
            )}
            {(editor.kind === 'business' || editing) && (
              <label className="check-label">
                <input
                  name="enabled"
                  type="checkbox"
                  defaultChecked={editor.item?.enabled ?? true}
                />
                {t.enabled}
              </label>
            )}
          </>
        )}
        <div className="modal-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={onClose}>
            {t.cancel}
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? t.saving : editing ? t.save : title}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function CouponTable({
  path,
  user,
  t,
  locale,
  revision,
  page,
  onPage,
  onEdit,
}: {
  path: string;
  user: User;
  t: Words;
  locale: Locale;
  revision: number;
  page: number;
  onPage: (value: number) => void;
  onEdit: (editor: Editor) => void;
}) {
  const [retry, setRetry] = useState(0);
  const { data, error, loading } = useData<Page<Coupon>>(path, revision + retry);
  const [qr, setQr] = useState<Coupon>();
  return (
    <section className="panel">
      <ErrorMessage error={error} t={t} retry={() => setRetry((value) => value + 1)} />
      {loading && !data && <Loading t={t} />}
      {!error &&
        data &&
        (data.items.length ? (
          <div className="table-scroll" aria-busy={loading}>
            <table>
              <thead>
                <tr>
                  <th scope="col">{t.business}</th>
                  <th scope="col">{t.discount}</th>
                  <th scope="col">{t.status}</th>
                  <th scope="col">{t.createdAt}</th>
                  <th scope="col">{t.expiresAt}</th>
                  <th scope="col">{t.actions}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.business}</strong>
                      {item.is_test && <span className="badge neutral ml-2">{t.testBadge}</span>}
                    </td>
                    <td>{item.discount}%</td>
                    <td>
                      <Badge status={item.status} t={t} />
                    </td>
                    <td>{formatDate(item.created_at, locale)}</td>
                    <td>{formatDate(item.expires_at, locale)}</td>
                    <td>
                      <div className="row-actions">
                        <button className="button secondary small" onClick={() => setQr(item)}>
                          <QrCode size={15} aria-hidden />
                          {t.showQr}
                        </button>
                        {user.role === 'super_admin' && item.status !== 'redeemed' && (
                          <button
                            className="icon-button"
                            aria-label={t.editCoupon}
                            onClick={() => onEdit({ kind: 'coupon', item })}
                          >
                            <Pencil size={15} aria-hidden />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <Ticket size={22} aria-hidden />
            {t.noCoupons}
          </div>
        ))}
      {data && !error && <Pager t={t} page={page} more={data.hasMore} change={onPage} />}
      {qr && <QrDialog item={qr} t={t} onClose={() => setQr(undefined)} />}
    </section>
  );
}

function QrDialog({ item, t, onClose }: { item: Coupon; t: Words; onClose: () => void }) {
  const [qr, setQr] = useState<{ code: string; image: string }>();
  const [error, setError] = useState<string>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    apiCall<{ code: string; image: string }>(
      `coupons/${item.id}/qr`,
      'POST',
      undefined,
      controller.signal,
    )
      .then((data) => {
        if (!controller.signal.aborted) setQr(data);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(errorCode(reason));
      });
    return () => controller.abort();
  }, [item.id, retry]);
  return (
    <Modal title={t.qrTitle} t={t} onClose={onClose}>
      <div className="qr-dialog">
        <p>{t.qrText}</p>
        <ErrorMessage
          error={error}
          t={t}
          retry={() => {
            setError(undefined);
            setRetry((value) => value + 1);
          }}
        />
        {!qr && !error && <Loading t={t} />}
        {qr && (
          <>
            <div
              role="img"
              aria-label={t.qrTitle}
              className="qr-image"
              style={{ backgroundImage: `url(${qr.image})` }}
            />
            <code>{qr.code}</code>
            <a className="button secondary" href={qr.image} download={`verifyx-${item.id}.png`}>
              <Download size={16} aria-hidden />
              {t.download}
            </a>
          </>
        )}
      </div>
    </Modal>
  );
}

export function BusinessesTable({
  items,
  error,
  loading,
  t,
  onEdit,
}: {
  items: Business[];
  error?: string;
  loading: boolean;
  t: Words;
  onEdit: (editor: Editor) => void;
}) {
  return (
    <section className="panel">
      <ErrorMessage error={error} t={t} />
      {loading && !items.length && <Loading t={t} />}
      {!error &&
        (items.length ? (
          <div className="table-scroll" aria-busy={loading}>
            <table>
              <thead>
                <tr>
                  <th scope="col">{t.business}</th>
                  <th scope="col">{t.status}</th>
                  <th scope="col">{t.actions}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.name}</strong>
                    </td>
                    <td>
                      <span className={`badge ${item.enabled ? 'active' : 'neutral'}`}>
                        {item.enabled ? t.enabled : t.disabled}
                      </span>
                    </td>
                    <td>
                      <button
                        className="button secondary small"
                        onClick={() => onEdit({ kind: 'business', item })}
                      >
                        <Pencil size={15} aria-hidden />
                        {t.edit}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          !loading && (
            <div className="empty">
              <Building2 size={22} aria-hidden />
              {t.noBusinesses}
            </div>
          )
        ))}
    </section>
  );
}

export function AccountsTable({
  businesses,
  t,
  revision,
  onEdit,
}: {
  businesses: Business[];
  t: Words;
  revision: number;
  onEdit: (editor: Editor) => void;
}) {
  const { data, error, loading } = useData<{ items: Account[] }>('accounts', revision);
  return (
    <section className="panel">
      <ErrorMessage error={error} t={t} />
      {loading && !data && <Loading t={t} />}
      {!error &&
        data &&
        (data.items.length ? (
          <div className="table-scroll" aria-busy={loading}>
            <table>
              <thead>
                <tr>
                  <th scope="col">{t.name}</th>
                  <th scope="col">{t.business}</th>
                  <th scope="col">{t.role}</th>
                  <th scope="col">{t.status}</th>
                  <th scope="col">{t.actions}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.name}</strong>
                      <small className="table-secondary">{item.email}</small>
                    </td>
                    <td>{businesses.find((b) => b.id === item.business_id)?.name ?? '—'}</td>
                    <td>{t[item.role]}</td>
                    <td>
                      <span className={`badge ${item.enabled ? 'active' : 'neutral'}`}>
                        {item.enabled ? t.enabled : t.disabled}
                      </span>
                    </td>
                    <td>
                      <button
                        className="button secondary small"
                        onClick={() => onEdit({ kind: 'account', item })}
                      >
                        <Pencil size={15} aria-hidden />
                        {t.edit}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <Users size={22} aria-hidden />
            {t.noAccounts}
          </div>
        ))}
    </section>
  );
}
