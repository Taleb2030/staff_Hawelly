// زر اللغة: زر واحد صغير (🌐 + اللغة الحالية) يفتح قائمة. اللغات مخفية حتى الضغط.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LANGS } from '../i18n';
import { cx } from './ui';

const SHORT: Record<string, string> = { ar: 'ع', en: 'EN', fr: 'FR' };

/** up: تفتح القائمة للأعلى. align: من أي طرف تمتد القائمة. compact: الكرة الأرضية والرمز فقط (للشريط الضيق) */
export function LanguageSwitcher({ className, up, align = 'end', compact }: { className?: string; up?: boolean; align?: 'start' | 'end'; compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = (LANGS as readonly string[]).includes(i18n.language) ? i18n.language : 'ar';

  // إغلاق عند الضغط خارج القائمة أو Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={root} className={cx('relative inline-block', className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('common.language')}
        className={cx('flex h-10 items-center gap-1.5 rounded-full bg-surface-2 text-sm font-semibold text-foreground-2 ring-1 ring-border/60 transition-colors hover:text-foreground', compact ? 'px-2.5' : 'px-3')}
      >
        <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" />
        </svg>
        <span>{SHORT[current]}</span>
        <svg viewBox="0 0 24 24" className={cx('size-3.5 transition-transform', open && 'rotate-180', compact && 'hidden')} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d={up ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} />
        </svg>
      </button>

      {open && (
        <div
          role="menu"
          className={cx(
            'absolute z-40 min-w-36 overflow-hidden rounded-2xl bg-surface p-1 shadow-float ring-1 ring-border/70',
            align === 'start' ? 'start-0' : 'end-0',
            up ? 'bottom-full mb-2' : 'top-full mt-2',
          )}
        >
          {LANGS.map((l) => (
            <button
              key={l}
              type="button"
              role="menuitemradio"
              aria-checked={l === current}
              onClick={() => { i18n.changeLanguage(l); setOpen(false); }}
              className={cx(
                'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                l === current ? 'bg-primary-soft text-link' : 'text-foreground hover:bg-surface-2',
              )}
            >
              <span>{t(`lang.${l}`)}</span>
              {l === current && (
                <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m3 8.5 3 3 7-7" /></svg>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
