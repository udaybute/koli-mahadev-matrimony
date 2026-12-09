'use client';

import { useLocale, useTranslations } from 'next-intl';
import { LOCALES, LOCALE_LABELS } from '@kmm/constants';
import { Icon, cn } from '@kmm/ui';
import { Link, usePathname } from '@/i18n/navigation';

/** Plain links (not a dropdown), so the control works without JavaScript and is easy to test. */
export function LanguageSwitcher() {
  const current = useLocale();
  const pathname = usePathname();
  const t = useTranslations('nav');

  return (
    <nav aria-label={t('language')} className="flex items-center gap-gutter-xs">
      <Icon name="language" className="text-on-surface-variant" />
      <ul className="flex items-center gap-gutter-xs">
        {LOCALES.map((locale) => (
          <li key={locale}>
            <Link
              href={pathname}
              locale={locale}
              hrefLang={locale}
              lang={locale}
              aria-current={locale === current ? 'true' : undefined}
              className={cn(
                'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-gutter-sm text-label-lg',
                locale === current
                  ? 'bg-primary-container text-on-primary-container'
                  : 'text-on-surface-variant hover:bg-surface-container',
              )}
            >
              {LOCALE_LABELS[locale]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
