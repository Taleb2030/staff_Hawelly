import { useTranslation } from 'react-i18next';
import { LANGS } from '../i18n';
import { cx } from './ui';

const SHORT: Record<string, string> = { ar: 'ع', en: 'EN', fr: 'FR' };

export function LanguageSwitcher({ className }: { className?: string }) {
  const { t, i18n } = useTranslation();
  return (
    <div className={cx('inline-flex rounded-lg bg-surface-2 p-0.5', className)} role="group" aria-label="language">
      {LANGS.map((l) => (
        <button
          key={l}
          onClick={() => i18n.changeLanguage(l)}
          title={t(`lang.${l}`)}
          className={cx(
            'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
            i18n.language === l ? 'bg-surface text-foreground shadow-sm' : 'text-muted hover:text-foreground',
          )}
        >
          {SHORT[l]}
        </button>
      ))}
    </div>
  );
}
