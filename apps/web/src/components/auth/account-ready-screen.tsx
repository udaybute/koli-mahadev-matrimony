'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { settle } from '@kmm/api-client';
import { Icon, buttonVariants, cn } from '@kmm/ui';
import { Link, useRouter } from '@/i18n/navigation';
import { classifyLogout, classifyReadySession } from '@/lib/account-ready';
import { sessionApi } from '@/lib/session-api';

const shell =
  'mx-auto flex w-full max-w-[520px] flex-col gap-gutter-md px-gutter-md py-gutter-xl md:py-section-sm';
const primaryButton =
  'inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-gutter-xl text-label-lg text-on-primary disabled:cursor-not-allowed disabled:opacity-60';
const quietButton =
  'inline-flex min-h-12 w-full items-center justify-center rounded-full px-gutter-xl text-label-lg text-on-surface-variant transition-colors duration-150 hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60';

type View = 'checking' | 'ready' | 'failed';

/**
 * The end of signup. It asks the API who is logged in: nobody, and the person is sent to the
 * login page (this page is not for visitors). A logged-in member sees the next steps and can log
 * out. Profile creation does not exist yet (a later milestone), so that button says so rather
 * than going nowhere.
 */
export function AccountReadyScreen() {
  const t = useTranslations('auth');
  const te = useTranslations('errors');
  const router = useRouter();
  const hintId = useId();
  const inFlight = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const [view, setView] = useState<View>('checking');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    setView('checking');
    const state = classifyReadySession(await sessionApi.loadSession());
    if (state === 'ready') setView('ready');
    else if (state === 'login') router.replace('/login');
    else setView('failed');
  }, [router]);

  useEffect(() => {
    void check();
  }, [check]);

  useEffect(() => {
    if (view === 'ready') headingRef.current?.focus();
  }, [view]);

  async function logout() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    let leaving = false;
    try {
      const send = () => settle(sessionApi.api.POST('/api/v1/auth/logout'));
      let outcome = classifyLogout(await send());
      if (outcome.kind === 'refresh-token') {
        // The token belongs to one login session: fetch the current one and try once more.
        await sessionApi.loadSession();
        outcome = classifyLogout(await send());
      }
      switch (outcome.kind) {
        case 'done':
          sessionApi.forgetSession();
          leaving = true; // stay busy until the home page takes over
          router.replace('/');
          return;
        case 'refresh-token':
          setError(te('CSRF_FAILED'));
          return;
        case 'network':
          setError(t('mobile.network'));
          return;
        case 'error':
          setError(
            ['RATE_LIMITED', 'SERVICE_UNAVAILABLE', 'INTERNAL'].includes(outcome.code)
              ? te(outcome.code)
              : t('mobile.unexpected'),
          );
          return;
      }
    } finally {
      if (!leaving) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  if (view === 'checking') {
    return (
      <div className={shell}>
        <p role="status" className="text-body-md text-on-surface-variant">
          {t('ready.checking')}
        </p>
      </div>
    );
  }

  if (view === 'failed') {
    return (
      <div className={shell}>
        <p role="alert" className="text-body-md text-error">
          {t('ready.loadFailed.body')}
        </p>
        <button type="button" onClick={() => void check()} className={primaryButton}>
          {t('ready.loadFailed.retry')}
        </button>
      </div>
    );
  }

  const steps = [
    { key: 'account', done: true },
    { key: 'profile', done: false },
    { key: 'matches', done: false },
  ] as const;

  return (
    <div className={shell}>
      <div className="flex flex-col items-center gap-gutter-xs text-center">
        <Icon name="check_circle" className="size-16 text-primary" aria-hidden />
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-headline-lg-mobile text-on-surface outline-none md:text-headline-lg"
        >
          {t('ready.title')}
        </h1>
        <p className="text-body-md text-on-surface-variant">{t('ready.body')}</p>
      </div>

      <ol className="flex flex-col gap-gutter-xs" aria-label={t('ready.stepsLabel')}>
        {steps.map((s) => (
          <li
            key={s.key}
            className="flex items-center justify-between gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container-lowest px-gutter-md py-gutter-sm"
          >
            <span className="text-body-md text-on-surface">{t(`ready.steps.${s.key}.name`)}</span>
            <span
              className={cn('text-label-md', s.done ? 'text-primary' : 'text-on-surface-variant')}
            >
              {t(`ready.steps.${s.key}.status`)}
            </span>
          </li>
        ))}
      </ol>

      <div className="flex flex-col gap-gutter-xs">
        <button type="button" disabled aria-describedby={hintId} className={primaryButton}>
          {t('ready.createProfile')}
        </button>
        <p id={hintId} className="text-center text-body-sm text-on-surface-variant">
          {t('ready.createProfileSoon')}
        </p>
        <Link
          href="/"
          className={cn(buttonVariants({ variant: 'secondary', size: 'lg' }), 'w-full')}
        >
          {t('ready.later')}
        </Link>
      </div>

      <div className="flex flex-col gap-gutter-xs">
        <p role="alert" className={cn('text-body-sm text-error', !error && 'hidden')}>
          {error}
        </p>
        <button type="button" onClick={() => void logout()} disabled={busy} className={quietButton}>
          {busy ? t('ready.loggingOut') : t('ready.logout')}
        </button>
      </div>
    </div>
  );
}
