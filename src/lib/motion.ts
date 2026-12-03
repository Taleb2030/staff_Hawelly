// الحركة (GSAP): خفيفة وذات معنى، 150-400ms، وتتوقف تماماً عند "تقليل الحركة".
// كل الدوال تستخدم gsap.matchMedia حتى تُلغى الحركة تلقائياً لمن يفضّل ذلك.
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import gsap from 'gsap';

const MOTION_OK = '(prefers-reduced-motion: no-preference)';

gsap.defaults({ ease: 'power2.out', duration: 0.35 });

/** ظهور متتابع لعناصر القائمة عند أول تحميل فقط (لا يعيد الحركة مع كل تحديث مباشر) */
export function useStaggerIn(ref: RefObject<HTMLElement | null>, ready: boolean) {
  const done = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !ready || done.current) return;
    done.current = true;
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, () => {
      gsap.from(Array.from(el.children).slice(0, 12), {
        y: 14,
        autoAlpha: 0,
        stagger: 0.045,
        clearProps: 'transform,opacity,visibility',
      });
    });
    return () => mm.revert();
  }, [ref, ready]);
}

/** ظهور عنصر واحد (بطاقة، رأس صفحة) */
export function useFadeUp(ref: RefObject<HTMLElement | null>, deps: unknown[] = []) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mm = gsap.matchMedia();
    mm.add(MOTION_OK, () => {
      gsap.from(el, { y: 10, autoAlpha: 0, duration: 0.4, clearProps: 'transform,opacity,visibility' });
    });
    return () => mm.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** رقم يعدّ تصاعدياً حتى القيمة (للأسعار في بطاقة الرئيسية) */
export function useCountUp(value: number | null, duration = 0.8, from?: number): number | null {
  const [shown, setShown] = useState(from ?? value);
  const current = useRef(from ?? value ?? 0);
  useLayoutEffect(() => {
    if (value == null) { setShown(null); return; }
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || current.current === value) { current.current = value; setShown(value); return; }
    const obj = { v: current.current };
    const tween = gsap.to(obj, {
      v: value,
      duration,
      ease: 'power3.out',
      onUpdate: () => setShown(Math.round(obj.v * 100) / 100),
      onComplete: () => { current.current = value; setShown(value); },
    });
    return () => { current.current = obj.v; tween.kill(); };
  }, [value, duration]);
  return shown;
}

/** دخول النافذة: من الأسفل على الهاتف (نافذة سفلية)، وتكبير خفيف على الشاشات الكبيرة */
export function useSheetIn(panel: RefObject<HTMLElement | null>, backdrop: RefObject<HTMLElement | null>, open: boolean) {
  useLayoutEffect(() => {
    if (!open || !panel.current || !backdrop.current) return;
    const mm = gsap.matchMedia();
    mm.add({ mobile: '(max-width: 639px)', ok: MOTION_OK }, (ctx) => {
      if (!ctx.conditions?.ok) return;
      gsap.from(backdrop.current, { autoAlpha: 0, duration: 0.2, clearProps: 'opacity,visibility' });
      gsap.from(panel.current, ctx.conditions.mobile
        ? { yPercent: 100, duration: 0.38, ease: 'power3.out', clearProps: 'transform' }
        : { y: 16, scale: 0.97, autoAlpha: 0, duration: 0.28, clearProps: 'transform,opacity,visibility' });
    });
    return () => mm.revert();
  }, [open, panel, backdrop]);
}

/**
 * إمالة ثلاثية الأبعاد خفيفة تتبع المؤشر (كمبيوتر فقط، ومتوقفة عند "تقليل الحركة").
 * gsap.quickTo يعيد استخدام نفس الحركة بدل إنشاء واحدة مع كل حركة للفأرة.
 */
export function useTilt(ref: RefObject<HTMLElement | null>, max = 6) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mm = gsap.matchMedia();
    mm.add(`(hover: hover) and (pointer: fine) and ${MOTION_OK}`, () => {
      const rx = gsap.quickTo(el, 'rotationX', { duration: 0.4, ease: 'power3.out' });
      const ry = gsap.quickTo(el, 'rotationY', { duration: 0.4, ease: 'power3.out' });
      const move = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        rx(-py * max);
        ry(px * max);
      };
      const leave = () => { rx(0); ry(0); };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerleave', leave);
      return () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerleave', leave);
      };
    });
    return () => mm.revert();
  }, [ref, max]);
}
