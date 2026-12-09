import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

export default async function NotFound() {
  const t = await getTranslations('pages');
  return (
    <section className="mx-auto max-w-[1240px] px-gutter-md py-section-lg md:px-gutter-xl">
      <h1 className="text-headline-lg text-primary">{t('notFoundTitle')}</h1>
      <p className="mt-gutter-sm text-body-lg text-on-surface-variant">{t('notFoundBody')}</p>
      <Link
        href="/"
        className="mt-gutter-lg inline-flex min-h-12 items-center rounded-full bg-primary px-gutter-xl text-label-lg text-on-primary hover:bg-primary-hover"
      >
        {t('goHome')}
      </Link>
    </section>
  );
}
