'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toNationalDigits } from '@kmm/validation/mobile';
import type { OtpPurposeInput } from '@kmm/validation';
import { Icon, cn } from '@kmm/ui';
import { useRouter } from '@/i18n/navigation';
import { checkMobile } from '@/lib/mobile-entry';
import { requestOtpCode } from '@/lib/otp-request';
import { savePendingOtp } from '@/lib/pending-otp';
import { useCountdown } from '@/lib/use-countdown';

/**
 * One form for both "create account" (SIGNUP) and "log in" (LOGIN): ask for the number, ask the
 * API to send a code, and carry on to the code screen. It never tells the person whether the
 * number already has an account: the API answers the same either way.
 */
export function MobileEntryForm({ purpose }: { purpose: OtpPurposeInput }) {
  const t = useTranslations('auth');
  const te = useTranslations('errors');
  const locale = useLocale() as 'en' | 'mr' | 'hi';
  const router = useRouter();
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const inputRef = useRef<HTMLInputElement>(null);
  // Closes at once, before React re-renders, so two quick submits cannot both get through.
  const inFlight = useRef(false);

  const [digits, setDigits] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [waitUntil, setWaitUntil] = useState<number | null>(null);
  const waitLeft = useCountdown(waitUntil);

  const submitLabel = purpose === 'SIGNUP' ? t('register.submit') : t('login.submit');
  const disabled = busy || waitLeft > 0;

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (disabled || inFlight.current) return;

    const check = checkMobile(digits);
    if (!check.ok) {
      setError(t(`mobile.${check.problem}`));
      inputRef.current?.focus();
      return;
    }

    setError(null);
    inFlight.current = true;
    setBusy(true);
    try {
      const outcome = await requestOtpCode({ mobile: check.mobile, locale, purpose });

      if (outcome.kind === 'error') {
        setError(
          outcome.message.source === 'api'
            ? te(outcome.message.code)
            : t(`mobile.${outcome.message.id}`),
        );
        if (outcome.waitSeconds) setWaitUntil(Date.now() + outcome.waitSeconds * 1000);
        inputRef.current?.focus();
        return;
      }

      savePendingOtp({
        purpose,
        mobile: check.mobile,
        resendAvailableAt: Date.now() + outcome.resendAfterSeconds * 1000,
      });
      router.push('/verify');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-gutter-md">
      <div className="flex flex-col gap-gutter-xs">
        <label htmlFor={inputId} className="text-label-md text-on-surface">
          {t('mobile.label')}
        </label>
        <div className="flex items-stretch gap-gutter-xs">
          <span
            aria-hidden="true"
            className="inline-flex min-h-[52px] shrink-0 items-center rounded-md border border-outline-variant bg-surface-container px-gutter-md text-label-md"
          >
            IN +91
          </span>
          <input
            ref={inputRef}
            id={inputId}
            name="mobile"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            value={digits}
            onChange={(e) => {
              setDigits(toNationalDigits(e.target.value));
              if (error) setError(null);
            }}
            placeholder={t('mobile.placeholder')}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className={cn(
              'min-h-[52px] w-full rounded-md border bg-surface px-gutter-md text-body-lg tabular-nums text-on-surface placeholder:text-on-surface-variant focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
              error ? 'border-error' : 'border-outline-variant',
            )}
          />
        </div>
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
        disabled={disabled}
        aria-busy={busy}
        className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-gutter-xl text-label-lg text-on-primary transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy
          ? t('mobile.sending')
          : waitLeft > 0
            ? t('mobile.retryIn', { seconds: waitLeft })
            : submitLabel}
      </button>
    </form>
  );
}
