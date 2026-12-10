import type { Message } from '../types/chat';

export const GROUP_GAP_MS = 5 * 60_000;

export const timestampOf = (m: Pick<Message, 'created_at'>) => new Date(m.created_at).getTime();

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export const isSameDay = (a: string | Date, b: string | Date) => {
  const x = new Date(a);
  const y = new Date(b);
  return (
    x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate()
  );
};

const yesterday = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d;
};

/** "Today", "Yesterday", a weekday for the last week, otherwise a short date. */
export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (isSameDay(d, now)) return 'Today';
  if (isSameDay(d, yesterday())) return 'Yesterday';
  if ((now.getTime() - d.getTime()) / 86_400_000 < 6) {
    return d.toLocaleDateString([], { weekday: 'long' });
  }
  return d.toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

/** Compact timestamp for the chat list. */
export function listTime(iso: string): string {
  const d = new Date(iso);
  if (isSameDay(d, new Date())) return formatTime(iso);
  if (isSameDay(d, yesterday())) return 'Yesterday';
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u200d|\ufe0f)+$/u;

/** True for short messages made only of emoji, which are shown large without a bubble. */
export function isEmojiOnly(text: string): boolean {
  const t = text.replace(/\s+/g, '');
  return t.length > 0 && Array.from(t).length <= 8 && EMOJI_ONLY.test(t);
}

/** One-line preview used in the chat list and reply quotes. */
export function previewOf(m: Message | null | undefined): string {
  if (!m) return '';
  if (m.is_view_once && !m.viewed_at) return '📷 View-once photo';
  if (m.is_view_once && m.viewed_at && !m.image_path && !m.image_url) return '📷 Photo opened';
  if (m.audio_path || m.audio_url) return m.text ? `🎙️ ${m.text}` : '🎙️ Voice message';
  if (m.file_path || m.file_url) return `📎 ${m.file_name || 'File'}`;
  if (m.image_path || m.image_url) return m.text ? `📷 ${m.text}` : '📷 Photo';
  return m.text;
}

/** Formats millisecond durations as m:ss for voice recording and playback. */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** Formats a last-seen ISO timestamp into concise human text (e.g. "last seen 5m ago"). */
export function formatLastSeen(iso: string | null | undefined): string {
  if (!iso) return 'Offline';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return 'Offline';
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'last seen just now';
  if (mins < 60) return `last seen ${mins}m ago`;
  const d = new Date(ts);
  if (isSameDay(d, new Date())) return `last seen today at ${formatTime(iso)}`;
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameDay(d, yesterday)) return `last seen yesterday at ${formatTime(iso)}`;
  return `last seen ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
}

/** Formats attachment byte counts cleanly in B, KB, or MB. */
export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Extracts a short uppercase extension badge (e.g. PY, CPP, HTML, CSS) for file attachments. */
export function fileExtensionBadge(name: string | null | undefined): string {
  const clean = name?.trim() ?? '';
  const dot = clean.lastIndexOf('.');
  if (dot <= 0 || dot === clean.length - 1) return 'File';
  const ext = clean.slice(dot + 1).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return ext ? ext.slice(0, 6) : 'File';
}
