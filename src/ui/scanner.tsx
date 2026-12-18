'use client';

import { Camera, Keyboard, QrCode, ScanLine, Ticket, Usb } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { IScannerControls } from '@zxing/browser';
import { createCouponInput, normalizeCoupon, type InputSource } from '../shared/coupon-input';
import type { CouponStatus, Receipt, User } from '../shared/types';
import { BillCheckout, checkoutConflicts } from './bill-checkout';
import { apiCall, errorCode } from './client';
import { Badge, ErrorMessage, Heading } from './common';
import { Redemptions } from './redemptions';
import { ReceiptView } from './receipt';
import type { Locale, Words } from './words';

type Quote = {
  business: string;
  discount: number;
  status: CouponStatus;
  is_test: boolean;
  expires_at: string;
};

function CameraView({ onCode, t }: { onCode: (value: string) => boolean; t: Words }) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState('openingCamera');
  useEffect(() => {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      queueMicrotask(() => setStatus('camera_unavailable'));
      return;
    }
    let closed = false;
    let stream: MediaStream | undefined;
    let controls: IScannerControls | undefined;
    function stop() {
      closed = true;
      controls?.stop();
      stream?.getTracks().forEach((track) => track.stop());
    }
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        });
        if (closed) return stop();
        const { BrowserQRCodeReader } = await import('@zxing/browser');
        if (closed || !video.current) return stop();
        controls = await new BrowserQRCodeReader().decodeFromStream(
          stream,
          video.current,
          (result, _error, scanner) => {
            if (!closed && result && onCode(result.getText())) {
              scanner.stop();
              stop();
            }
          },
        );
        if (closed) return stop();
        setStatus('cameraHint');
      } catch (error) {
        if (closed) return;
        const name = error instanceof Error ? error.name : '';
        setStatus(
          name === 'NotAllowedError' || name === 'SecurityError'
            ? 'camera_permission'
            : name === 'NotFoundError'
              ? 'camera_missing'
              : 'camera_failed',
        );
        stop();
      }
    })();
    return stop;
  }, [onCode]);
  return (
    <>
      <video
        ref={video}
        muted
        playsInline
        aria-label={t.camera}
        className={status === 'cameraHint' ? 'camera-video' : 'hidden'}
      />
      <p className="soft" role="status">
        {t[status as keyof Words]}
      </p>
    </>
  );
}

export function Cashier({
  t,
  locale,
  user,
  onReceiptChange,
}: {
  t: Words;
  locale: Locale;
  user: User;
  onReceiptChange: (visible: boolean) => void;
}) {
  const [mode, setMode] = useState<InputSource>('camera');
  const [camera, setCamera] = useState(false);
  const [input, setInput] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const lookup = useRef<{ code: string; controller: AbortController } | null>(null);
  const [quote, setQuote] = useState<{ code: string; data: Quote }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [receipt, setReceipt] = useState<Receipt>();

  const reset = useCallback(() => {
    lookup.current?.controller.abort();
    lookup.current = null;
    setQuote(undefined);
    setError(undefined);
    setBusy(false);
  }, []);
  const verify = useCallback(
    (code: string) => {
      if (lookup.current?.code === code) return;
      reset();
      const controller = new AbortController();
      lookup.current = { code, controller };
      setBusy(true);
      apiCall<Quote>('coupons/verify', 'POST', { code }, controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) setQuote({ code, data });
        })
        .catch((reason) => {
          if (!controller.signal.aborted) {
            lookup.current = null;
            setError(errorCode(reason));
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setBusy(false);
        });
    },
    [reset],
  );
  const onCamera = useCallback(
    (raw: string) => {
      const valid = normalizeCoupon(raw);
      if (!valid) return false;
      createCouponInput(verify, () => setError('invalidCode'))('camera', raw);
      setCamera(false);
      return true;
    },
    [verify],
  );

  useEffect(() => {
    if (mode !== 'manual' || input.trim().length < 27) return;
    const timeout = window.setTimeout(
      () => createCouponInput(verify, () => setError('invalidCode'))('manual', input),
      220,
    );
    return () => window.clearTimeout(timeout);
  }, [input, mode, verify]);

  useEffect(() => {
    if (mode !== 'camera' && !receipt) field.current?.focus();
  }, [mode, receipt]);
  useEffect(() => () => lookup.current?.controller.abort(), []);

  const staleQuote = useCallback((code: string) => {
    lookup.current = null;
    setQuote(undefined);
    setError(code === 'expired' ? 'expiredMessage' : code);
  }, []);

  async function redeem(billAmount: string) {
    if (!quote || redeeming) return;
    setRedeeming(true);
    setError(undefined);
    try {
      const result = await apiCall<Receipt>('coupons/redeem', 'POST', {
        code: quote.code,
        discount: quote.data.discount,
        expiresAt: quote.data.expires_at,
        billAmount,
      });
      reset();
      setInput('');
      setReceipt(result);
      onReceiptChange(true);
    } catch (reason) {
      const code = errorCode(reason);
      if (checkoutConflicts.includes(code)) staleQuote(code);
      else setError(code);
    } finally {
      setRedeeming(false);
    }
  }

  const modes = [
    { id: 'camera', Icon: Camera, label: t.camera },
    { id: 'usb', Icon: Usb, label: t.scanner },
    { id: 'manual', Icon: Keyboard, label: t.manual },
  ] as const;
  if (receipt)
    return (
      <ReceiptView
        receipt={receipt}
        t={t}
        locale={locale}
        newScan={() => {
          setReceipt(undefined);
          onReceiptChange(false);
        }}
      />
    );
  return (
    <>
      <Heading
        title={t.terminal}
        text={t.cashierIntro}
        action={
          <span className="workspace-pill">
            <Ticket size={16} aria-hidden />
            {user.business_name}
          </span>
        }
      />
      <div className="terminal-grid">
        <section className="panel terminal-panel" aria-label={t.verify}>
          <div className="input-modes">
            {modes.map(({ id, Icon, label }) => (
              <button
                key={id}
                type="button"
                className={id === mode ? 'selected' : ''}
                aria-pressed={id === mode}
                disabled={redeeming}
                onClick={() => {
                  if (id !== mode) {
                    setCamera(false);
                    setMode(id);
                    setInput('');
                    reset();
                  }
                }}
              >
                <Icon size={19} aria-hidden />
                {label}
              </button>
            ))}
          </div>
          {mode === 'camera' ? (
            <div className="camera-zone">
              {camera ? (
                <CameraView t={t} onCode={onCamera} />
              ) : (
                <>
                  <span className="scan-art">
                    <QrCode size={56} strokeWidth={1.4} aria-hidden />
                  </span>
                  <p>{t.cameraHint}</p>
                </>
              )}
              <button
                className="button primary large"
                disabled={redeeming}
                onClick={() => {
                  if (!camera) {
                    reset();
                    setInput('');
                  }
                  setCamera(!camera);
                }}
              >
                <Camera size={19} aria-hidden />
                {camera ? t.stopCamera : t.startCamera}
              </button>
            </div>
          ) : (
            <form
              className="terminal-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (!normalizeCoupon(input)) {
                  reset();
                  setError('invalidCode');
                  return;
                }
                createCouponInput(verify, () => setError('invalidCode'))(mode, input);
              }}
            >
              <p id="input-hint">{mode === 'usb' ? t.usbHint : t.manualHint}</p>
              <label>
                {t.code}
                <input
                  ref={field}
                  name="code"
                  placeholder="VX-…"
                  value={input}
                  maxLength={64}
                  disabled={redeeming}
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="characters"
                  aria-describedby="input-hint"
                  onChange={(event) => {
                    setInput(event.target.value);
                    reset();
                  }}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button className="button primary large" disabled={busy || redeeming}>
                  <ScanLine size={19} aria-hidden />
                  {t.verify}
                </button>
                <button
                  type="button"
                  className="button secondary large"
                  disabled={redeeming}
                  onClick={() => {
                    reset();
                    setInput('');
                    field.current?.focus();
                  }}
                >
                  {t.clear}
                </button>
              </div>
            </form>
          )}
        </section>
        <section
          className="panel checkout"
          aria-label={t.confirmation}
          aria-live="polite"
          aria-busy={busy || redeeming}
        >
          <ErrorMessage t={t} error={error} />
          {busy && <p>{t.checking}</p>}
          {!busy && !quote && !error && (
            <div className="checkout-idle">
              <span>
                <ScanLine size={25} aria-hidden />
              </span>
              <h2>{t.verify}</h2>
              <p>{t.cashierIntro}</p>
            </div>
          )}
          {quote && (
            <>
              <div className="checkout-top">
                <Badge status={quote.data.status} t={t} />
                {quote.data.is_test && <span className="badge neutral">{t.testBadge}</span>}
              </div>
              <p className="soft">{quote.data.business}</p>
              <div className="checkout-discount">{quote.data.discount}%</div>
              <p>{t.cashback}</p>
              {quote.data.status === 'active' ? (
                <BillCheckout
                  key={quote.code}
                  code={quote.code}
                  discount={quote.data.discount}
                  expiresAt={quote.data.expires_at}
                  t={t}
                  locale={locale}
                  redeeming={redeeming}
                  onStale={staleQuote}
                  onConfirm={redeem}
                />
              ) : (
                <p>{quote.data.status === 'expired' ? t.expiredMessage : t.already_redeemed}</p>
              )}
            </>
          )}
        </section>
      </div>
      <Redemptions t={t} locale={locale} path="redemptions" />
    </>
  );
}
