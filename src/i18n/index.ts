import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ar from './locales/ar.json';
import en from './locales/en.json';
import fr from './locales/fr.json';

export const LANGS = ['ar', 'en', 'fr'] as const;
export type Lang = (typeof LANGS)[number];

const STORAGE_KEY = 'hawwili-committee-lang';

function storedLang(): Lang {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'ar' || v === 'en' || v === 'fr') return v;
  } catch {
    /* التخزين غير متاح */
  }
  return 'ar';
}

/** اتجاه الصفحة كلها يتبع اللغة، بدون إعادة تحميل */
function applyDocumentLang(lang: string) {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
}

i18n.use(initReactI18next).init({
  resources: { ar: { translation: ar }, en: { translation: en }, fr: { translation: fr } },
  lng: storedLang(),
  fallbackLng: 'ar',
  interpolation: { escapeValue: false },
});

applyDocumentLang(i18n.language);
i18n.on('languageChanged', (lang) => {
  applyDocumentLang(lang);
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* تجاهل */
  }
});

export default i18n;
