// اتجاه النص حسب أول حرف "قوي" فيه:
// عربي ← من اليمين (rtl)، لاتيني (فرنسي، إنجليزي) أو روسي ← من اليسار (ltr).
// النص الفارغ أو الأرقام والرموز فقط ← undefined (يتبع اتجاه الواجهة).
// نحسبه بأنفسنا بدل dir="auto" لأن بعض المتصفحات (خاصة Safari على iPhone) لا تطبقه على حقول الكتابة.

const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const LTR = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;

export function textDir(text: string | null | undefined): 'rtl' | 'ltr' | undefined {
  if (!text) return undefined;
  for (const ch of text) {
    if (RTL.test(ch)) return 'rtl';
    if (LTR.test(ch)) return 'ltr';
  }
  return undefined;
}
