'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { settle } from '@kmm/api-client';
import type { CreatedFor } from '@kmm/validation';
import { Icon, buttonVariants, cn } from '@kmm/ui';
import { Link, useRouter } from '@/i18n/navigation';
import {
  CREATED_FOR,
  NEXT_AFTER_SIGNUP,
  afterCreate,
  buildCompleteBody,
  checkConsentForm,
  classifyComplete,
  idempotencyFor,
  pickRequiredConsents,
  type ConsentField,
  type IdempotencyKey,
} from '@/lib/consent-entry';
import { sessionApi } from '@/lib/session-api';
import { useCountdown } from '@/lib/use-countdown';

const shell =
  'mx-auto flex w-full max-w-[520px] flex-col gap-gutter-md px-gutter-md py-gutter-xl md:py-section-sm';
const primaryButton =
  'inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-gutter-xl text-label-lg text-on-primary transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60';
const headingClass = 'text-headline-lg-mobile text-on-surface outline-none md:text-headline-lg';

type Ids = { terms: string; privacy: string };
type Locale = 'en' | 'mr' | 'hi';
type View = 'form' | 'session-ended' | 'eligibility-required' | 'conflict';

/**
 * Who the profile is for, and the two acceptances (Terms, Privacy). Nothing is pre-chosen or
 * pre-ticked. This screen shows no legal wording of its own: it links to the documents and
 * sends back the ids of the current versions the API listed. The age and community
 * declarations are attached by the server; the signup cookie is HttpOnly and never seen here.
 */
export function ConsentScreen() {
  const t = useTranslations('auth');
  const te = useTranslations('errors');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const ids = useId();
  const inFlight = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRadio = useRef<HTMLInputElement | null>(null);
  const termsBox = useRef<HTMLInputElement>(null);
  const privacyBox = useRef<HTMLInputElement>(null);
  const attempt = useRef<IdempotencyKey | null>(null);

  const [view, setView] = useState<View>('form');
  const [consentIds, setConsentIds] = useState<Ids | 'loading' | 'failed'>('loading');
  const [createdFor, setCreatedFor] = useState<CreatedFor | null>(null);
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [missing, setMissing] = useState<ConsentField[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [waitUntil, setWaitUntil] = useState<number | null>(null);
  const waitLeft = useCountdown(waitUntil);
  const disabled = busy || waitLeft > 0 || typeof consentIds === 'string';

  /** The current Terms and Privacy versions, in this language. */
  async function fetchConsentIds(): Promise<Ids | null> {
    const result = await settle(sessionApi.api.GET('/api/v1/legal/consents/current'));
    return result.ok ? pickRequiredConsents(result.data.consents, locale) : null;
  }

  useEffect(() => {
    let live = true;
    void fetchConsentIds().then((picked) => {
      if (live) setConsentIds(picked ?? 'failed');
    });
    return () => {
      live = false;
    };
    // Loads once per language: the consent ids depend only on it.
  }, [locale]);

  useEffect(() => {
    if (view !== 'form') headingRef.current?.focus();
  }, [view]);

  function retryLoad() {
    setConsentIds('loading');
    void fetchConsentIds().then((picked) => setConsentIds(picked ?? 'failed'));
  }

  const clear = (field: ConsentField) => setMissing((m) => m.filter((x) => x !== field));

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (disabled || inFlight.current || typeof consentIds === 'string') return;

    const check = checkConsentForm({ createdFor, terms, privacy });
    if (!check.ok) {
      setMissing(check.missing);
      setError(null);
      const first = check.missing[0];
      if (first === 'createdFor') firstRadio.current?.focus();
      else if (first === 'terms') termsBox.current?.focus();
      else privacyBox.current?.focus();
      return;
    }

    const body = buildCompleteBody(check.createdFor, locale, consentIds);
    attempt.current = idempotencyFor(attempt.current, body, () => crypto.randomUUID());

    setMissing([]);
    setError(null);
    inFlight.current = true;
    setBusy(true);
    let leaving = false;
    try {
      const outcome = classifyComplete(
        await settle(
          sessionApi.api.POST('/api/v1/auth/signup/complete', {
            body,
            headers: { 'Idempotency-Key': attempt.current.key },
          }),
        ),
      );
      switch (outcome.kind) {
        case 'created': {
          // A retried request (after a lost reply) is answered without a login cookie, so ask.
          const next = afterCreate(await sessionApi.loadSession());
          leaving = true; // stay "busy" until the next page takes over: no second submit
          router.replace(next === 'login' ? '/login' : NEXT_AFTER_SIGNUP);
          return;
        }
        case 'session-ended':
          setView('session-ended');
          return;
        case 'eligibility-required':
          setView('eligibility-required');
          return;
        case 'conflict':
          setView('conflict');
          return;
        case 'consents-changed': {
          const picked = await fetchConsentIds();
          setConsentIds(picked ?? 'failed');
          setTerms(false);
          setPrivacy(false);
          attempt.current = null;
          setError(t('consent.updated'));
          return;
        }
        case 'error':
          if (outcome.newKeyNext) attempt.current = null;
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

  if (view !== 'form') {
    const ended = view === 'session-ended';
    const noElig = view === 'eligibility-required';
    return (
      <div className={shell}>
        <div className="flex flex-col gap-gutter-xs">
          <h1 ref={headingRef} tabIndex={-1} className={headingClass}>
            {ended
              ? t('eligibility.sessionEnded.title')
              : noElig
                ? t('consent.eligibilityRequired.title')
                : t('consent.conflict.title')}
          </h1>
          <p className="text-body-md text-on-surface-variant">
            {ended
              ? t('eligibility.sessionEnded.body')
              : noElig
                ? te('ELIGIBILITY_REQUIRED')
                : t('consent.conflict.body')}
          </p>
        </div>
        <Link
          href={ended ? '/register' : noElig ? '/register/eligibility' : '/login'}
          className={cn(buttonVariants({ size: 'lg' }), 'w-full')}
        >
          {ended
            ? t('eligibility.sessionEnded.restart')
            : noElig
              ? t('consent.eligibilityRequired.cta')
              : t('consent.conflict.login')}
        </Link>
      </div>
    );
  }

  const link = (href: '/terms' | '/privacy') => (chunks: ReactNode) => (
    <Link
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-primary underline underline-offset-2"
    >
      {chunks}
      <span className="sr-only"> {t('consent.newTab')}</span>
    </Link>
  );

  const fieldError = (field: ConsentField, id: string, text: string) => (
    <p
      id={id}
      role="alert"
      className={cn(
        'items-center gap-1 text-body-sm text-error',
        missing.includes(field) ? 'flex' : 'hidden',
      )}
    >
      {missing.includes(field) ? (
        <>
          <Icon name="error" className="text-[16px]" />
          <span>{text}</span>
        </>
      ) : null}
    </p>
  );

  const box = (
    field: 'terms' | 'privacy',
    checked: boolean,
    set: (v: boolean) => void,
    ref: React.RefObject<HTMLInputElement | null>,
  ) => {
    const errorId = `${ids}-${field}-error`;
    const isMissing = missing.includes(field);
    return (
      <div className="flex flex-col gap-gutter-xs">
        <label className="flex min-h-11 cursor-pointer items-start gap-gutter-sm text-body-md text-on-surface">
          <input
            ref={ref}
            type="checkbox"
            name={field}
            checked={checked}
            onChange={(e) => {
              set(e.target.checked);
              clear(field);
              if (error) setError(null);
            }}
            aria-invalid={isMissing ? true : undefined}
            aria-describedby={isMissing ? errorId : undefined}
            className="mt-0.5 size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
          <span>
            {t.rich(`consent.${field}`, { terms: link('/terms'), privacy: link('/privacy') })}
          </span>
        </label>
        {fieldError(field, errorId, t('consent.mustAccept'))}
      </div>
    );
  };

  const createdForError = `${ids}-createdFor-error`;

  return (
    <div className={shell}>
      <div className="flex flex-col gap-gutter-xs">
        <h1 className={headingClass}>{t('consent.title')}</h1>
        <p className="text-body-md text-on-surface-variant">{t('consent.subtitle')}</p>
      </div>

      {consentIds === 'failed' ? (
        <div className="flex flex-col gap-gutter-sm">
          <p role="alert" className="flex items-center gap-1 text-body-sm text-error">
            <Icon name="error" className="text-[16px]" />
            <span>{t('consent.loadFailed.body')}</span>
          </p>
          <button type="button" onClick={retryLoad} className={primaryButton}>
            {t('consent.loadFailed.retry')}
          </button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-gutter-md">
          <fieldset
            aria-describedby={missing.includes('createdFor') ? createdForError : undefined}
            aria-invalid={missing.includes('createdFor') ? true : undefined}
            className="flex flex-col gap-gutter-xs"
          >
            <legend className="mb-gutter-xs text-label-lg text-on-surface">
              {t('consent.createdFor.legend')}
            </legend>
            <div className="grid gap-gutter-xs sm:grid-cols-2">
              {CREATED_FOR.map((value, index) => (
                <label key={value} className="relative block cursor-pointer">
                  <input
                    ref={index === 0 ? firstRadio : undefined}
                    type="radio"
                    name="createdFor"
                    value={value}
                    checked={createdFor === value}
                    onChange={() => {
                      setCreatedFor(value);
                      clear('createdFor');
                      if (error) setError(null);
                    }}
                    className="peer sr-only"
                  />
                  <span
                    className={cn(
                      'flex min-h-12 items-center rounded-md border bg-surface px-gutter-md text-label-lg text-on-surface transition-colors duration-150',
                      'peer-checked:border-primary peer-checked:bg-primary peer-checked:text-on-primary',
                      'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary',
                      missing.includes('createdFor') ? 'border-error' : 'border-outline-variant',
                    )}
                  >
                    {t(`consent.createdFor.${value}`)}
                  </span>
                </label>
              ))}
            </div>
            {fieldError('createdFor', createdForError, t('consent.required'))}
          </fieldset>

          <div className="flex flex-col gap-gutter-xs border-t border-outline-variant pt-gutter-sm">
            {box('terms', terms, setTerms, termsBox)}
            {box('privacy', privacy, setPrivacy, privacyBox)}
          </div>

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
              ? t('consent.submitting')
              : waitLeft > 0
                ? t('mobile.retryIn', { seconds: waitLeft })
                : consentIds === 'loading'
                  ? t('consent.loading')
                  : t('consent.submit')}
          </button>
        </form>
      )}
    </div>
  );
}
