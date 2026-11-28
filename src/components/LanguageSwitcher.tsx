import { useTranslation } from 'react-i18next';
import { LANGS } from '../i18n';
import { cx } from './ui';

const SHORT: Record<string, string> = { ar: 'ع', en: 'EN', fr: 'FR' };

export function LanguageSwitcher({ className }: { className?: string }) {
  const { t, i18n } = useTranslation();
  return (
    <div className={cx('inline-flex rounded-lg bg-slate-100 p-0.5', className)} role="group" aria-label="language">
      {LANGS.map((l) => (
        <button
          key={l}
          onClick={() => i18n.changeLanguage(l)}
          title={t(`lang.${l}`)}
          className={cx(
            'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
            i18n.language === l ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800',
          )}
        >
          {SHORT[l]}
        </button>
      ))}
    </div>
  );
}
