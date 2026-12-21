'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@kmm/ui';
import { useRouter } from '@/i18n/navigation';
import { classifyReadySession } from '@/lib/account-ready';
import { sessionApi } from '@/lib/session-api';
import { useLogout } from '@/lib/use-logout';

const shell =
  'mx-auto flex w-full max-w-[520px] flex-col gap-gutter-md px-gutter-md py-gutter-xl md:py-section-sm';
const button =
  'inline-flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-gutter-xl text-label-lg text-on-primary disabled:cursor-not-allowed disabled:opacity-60';

type View = 'checking' | 'ready' | 'failed';

/**
 * Where a returning member lands after logging in. Until the member area exists (M3+) it says
 * who is logged in and lets them log out. Visitors are sent to the login page.
 */
export function AccountScreen() {
  const t = useTranslations('auth');
  const tAll = useTranslations();
  const router = useRouter();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [view, setView] = useState<View>('checking');
  const { logout, busy, problem } = useLogout(() => router.replace('/'));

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
        <button type="button" onClick={() => void check()} className={button}>
          {t('ready.loadFailed.retry')}
        </button>
      </div>
    );
  }
  return (
    <div className={shell}>
      <div className="flex flex-col gap-gutter-xs">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-headline-lg-mobile text-on-surface outline-none md:text-headline-lg"
        >
          {t('account.title')}
        </h1>
        <p className="text-body-md text-on-surface-variant">{t('account.body')}</p>
      </div>
      <div className="flex flex-col gap-gutter-xs">
        <p role="alert" className={cn('text-body-sm text-error', !problem && 'hidden')}>
          {problem ? tAll(problem) : ''}
        </p>
        <button type="button" onClick={() => void logout()} disabled={busy} className={button}>
          {busy ? t('ready.loggingOut') : t('ready.logout')}
        </button>
      </div>
    </div>
  );
}
