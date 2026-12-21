'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { sessionApi } from '@/lib/session-api';
import { useLogout } from '@/lib/use-logout';

const link =
  'inline-flex min-h-10 items-center rounded-full px-gutter-sm text-label-lg text-primary hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

type Who = 'unknown' | 'in' | 'out';

/**
 * The header's account area. It asks the API who is logged in, and asks again whenever the page
 * changes (a login or logout happens on another page). Until it knows, it shows nothing rather
 * than the wrong links.
 */
export function HeaderAccount() {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const [who, setWho] = useState<Who>('unknown');
  const { logout, busy } = useLogout(() => {
    setWho('out');
    router.replace('/');
  });

  useEffect(() => {
    let current = true;
    void sessionApi.loadSession().then((r) => {
      if (current) setWho(r.ok ? 'in' : 'out');
    });
    return () => {
      current = false;
    };
  }, [pathname]);

  if (who === 'unknown') return <div className="min-h-10" aria-hidden />;
  return (
    <nav aria-label={t('nav.account')} className="flex items-center gap-gutter-xs">
      {who === 'out' ? (
        <>
          <Link href="/login" className={link}>
            {t('nav.login')}
          </Link>
          <Link href="/register" className={link}>
            {t('nav.register')}
          </Link>
        </>
      ) : (
        <>
          <Link href="/account" className={link}>
            {t('nav.myAccount')}
          </Link>
          <button type="button" onClick={() => void logout()} disabled={busy} className={link}>
            {busy ? t('auth.ready.loggingOut') : t('nav.logout')}
          </button>
        </>
      )}
    </nav>
  );
}
