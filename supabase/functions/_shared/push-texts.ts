// نصوص الإشعارات بلغة المستلم (profiles.language). الأرقام غربية دائماً (A16).

export type Lang = 'ar' | 'en' | 'fr';
export type PushEvent =
  | 'new_message' | 'new_offer'
  | 'trade_started' | 'trade_confirmed' | 'trade_completed'
  | 'trade_rejected' | 'trade_cancelled' | 'trade_expired'
  | 'verification_approved' | 'verification_rejected';

export type PushData = {
  trade_id?: string;
  offer_id?: string;
  name?: string;
  type?: 'text' | 'image' | 'voice';
  preview?: string | null;
  reason?: string;
  // يملؤها send-push للعرض الجديد
  amount?: number;
  currency?: 'RUB' | 'UM';
  rate?: number;
};

export type PushMessage = { title: string; body: string; url: string; tag: string };

const num = (n: number | undefined) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(n ?? 0);

const currencyName: Record<Lang, Record<'RUB' | 'UM', string>> = {
  ar: { RUB: 'روبل', UM: 'أوقية' },
  en: { RUB: 'RUB', UM: 'UM' },
  fr: { RUB: 'RUB', UM: 'UM' },
};

type T = Record<Lang, (d: PushData) => { title: string; body: string }>;

const texts: Record<PushEvent, T> = {
  new_message: {
    ar: (d) => ({ title: d.name ?? 'حوّلي', body: d.type === 'image' ? '📷 صورة' : d.type === 'voice' ? '🎤 رسالة صوتية' : d.preview ?? '' }),
    en: (d) => ({ title: d.name ?? 'Hawwili', body: d.type === 'image' ? '📷 Photo' : d.type === 'voice' ? '🎤 Voice message' : d.preview ?? '' }),
    fr: (d) => ({ title: d.name ?? 'Hawwili', body: d.type === 'image' ? '📷 Photo' : d.type === 'voice' ? '🎤 Message vocal' : d.preview ?? '' }),
  },
  new_offer: {
    ar: (d) => ({ title: 'عرض جديد', body: `${num(d.amount)} ${currencyName.ar[d.currency ?? 'RUB']} بسعر ${num(d.rate)}` }),
    en: (d) => ({ title: 'New offer', body: `${num(d.amount)} ${currencyName.en[d.currency ?? 'RUB']} at ${num(d.rate)}` }),
    fr: (d) => ({ title: 'Nouvelle offre', body: `${num(d.amount)} ${currencyName.fr[d.currency ?? 'RUB']} au taux de ${num(d.rate)}` }),
  },
  trade_started: {
    ar: (d) => ({ title: 'صفقة جديدة', body: `${d.name} بدأ صفقة على عرضك` }),
    en: (d) => ({ title: 'New trade', body: `${d.name} started a trade on your offer` }),
    fr: (d) => ({ title: 'Nouvelle transaction', body: `${d.name} a commencé une transaction sur votre offre` }),
  },
  trade_confirmed: {
    ar: (d) => ({ title: 'تأكيد', body: `${d.name} أكّد الصفقة` }),
    en: (d) => ({ title: 'Confirmed', body: `${d.name} confirmed the trade` }),
    fr: (d) => ({ title: 'Confirmée', body: `${d.name} a confirmé la transaction` }),
  },
  trade_completed: {
    ar: () => ({ title: 'اكتملت الصفقة ✔', body: 'أكّد الطرفان الصفقة' }),
    en: () => ({ title: 'Trade completed ✔', body: 'Both sides confirmed the trade' }),
    fr: () => ({ title: 'Transaction terminée ✔', body: 'Les deux parties ont confirmé' }),
  },
  trade_rejected: {
    ar: (d) => ({ title: 'رُفضت الصفقة', body: `${d.name} رفض الصفقة` }),
    en: (d) => ({ title: 'Trade rejected', body: `${d.name} rejected the trade` }),
    fr: (d) => ({ title: 'Transaction refusée', body: `${d.name} a refusé la transaction` }),
  },
  trade_cancelled: {
    ar: (d) => ({ title: 'أُلغيت الصفقة', body: `${d.name} ألغى الصفقة` }),
    en: (d) => ({ title: 'Trade cancelled', body: `${d.name} cancelled the trade` }),
    fr: (d) => ({ title: 'Transaction annulée', body: `${d.name} a annulé la transaction` }),
  },
  trade_expired: {
    ar: () => ({ title: 'انتهت المهلة', body: 'انتهت مهلة الـ 30 دقيقة للصفقة' }),
    en: () => ({ title: 'Time is up', body: 'The 30-minute trade window has ended' }),
    fr: () => ({ title: 'Délai expiré', body: 'Le délai de 30 minutes est terminé' }),
  },
  verification_approved: {
    ar: () => ({ title: 'حوّلي', body: 'تم توثيق حسابك ✔' }),
    en: () => ({ title: 'Hawwili', body: 'Your account is verified ✔' }),
    fr: () => ({ title: 'Hawwili', body: 'Votre compte est vérifié ✔' }),
  },
  verification_rejected: {
    ar: (d) => ({ title: 'حوّلي', body: `طلب التوثيق مرفوض: ${d.reason ?? ''}` }),
    en: (d) => ({ title: 'Hawwili', body: `Verification rejected: ${d.reason ?? ''}` }),
    fr: (d) => ({ title: 'Hawwili', body: `Vérification refusée : ${d.reason ?? ''}` }),
  },
};

/**
 * روابط الإشعارات (يجب أن تطابق مسارات موقع المستخدمين):
 *   /chat/{trade_id}   المحادثة
 *   /?offer={offer_id} الرئيسية مع العرض
 *   /profile           الملف الشخصي
 */
function urlFor(event: PushEvent, d: PushData): { url: string; tag: string } {
  if (event === 'new_offer') return { url: `/?offer=${d.offer_id}`, tag: `offer:${d.offer_id}` };
  if (event === 'verification_approved' || event === 'verification_rejected') return { url: '/profile', tag: 'verification' };
  return { url: `/chat/${d.trade_id}`, tag: `chat:${d.trade_id}` };
}

export function isPushEvent(e: unknown): e is PushEvent {
  return typeof e === 'string' && e in texts;
}

export function buildMessage(event: PushEvent, lang: string, data: PushData): PushMessage {
  const l: Lang = lang === 'en' || lang === 'fr' ? lang : 'ar';
  return { ...texts[event][l](data), ...urlFor(event, data) };
}
