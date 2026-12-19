import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { buttonVariants, cn } from '@kmm/ui';
import { Link } from '@/i18n/navigation';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'auth' });
  return { title: t('ready.title'), robots: { index: false, follow: false } };
}

/**
 * Minimal "account ready" page so the signup journey has an end. The full screen (design
 * 05_account_ready, with the step into profile creation) arrives with the profile milestone.
 */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'auth' });
  return (
    <div className="mx-auto flex w-full max-w-[520px] flex-col gap-gutter-md px-gutter-md py-gutter-xl md:py-section-sm">
      <div className="flex flex-col gap-gutter-xs">
        <h1 className="text-headline-lg-mobile text-on-surface md:text-headline-lg">
          {t('ready.title')}
        </h1>
        <p className="text-body-md text-on-surface-variant">{t('ready.body')}</p>
      </div>
      <Link href="/" className={cn(buttonVariants({ size: 'lg' }), 'w-full')}>
        {t('ready.home')}
      </Link>
    </div>
  );
}
