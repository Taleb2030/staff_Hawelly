// محادثة البلاغ (قراءة فقط): نفس شكل محادثة المستخدمين.
// صاحب العرض في جهة، والطرف الآخر في الجهة المقابلة. رسائل النظام في المنتصف.
import { Fragment, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fmtDate, fmtTime } from '../lib/format';
import type { Message } from '../lib/types';
import { ImageViewer } from './ImageViewer';
import { cx, Empty } from './ui';
import { textDir } from '../lib/textDir';

type Props = {
  messages: Message[];
  mediaUrls: Record<string, string>;
  ownerId: string;
  names: Record<string, string>;
};

function dayKey(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function ChatView({ messages, mediaUrls, ownerId, names }: Props) {
  const { t, i18n } = useTranslation();
  const [viewer, setViewer] = useState<string | null>(null);
  const byId = useMemo(() => Object.fromEntries(messages.map((m) => [m.id, m])), [messages]);

  const dayLabel = (iso: string) => {
    const today = new Date();
    const yesterday = new Date(Date.now() - 86_400_000);
    if (dayKey(iso) === dayKey(today.toISOString())) return t('chat.today');
    if (dayKey(iso) === dayKey(yesterday.toISOString())) return t('chat.yesterday');
    return fmtDate(iso, i18n.language);
  };

  const preview = (m: Message) =>
    m.type === 'image' ? `📷 ${t('chat.image')}` : m.type === 'voice' ? `🎤 ${t('chat.voice')}` : (m.body ?? '').slice(0, 80);

  if (messages.length === 0) return <Empty>{t('chat.empty')}</Empty>;

  return (
    <div className="space-y-2 rounded-xl chat-wallpaper p-3">
      {messages.map((m, i) => {
        const newDay = i === 0 || dayKey(messages[i - 1].created_at) !== dayKey(m.created_at);
        const separator = newDay && (
          <div className="flex justify-center py-1">
            <span className="rounded-full bg-surface/80 px-3 py-0.5 text-xs text-foreground-2 shadow-sm">{dayLabel(m.created_at)}</span>
          </div>
        );

        if (m.type === 'system') {
          return (
            <Fragment key={m.id}>
              {separator}
              <div id={`msg-${m.id}`} className="flex justify-center">
                <span className="rounded-lg bg-surface-2/90 px-3 py-1 text-xs text-foreground-2">
                  {t(`system.${m.system_event}`, { defaultValue: m.system_event ?? '' })} · <span className="ltr-nums">{fmtTime(m.created_at, i18n.language)}</span>
                </span>
              </div>
            </Fragment>
          );
        }

        const isOwner = m.sender_id === ownerId;
        const replied = m.reply_to_id ? byId[m.reply_to_id] : undefined;
        return (
          <Fragment key={m.id}>
            {separator}
            <div id={`msg-${m.id}`} className={cx('flex', isOwner ? 'justify-start' : 'justify-end')}>
              <div className={cx('max-w-[85%] rounded-xl px-3 py-2 shadow-sm sm:max-w-[70%]', isOwner ? 'bg-chat-theirs' : 'bg-chat-mine')}>
                <div className="mb-0.5 text-xs font-semibold text-link">{names[m.sender_id ?? ''] ?? '—'}</div>

                {replied && (
                  <a href={`#msg-${replied.id}`} className="mb-1 block rounded-md border-s-4 border-primary bg-foreground/5 px-2 py-1 text-xs text-foreground-2">
                    <span className="font-medium">{t('chat.replyTo')} {names[replied.sender_id ?? ''] ?? ''}</span>
                    <span dir={textDir(replied.body)} className="block truncate text-start">{preview(replied)}</span>
                  </a>
                )}

                {m.type === 'text' && <p dir={textDir(m.body)} className="whitespace-pre-wrap break-words text-start text-sm text-foreground">{m.body}</p>}

                {m.type === 'image' && m.media_path && (
                  mediaUrls[m.media_path] ? (
                    <button onClick={() => setViewer(mediaUrls[m.media_path!])} className="block">
                      <img src={mediaUrls[m.media_path]} alt={t('chat.image')} className="max-h-72 rounded-lg object-contain" />
                    </button>
                  ) : (
                    <span className="text-sm text-muted">📷 {t('chat.image')}</span>
                  )
                )}

                {m.type === 'voice' && m.media_path && (
                  <div className="flex items-center gap-2">
                    {/* Safari يسجّل audio/mp4 و Chrome audio/webm. المتصفح يشغّل ما يدعمه. */}
                    <audio controls preload="metadata" src={mediaUrls[m.media_path]} className="h-10 max-w-64" />
                    {m.duration_sec != null && <span className="ltr-nums text-xs text-muted">{Math.floor(m.duration_sec / 60)}:{String(m.duration_sec % 60).padStart(2, '0')}</span>}
                  </div>
                )}

                <div className="mt-1 flex items-center justify-end gap-1 text-[11px] text-chat-meta">
                  <span className="ltr-nums">{fmtTime(m.created_at, i18n.language)}</span>
                  <span className={m.read_at ? 'text-verified' : ''}>{m.read_at ? '✓✓' : '✓'}</span>
                </div>
              </div>
            </div>
          </Fragment>
        );
      })}
      <ImageViewer src={viewer} onClose={() => setViewer(null)} />
    </div>
  );
}
