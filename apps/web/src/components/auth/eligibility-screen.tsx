'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { settle } from '@kmm/api-client';
import { Icon, buttonVariants, cn } from '@kmm/ui';
import { Link, useRouter } from '@/i18n/navigation';
import {
  NEXT_AFTER_ELIGIBILITY,
  QUESTIONS,
  checkAnswers,
  classifyEligibility,
  type Answers,
  type Choice,
  type Question,
} from '@/lib/eligibility-entry';
import { sessionApi } from '@/lib/session-api';
import { useCountdown } from '@/lib/use-countdown';

const shell =
  'mx-auto flex w-full max-w-[520px] flex-col gap-gutter-md px-gutter-md py-gutter-xl md:py-section-sm';
const primaryButton =
  'inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-gutter-xl text-label-lg text-on-primary transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60';

type View = 'form' | 'ineligible' | 'session-ended';

/**
 * The two declarations (18 or older; member of the community). Nothing is pre-selected. A "No"
 * is sent to the API like a "Yes": that is what ends the signup and removes the signup session
 * and its cookie on the server. The answers themselves are never kept in the browser.
 */
export function EligibilityScreen() {
  const t = useTranslations('auth');
  const te = useTranslations('errors');
  const router = useRouter();
  const ids = useId();
  const inFlight = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRadio = useRef<Partial<Record<Question, HTMLInputElement | null>>>({});

  const [view, setView] = useState<View>('form');
  const [answers, setAnswers] = useState<Answers>({ age: null, community: null });
  const [missing, setMissing] = useState<Question[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [waitUntil, setWaitUntil] = useState<number | null>(null);
  const waitLeft = useCountdown(waitUntil);
  const disabled = busy || waitLeft > 0;

  // When the screen is replaced by an "ended" message, move a screen reader's attention to it.
  useEffect(() => {
    if (view !== 'form') headingRef.current?.focus();
  }, [view]);

  function choose(q: Question, c: Choice) {
    setAnswers((a) => ({ ...a, [q]: c }));
    setMissing((m) => m.filter((x) => x !== q));
    if (error) setError(null);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (disabled || inFlight.current) return;

    const check = checkAnswers(answers);
    if (!check.ok) {
      setMissing(check.missing);
      setError(null);
      firstRadio.current[check.missing[0]!]?.focus();
      return;
    }

    setMissing([]);
    setError(null);
    inFlight.current = true;
    setBusy(true);
    let leaving = false;
    try {
      const outcome = classifyEligibility(
        await settle(sessionApi.api.POST('/api/v1/auth/signup/eligibility', { body: check.body })),
      );
      switch (outcome.kind) {
        case 'eligible':
          leaving = true; // stay "busy" until the next page takes over: no second submit
          router.push(NEXT_AFTER_ELIGIBILITY);
          return;
        case 'ineligible':
          setView('ineligible');
          return;
        case 'session-ended':
          setView('session-ended');
          return;
        case 'error':
          setError(
            outcome.message.source === 'api'
              ? te(outcome.message.code)
              : t(`mobile.${outcome.message.id}`),
          );
          if (outcome.waitSeconds) setWaitUntil(Date.now() + outcome.waitSeconds * 1000);
          return;
      }
    } finally {
      if (!leaving) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  if (view === 'ineligible') {
    return (
      <div className={shell}>
        <div className="flex flex-col gap-gutter-xs">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-headline-lg-mobile text-on-surface outline-none md:text-headline-lg"
          >
            {t('eligibility.ended.title')}
          </h1>
          <p className="text-body-md text-on-surface-variant">{te('ELIGIBILITY_NOT_MET')}</p>
          <p className="text-body-md text-on-surface-variant">{t('eligibility.ended.kept')}</p>
        </div>
        <Link href="/" className={cn(buttonVariants({ size: 'lg' }), 'w-full')}>
          {t('eligibility.ended.home')}
        </Link>
      </div>
    );
  }

  if (view === 'session-ended') {
    return (
      <div className={shell}>
        <div className="flex flex-col gap-gutter-xs">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-headline-lg-mobile text-on-surface outline-none md:text-headline-lg"
          >
            {t('eligibility.sessionEnded.title')}
          </h1>
          <p className="text-body-md text-on-surface-variant">
            {t('eligibility.sessionEnded.body')}
          </p>
        </div>
        <Link href="/register" className={cn(buttonVariants({ size: 'lg' }), 'w-full')}>
          {t('eligibility.sessionEnded.restart')}
        </Link>
      </div>
    );
  }

  return (
    <div className={shell}>
      <div className="flex flex-col gap-gutter-xs">
        <h1 className="text-headline-lg-mobile text-on-surface md:text-headline-lg">
          {t('eligibility.title')}
        </h1>
        <p className="text-body-md text-on-surface-variant">{t('eligibility.subtitle')}</p>
      </div>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-gutter-md">
        {QUESTIONS.map((q) => {
          const errorId = `${ids}-${q}-error`;
          const isMissing = missing.includes(q);
          return (
            <fieldset
              key={q}
              aria-describedby={isMissing ? errorId : undefined}
              aria-invalid={isMissing ? true : undefined}
              className="flex flex-col gap-gutter-xs"
            >
              <legend className="mb-gutter-xs text-label-lg text-on-surface">
                {t(`eligibility.${q}.legend`)}
              </legend>
              <div className="grid grid-cols-2 gap-gutter-xs">
                {(['yes', 'no'] as const).map((c) => (
                  <label key={c} className="relative block cursor-pointer">
                    <input
                      ref={c === 'yes' ? (el) => void (firstRadio.current[q] = el) : undefined}
                      type="radio"
                      name={q}
                      value={c}
                      checked={answers[q] === c}
                      onChange={() => choose(q, c)}
                      className="peer sr-only"
                    />
                    <span
                      className={cn(
                        'flex min-h-12 items-center justify-center gap-1 rounded-md border bg-surface px-gutter-md text-label-lg text-on-surface transition-colors duration-150',
                        'peer-checked:border-primary peer-checked:bg-primary peer-checked:text-on-primary',
                        'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary',
                        isMissing ? 'border-error' : 'border-outline-variant',
                      )}
                    >
                      {t(`eligibility.${c}`)}
                    </span>
                  </label>
                ))}
              </div>
              {/* Always rendered so assistive technology announces the message when it appears. */}
              <p
                id={errorId}
                role="alert"
                className={cn(
                  'items-center gap-1 text-body-sm text-error',
                  isMissing ? 'flex' : 'hidden',
                )}
              >
                {isMissing ? (
                  <>
                    <Icon name="error" className="text-[16px]" />
                    <span>{t('eligibility.required')}</span>
                  </>
                ) : null}
              </p>
            </fieldset>
          );
        })}

        <p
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

        <button type="submit" disabled={disabled} aria-busy={busy} className={primaryButton}>
          {busy
            ? t('eligibility.submitting')
            : waitLeft > 0
              ? t('mobile.retryIn', { seconds: waitLeft })
              : t('eligibility.submit')}
        </button>
      </form>
    </div>
  );
}
