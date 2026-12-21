import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { HeaderAccount } from './header-account';
import { LanguageSwitcher } from './language-switcher';

export async function SiteHeader() {
  const t = await getTranslations('brand');
  return (
    <header className="border-b border-outline-variant bg-surface-container-lowest">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm md:px-gutter-xl">
        <Link href="/" className="font-display text-title-lg text-primary">
          {t('name')}
        </Link>
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <HeaderAccount />
          <LanguageSwitcher />
        </div>
      </div>
    </header>
  );
}
