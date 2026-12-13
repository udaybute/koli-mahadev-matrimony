import { getTranslations } from 'next-intl/server';
import type { OtpPurposeInput } from '@kmm/validation';
import { Icon } from '@kmm/ui';
import { Link } from '@/i18n/navigation';
import { MobileEntryForm } from './mobile-entry-form';

/** Register and login look alike and differ only in words and in the link to the other one. */
export async function MobileEntryScreen({ purpose }: { purpose: OtpPurposeInput }) {
  const t = await getTranslations('auth');
  const signup = purpose === 'SIGNUP';
  const copy = signup ? 'register' : 'login';

  return (
    <div className="mx-auto flex w-full max-w-[520px] flex-col gap-gutter-md px-gutter-md py-gutter-xl md:py-section-sm">
      <Link
        href="/"
        className="inline-flex min-h-11 w-fit items-center gap-1 text-label-md text-on-surface hover:text-primary"
      >
        <Icon name="arrow_back" className="text-[20px]" />
        {t('back')}
      </Link>

      <div className="flex flex-col gap-gutter-xs">
        <h1 className="text-headline-lg-mobile text-on-surface md:text-headline-lg">
          {t(`${copy}.title`)}
        </h1>
        <p className="text-body-md text-on-surface-variant">{t(`${copy}.subtitle`)}</p>
      </div>

      <MobileEntryForm purpose={purpose} />

      <div className="flex items-start gap-2 rounded-md border border-outline-variant bg-surface-container-low p-gutter-sm">
        <Icon name={signup ? 'lock' : 'sms'} className="mt-0.5 shrink-0 text-[18px] text-primary" />
        <p className="text-body-sm text-on-surface-variant">
          {signup ? t('register.privacyNote') : t('login.hint')}
        </p>
      </div>

      <p className="border-t border-outline-variant pt-gutter-sm text-center text-body-sm text-on-surface-variant">
        {signup ? t('register.haveAccount') : t('login.newHere')}{' '}
        <Link
          href={signup ? '/login' : '/register'}
          className="font-medium text-primary underline underline-offset-2"
        >
          {signup ? t('register.loginLink') : t('login.registerLink')}
        </Link>
      </p>

      <p className="text-center text-body-sm text-on-surface-variant">
        {t.rich('legalNotice', {
          terms: (chunks) => (
            <Link href="/terms" className="text-primary underline underline-offset-2">
              {chunks}
            </Link>
          ),
          privacy: (chunks) => (
            <Link href="/privacy" className="text-primary underline underline-offset-2">
              {chunks}
            </Link>
          ),
        })}
      </p>
    </div>
  );
}
