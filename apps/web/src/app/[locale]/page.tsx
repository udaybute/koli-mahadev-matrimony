import { getTranslations, setRequestLocale } from 'next-intl/server';
import { buttonVariants, cn, Icon } from '@kmm/ui';
import { Link } from '@/i18n/navigation';

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('home');

  return (
    <section className="mx-auto max-w-[1240px] px-gutter-md py-section-sm md:px-gutter-xl md:py-section-lg">
      <h1 className="max-w-3xl text-display-lg-mobile text-primary md:text-display-lg">
        {t('title')}
      </h1>
      <p className="mt-gutter-md max-w-2xl text-body-lg text-on-surface-variant">{t('subtitle')}</p>
      <div className="mt-gutter-lg">
        <Link href="/register" className={cn(buttonVariants({ size: 'lg' }))}>
          {t('cta')}
          <Icon name="arrow_forward" />
        </Link>
      </div>
    </section>
  );
}
