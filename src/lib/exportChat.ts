import { formatDuration, previewOf } from './format';
import type { Message } from '../types/chat';

/** Formats messages cleanly for plain-text or JSON download backups. */
export function formatChatExport(
  messages: Message[],
  partnerUsername: string,
  format: 'txt' | 'json'
): { content: string; mime: string; filename: string } {
  const cleanPartner = partnerUsername.replace(/[^a-zA-Z0-9._-]/g, '_') || 'chat';
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (format === 'json') {
    const rows = messages.map((m) => ({
      id: m.id,
      sender: m.sender_name,
      text: m.text,
      has_image: Boolean(m.image_path || m.image_url),
      has_voice: Boolean(m.audio_path || m.audio_url),
      audio_duration_ms: m.audio_duration_ms ?? null,
      file_name: m.file_name ?? null,
      reactions: m.reactions,
      is_edited: m.is_edited,
      created_at: m.created_at,
    }));
    return {
      content: JSON.stringify({ partner: partnerUsername, exported_at: new Date().toISOString(), messages: rows }, null, 2),
      mime: 'application/json;charset=utf-8',
      filename: `duochat-${cleanPartner}-${dateStamp}.json`,
    };
  }

  const lines = [
    `DuoChat export with @${partnerUsername} (${new Date().toLocaleString()})`,
    '----------------------------------------------------------------',
    ...messages.map((m) => {
      const ts = new Date(m.created_at).toLocaleString();
      const body =
        m.audio_path || m.audio_url
          ? `[Voice ${formatDuration(m.audio_duration_ms ?? 0)}]${m.text ? ` ${m.text}` : ''}`
          : m.file_name
            ? `[File: ${m.file_name}]${m.text ? ` ${m.text}` : ''}`
            : m.image_path || m.image_url
              ? `[Photo${m.is_view_once ? ' (view once)' : ''}]${m.text ? ` ${m.text}` : ''}`
              : previewOf(m);
      return `[${ts}] @${m.sender_name}: ${body}${m.is_edited ? ' (edited)' : ''}`;
    }),
  ];
  return {
    content: lines.join('\n'),
    mime: 'text/plain;charset=utf-8',
    filename: `duochat-${cleanPartner}-${dateStamp}.txt`,
  };
}

export function triggerTextDownload(content: string, mime: string, filename: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
