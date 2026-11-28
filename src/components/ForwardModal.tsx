import { Forward, Loader2, X } from 'lucide-react';
import Avatar from './Avatar';
import type { ChatSummary } from '../types/chat';

interface Props {
  chats: ChatSummary[];
  forwardingToId: string | null;
  onSelect: (chat: ChatSummary) => void;
  onClose: () => void;
}

export default function ForwardModal({ chats, forwardingToId, onSelect, onClose }: Props) {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={() => !forwardingToId && onClose()}
      role="presentation"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Forward message"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm rounded-t-[1.5rem] sm:rounded-[1.5rem] border border-line-strong bg-surface p-5 shadow-2xl animate-sheet space-y-3"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-ink flex items-center gap-2">
            <Forward className="w-4 h-4 text-accent-fg" />
            Forward to…
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg hover:bg-elevated text-muted hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="max-h-64 overflow-y-auto space-y-1.5">
          {chats.map((c) => {
            const name = c.partner?.display_name || `@${c.partner?.username ?? 'Chat'}`;
            const busy = forwardingToId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                disabled={Boolean(forwardingToId)}
                onClick={() => onSelect(c)}
                className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-elevated hover:bg-elevated-hover border border-line text-left transition disabled:opacity-60"
              >
                <Avatar name={c.partner?.username ?? '?'} url={c.partner?.avatar_url} size="sm" />
                <span className="min-w-0 flex-1 text-sm font-semibold text-ink truncate">{name}</span>
                {busy && <Loader2 className="w-4 h-4 animate-spin text-accent-fg" />}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
