// عرض صور الجواز ولقطات الشاشة: كبيرة، مع تكبير وتدوير (03 §4)
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './ui';

export function ImageViewer({ src, onClose }: { src: string | null; onClose: () => void }) {
  const { t } = useTranslation();
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    setZoom(1);
    setRotation(0);
  }, [src]);

  useEffect(() => {
    if (!src) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [src, onClose]);

  if (!src) return null;
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-slate-950/95">
      <div className="flex flex-wrap items-center justify-center gap-2 p-3">
        <Button size="sm" onClick={() => setZoom((z) => Math.min(z + 0.5, 5))}>{t('viewer.zoomIn')} +</Button>
        <Button size="sm" onClick={() => setZoom((z) => Math.max(z - 0.5, 0.5))}>{t('viewer.zoomOut')} −</Button>
        <Button size="sm" onClick={() => setRotation((r) => (r + 90) % 360)}>{t('viewer.rotate')} ⟳</Button>
        <Button size="sm" onClick={() => { setZoom(1); setRotation(0); }}>{t('viewer.reset')}</Button>
        <Button size="sm" variant="danger" onClick={onClose}>{t('common.close')} ✕</Button>
      </div>
      <div className="flex-1 overflow-auto" onClick={onClose}>
        <div className="flex min-h-full min-w-full items-center justify-center p-4">
          <img
            src={src}
            alt=""
            onClick={(e) => e.stopPropagation()}
            className="max-h-[80vh] max-w-full select-none transition-transform duration-150"
            style={{ transform: `rotate(${rotation}deg) scale(${zoom})`, transformOrigin: 'center' }}
            draggable={false}
          />
        </div>
      </div>
    </div>
  );
}

/** شبكة مصغّرات تفتح العارض */
export function ImageGrid({ urls }: { urls: string[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {urls.map((url, i) => (
          <button key={url} onClick={() => setOpen(url)} className="group relative overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200">
            <img src={url} alt={t('viewer.photo', { n: i + 1 })} className="h-64 w-full object-contain transition-transform group-hover:scale-[1.02]" />
            <span className="absolute start-2 top-2 rounded bg-slate-900/70 px-2 py-0.5 text-xs text-white">{t('viewer.photo', { n: i + 1 })}</span>
          </button>
        ))}
      </div>
      <ImageViewer src={open} onClose={() => setOpen(null)} />
    </>
  );
}
