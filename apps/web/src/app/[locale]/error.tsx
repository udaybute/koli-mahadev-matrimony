'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@kmm/ui';

/** Shown for unexpected rendering errors. Never shows error details to the member. */
export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('pages');
  return (
    <section
      role="alert"
      className="mx-auto max-w-[1240px] px-gutter-md py-section-lg md:px-gutter-xl"
    >
      <h1 className="text-headline-lg text-primary">{t('errorTitle')}</h1>
      <p className="mt-gutter-sm text-body-lg text-on-surface-variant">{t('errorBody')}</p>
      <Button className="mt-gutter-lg" onClick={reset}>
        {t('tryAgain')}
      </Button>
    </section>
  );
}
