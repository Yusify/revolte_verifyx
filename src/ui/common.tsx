'use client';

import { CircleAlert, CircleCheck, Clock4, LoaderCircle, ScanLine, X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import type { CouponStatus } from '../shared/types';
import { message, type Words } from './words';

export function Brand({ subtitle }: { subtitle?: string }) {
  return (
    <div className="brand">
      <span className="brand-mark">
        <ScanLine size={23} aria-hidden />
      </span>
      <div>
        <span className="brand-name">
          Verify<span>X</span>
        </span>
        {subtitle && <small>{subtitle}</small>}
      </div>
    </div>
  );
}

export function Heading({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
      {action}
    </div>
  );
}

export function ErrorMessage({
  error,
  t,
  retry,
}: {
  error?: string;
  t: Words;
  retry?: () => void;
}) {
  if (!error) return null;
  return (
    <div className="notice error" role="alert">
      <CircleAlert size={18} aria-hidden />
      <span>{message(t, error)}</span>
      {retry && (
        <button type="button" className="text-button" onClick={retry}>
          {t.retry}
        </button>
      )}
    </div>
  );
}

export function Loading({ t }: { t: Words }) {
  return (
    <div className="empty" role="status">
      <LoaderCircle className="spin" size={20} aria-hidden />
      {t.loading}
    </div>
  );
}

export function Badge({ status, t }: { status: CouponStatus; t: Words }) {
  const Icon = status === 'active' ? CircleCheck : status === 'redeemed' ? CircleCheck : Clock4;
  return (
    <span className={`badge ${status}`}>
      <Icon size={13} aria-hidden />
      {t[status]}
    </span>
  );
}

export function Pager({
  page,
  more,
  t,
  change,
}: {
  page: number;
  more: boolean;
  t: Words;
  change: (page: number) => void;
}) {
  if (page === 1 && !more) return null;
  return (
    <div className="pager">
      <button
        type="button"
        className="button secondary small"
        disabled={page === 1}
        onClick={() => change(page - 1)}
      >
        {t.previous}
      </button>
      <span>
        {t.page} {page}
      </span>
      <button
        type="button"
        className="button secondary small"
        disabled={!more || page === 1000}
        onClick={() => change(page + 1)}
      >
        {t.next}
      </button>
    </div>
  );
}

export function Modal({
  title,
  t,
  onClose,
  children,
}: {
  title: string;
  t: Words;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      className="modal"
      ref={dialog}
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="modal-head">
        <h2 id="dialog-title">{title}</h2>
        <button type="button" className="icon-button" aria-label={t.close} onClick={onClose}>
          <X size={20} aria-hidden />
        </button>
      </div>
      {children}
    </dialog>
  );
}
