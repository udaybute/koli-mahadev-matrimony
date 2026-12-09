import { getTranslations, setRequestLocale } from 'next-intl/server';

export default async function MaintenancePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('pages');
  return (
    <section className="mx-auto max-w-[1240px] px-gutter-md py-section-lg md:px-gutter-xl">
      <h1 className="text-headline-lg text-primary">{t('maintenanceTitle')}</h1>
      <p className="mt-gutter-sm text-body-lg text-on-surface-variant">{t('maintenanceBody')}</p>
    </section>
  );
}
