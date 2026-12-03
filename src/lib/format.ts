// تنسيق الأرقام والتواريخ. الأرقام غربية (0-9) في كل اللغات (A16).
import type { Currency } from './types';

export function localeFor(lang: string): string {
  if (lang === 'en') return 'en-GB';
  if (lang === 'fr') return 'fr-FR-u-nu-latn';
  return 'ar-u-nu-latn';
}

export function fmtNumber(n: number | string | null | undefined, maxFraction = 2): string {
  const v = typeof n === 'string' ? Number(n) : n ?? 0;
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: maxFraction }).format(v);
}

/** الأوقية الجديدة = القديمة ÷ 10 (A1) */
export const toNewUm = (oldUm: number | string) => Number(oldUm) / 10;

export function fmtDateTime(iso: string | null | undefined, lang: string): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(localeFor(lang), {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso));
}

export function fmtDate(iso: string | null | undefined, lang: string): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(localeFor(lang), { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(iso));
}

export function fmtTime(iso: string, lang: string): string {
  return new Intl.DateTimeFormat(localeFor(lang), { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

export const otherCurrency = (c: Currency): Currency => (c === 'RUB' ? 'UM' : 'RUB');

/** wa.me يحتاج الرقم بدون + */
export const whatsappLink = (phone: string) => `https://wa.me/${phone.replace(/[^0-9]/g, '')}`;

export const shortId = (id: string | null | undefined) => (id ? id.slice(0, 8) : '—');

/** "منذ 5 دقائق" بلغة المستخدم */
export function fmtAgo(iso: string, lang: string): string {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(localeFor(lang), { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
}

/** اختصار الأرقام الكبيرة: 12,400 ← 12.4K */
export function fmtCompact(n: number, lang: string): string {
  return new Intl.NumberFormat(lang === 'ar' ? 'ar-u-nu-latn' : lang, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}
