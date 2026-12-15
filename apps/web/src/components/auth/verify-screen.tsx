'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { settle } from '@kmm/api-client';
import { maskMobile, toCodeDigits } from '@kmm/validation/mobile';
import { Icon, buttonVariants, cn } from '@kmm/ui';
import { Link, useRouter } from '@/i18n/navigation';
import { requestOtpCode } from '@/lib/otp-request';
import {
  clearPendingOtp,
  loadPendingOtp,
  savePendingOtp,
  type PendingOtp,
} from '@/lib/pending-otp';
import { sessionApi } from '@/lib/session-api';
import { useCountdown } from '@/lib/use-countdown';
import { checkCode, classifyVerify, destinationFor, restartPathFor } from '@/lib/verify-entry';

const shell =
  'mx-auto flex w-full max-w-[520px] flex-col gap-gutter-md px-gutter-md py-gutter-xl md:py-section-sm';
const primaryButton =
  'inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-gutter-xl text-label-lg text-on-primary transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60';

/**
 * The code screen. What it needs (the number and why a code was asked for) comes from the tab's
 * session storage, never from the URL. Without it there is nothing safe to show but a way back.
 */
export function VerifyScreen() {
  // undefined: not read yet (the server cannot see session storage, so first paint is empty).
  const [pending, setPending] = useState<PendingOtp | null | undefined>(undefined);
  useEffect(() => {
    setPending(loadPendingOtp());
  }, []);

  if (pending === undefined) return <div className={shell} aria-hidden="true" />;
  return pending ? <CodeEntry pending={pending} /> : <NothingToVerify />;
}

function NothingToVerify() {
  const t = useTranslations('auth');
  return (
    <div className={shell}>
      <div className="flex flex-col gap-gutter-xs">
        <h1 className="text-headline-lg-mobile text-on-surface md:text-headline-lg">
          {t('verify.missing.title')}
        </h1>
        <p className="text-body-md text-on-surface-variant">{t('verify.missing.body')}</p>
      </div>
      <Link href="/register" className={cn(buttonVariants({ size: 'lg' }), 'w-full')}>
        {t('verify.missing.restart')}
      </Link>
      <p className="border-t border-outline-variant pt-gutter-sm text-center text-body-sm text-on-surface-variant">
        {t('register.haveAccount')}{' '}
        <Link href="/login" className="font-medium text-primary underline underline-offset-2">
          {t('register.loginLink')}
        </Link>
      </p>
    </div>
  );
}

function CodeEntry({ pending }: { pending: PendingOtp }) {
  const t = useTranslations('auth');
  const te = useTranslations('errors');
  const locale = useLocale() as 'en' | 'mr' | 'hi';
  const router = useRouter();
  const ids = useId();
  const inputId = `${ids}-code`;
  const hintId = `${ids}-hint`;
  const errorId = `${ids}-error`;
  const inputRef = useRef<HTMLInputElement>(null);
  // Closes at once, before React re-renders, so two quick taps cannot both get through. It is
  // shared by "verify" and "resend": only one request is ever in flight.
  const inFlight = useRef(false);

  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<'verify' | 'resend' | null>(null);
  /** The code can no longer work (expired, or too many wrong tries): only a new one helps. */
  const [dead, setDead] = useState(false);
  const [verifyWaitUntil, setVerifyWaitUntil] = useState<number | null>(null);
  const [resendAt, setResendAt] = useState<number | null>(pending.resendAvailableAt);
  const verifyWait = useCountdown(verifyWaitUntil);
  const resendWait = useCountdown(resendAt);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const verifyDisabled = busy !== null || dead || verifyWait > 0;
  const resendDisabled = busy !== null || resendWait > 0;

  /** The screen's own wording for problems that have no API error code. */
  function screenText(id: 'incomplete' | 'invalid' | 'network' | 'unexpected'): string {
    return id === 'incomplete' ? t('verify.incomplete') : t(`mobile.${id}`);
  }

  function show(message: string) {
    setNotice(null);
    setError(message);
    inputRef.current?.focus();
  }

  async function onVerify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (verifyDisabled || inFlight.current) return;

    const check = checkCode(code);
    if (!check.ok) {
      show(screenText(check.problem));
      return;
    }

    setError(null);
    setNotice(null);
    inFlight.current = true;
    setBusy('verify');
    let leaving = false;
    try {
      const result = await settle(
        sessionApi.api.POST('/api/v1/auth/otp/verify', {
          body: { mobile: pending.mobile, purpose: pending.purpose, code: check.code },
        }),
      );
      const outcome = classifyVerify(result);

      switch (outcome.kind) {
        case 'verified':
          // The API has set the session (or signup) cookie. Nothing about the code or the number
          // stays in the browser, and "back" does not return to a spent code screen.
          clearPendingOtp();
          leaving = true;
          router.replace(destinationFor(outcome.outcome));
          return;
        case 'wrong':
          setCode('');
          show(
            outcome.attemptsLeft === undefined
              ? te('OTP_INVALID')
              : `${te('OTP_INVALID')} ${t('verify.attemptsLeft', { count: outcome.attemptsLeft })}`,
          );
          return;
        case 'dead':
          setCode('');
          setDead(true);
          show(te(outcome.reason === 'expired' ? 'OTP_EXPIRED' : 'OTP_TOO_MANY_ATTEMPTS'));
          return;
        case 'error':
          show(
            outcome.message.source === 'api'
              ? te(outcome.message.code)
              : screenText(outcome.message.id),
          );
          if (outcome.waitSeconds) setVerifyWaitUntil(Date.now() + outcome.waitSeconds * 1000);
          return;
      }
    } finally {
      if (!leaving) {
        inFlight.current = false;
        setBusy(null);
      }
    }
  }

  async function onResend() {
    if (resendDisabled || inFlight.current) return;
    setError(null);
    setNotice(null);
    inFlight.current = true;
    setBusy('resend');
    try {
      const outcome = await requestOtpCode({
        mobile: pending.mobile,
        locale,
        purpose: pending.purpose,
      });

      if (outcome.kind === 'error') {
        show(
          outcome.message.source === 'api'
            ? te(outcome.message.code)
            : screenText(outcome.message.id),
        );
        if (outcome.waitSeconds) setResendAt(Date.now() + outcome.waitSeconds * 1000);
        return;
      }

      const next = Date.now() + outcome.resendAfterSeconds * 1000;
      setResendAt(next);
      savePendingOtp({
        purpose: pending.purpose,
        mobile: pending.mobile,
        resendAvailableAt: next,
      });

      if (outcome.kind === 'already-sent' && dead) {
        // The server will not send another yet and the old code is spent: keep saying so, and
        // let the countdown show when a new one can be asked for.
        setError(null);
        return;
      }
      setDead(false);
      setCode('');
      setVerifyWaitUntil(null);
      setNotice(outcome.kind === 'sent' ? t('verify.resent') : t('verify.alreadySent'));
      inputRef.current?.focus();
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  return (
    <div className={shell}>
      <div className="flex flex-col gap-gutter-xs">
        <h1 className="text-headline-lg-mobile text-on-surface md:text-headline-lg">
          {t('verify.title')}
        </h1>
        <p className="text-body-md text-on-surface-variant">
          {t.rich('verify.subtitle', {
            mobile: maskMobile(pending.mobile),
            number: (chunks) => (
              <bdi dir="ltr" className="font-medium tabular-nums text-on-surface">
                {chunks}
              </bdi>
            ),
          })}
        </p>
      </div>

      <form onSubmit={onVerify} noValidate className="flex flex-col gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <label htmlFor={inputId} className="text-label-md text-on-surface">
            {t('verify.codeLabel')}
          </label>
          <input
            ref={inputRef}
            id={inputId}
            name="code"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="one-time-code"
            enterKeyHint="done"
            spellCheck={false}
            value={code}
            readOnly={dead}
            onChange={(e) => {
              setCode(toCodeDigits(e.target.value));
              if (error) setError(null);
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${hintId} ${errorId}` : hintId}
            dir="ltr"
            className={cn(
              'min-h-[60px] w-full rounded-md border bg-surface px-gutter-md text-center text-headline-lg-mobile tabular-nums tracking-[0.4em] text-on-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary read-only:bg-surface-container read-only:text-on-surface-variant',
              error ? 'border-error' : 'border-outline-variant',
            )}
          />
          <p id={hintId} className="text-body-sm text-on-surface-variant">
            {t('verify.codeHint')}
          </p>
          {/* Always rendered so assistive technology announces the message when it appears. */}
          <p
            id={errorId}
            role="alert"
            className={cn('items-center gap-1 text-body-sm text-error', error ? 'flex' : 'hidden')}
          >
            {error ? (
              <>
                <Icon name="error" className="text-[16px]" />
                <span>{error}</span>
              </>
            ) : null}
          </p>
        </div>

        <button
          type="submit"
          disabled={verifyDisabled}
          aria-busy={busy === 'verify'}
          className={primaryButton}
        >
          {busy === 'verify'
            ? t('verify.verifying')
            : verifyWait > 0
              ? t('mobile.retryIn', { seconds: verifyWait })
              : t('verify.submit')}
        </button>
      </form>

      {/* Resend status ("sent", "just sent") is read out politely; errors use the alert above. */}
      <p
        role="status"
        className={cn(
          'items-center gap-1 text-body-sm text-on-surface-variant',
          notice ? 'flex' : 'hidden',
        )}
      >
        {notice ? (
          <>
            <Icon name="check_circle" className="text-[16px] text-primary" />
            <span>{notice}</span>
          </>
        ) : null}
      </p>

      <div className="flex flex-col items-center gap-gutter-xs border-t border-outline-variant pt-gutter-sm text-center text-body-sm text-on-surface-variant">
        <p>{t('verify.didntGet')}</p>
        <button
          type="button"
          onClick={() => void onResend()}
          disabled={resendDisabled}
          aria-busy={busy === 'resend'}
          className="min-h-11 rounded-md px-gutter-sm text-label-md font-medium text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:text-on-surface-variant disabled:no-underline"
        >
          {busy === 'resend'
            ? t('verify.resending')
            : resendWait > 0
              ? t('verify.resendIn', { seconds: resendWait })
              : t('verify.resend')}
        </button>
        <Link
          href={restartPathFor(pending.purpose)}
          onClick={() => clearPendingOtp()}
          className="inline-flex min-h-11 items-center gap-1 text-label-md text-on-surface hover:text-primary"
        >
          <Icon name="arrow_back" className="text-[18px]" />
          {t('verify.changeNumber')}
        </Link>
      </div>
    </div>
  );
}
