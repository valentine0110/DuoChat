const DRAFT_PREFIX = 'duochat_draft:';
const OUTBOX_PREFIX = 'duochat_outbox:';

export interface PersistedOutboxItem {
  localId: string;
  text: string;
  replyToId: string | null;
  replyToText: string | null;
  replyToSender: string | null;
  createdAt: string;
}

export function loadDraft(conversationId: string): string {
  try {
    return localStorage.getItem(`${DRAFT_PREFIX}${conversationId}`) ?? '';
  } catch {
    return '';
  }
}

export function saveDraft(conversationId: string, text: string): void {
  try {
    const key = `${DRAFT_PREFIX}${conversationId}`;
    if (text.trim()) localStorage.setItem(key, text.slice(0, 4000));
    else localStorage.removeItem(key);
  } catch {
    /* ignore storage quota errors */
  }
}

export function loadOutbox(conversationId: string): PersistedOutboxItem[] {
  try {
    const raw = localStorage.getItem(`${OUTBOX_PREFIX}${conversationId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PersistedOutboxItem[]) : [];
  } catch {
    return [];
  }
}

export function saveOutbox(conversationId: string, items: PersistedOutboxItem[]): void {
  try {
    const key = `${OUTBOX_PREFIX}${conversationId}`;
    if (items.length === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(items.slice(0, 25)));
  } catch {
    /* ignore storage quota errors */
  }
}
