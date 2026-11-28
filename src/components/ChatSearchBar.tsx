import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, Search, X } from 'lucide-react';
import { formatTime, previewOf } from '../lib/format';
import type { Message } from '../types/chat';

interface Props {
  loadedMatches: string[];
  matchPos: number;
  query: string;
  onQueryChange: (q: string) => void;
  onStepMatch: (delta: number) => void;
  onSearchHistory: (q: string) => Promise<Message[]>;
  onJumpToMessage: (id: string) => void;
  onClose: () => void;
}

export default function ChatSearchBar({
  loadedMatches,
  matchPos,
  query,
  onQueryChange,
  onStepMatch,
  onSearchHistory,
  onJumpToMessage,
  onClose,
}: Props) {
  const [serverResults, setServerResults] = useState<Message[]>([]);
  const [searching, setSearching] = useState(false);

  const clean = query.trim();

  useEffect(() => {
    if (clean.length < 2) {
      setServerResults([]);
      setSearching(false);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      const rows = await onSearchHistory(clean);
      if (alive) {
        setServerResults(rows);
        setSearching(false);
      }
    }, 280);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [clean, onSearchHistory]);

  const loadedSet = new Set(loadedMatches);
  const olderResults = serverResults.filter((m) => !loadedSet.has(m.id));

  return (
    <div className="bg-surface border-b border-line z-10">
      <div className="px-3 sm:px-5 py-2 flex items-center gap-2">
        <Search className="w-4 h-4 text-muted shrink-0" />
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Search messages…"
          aria-label="Search in chat"
          className="min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none"
        />
        {searching && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted shrink-0" />}
        {clean && (
          <span className="text-xs font-medium text-muted tabular-nums shrink-0">
            {loadedMatches.length
              ? `${matchPos + 1}/${loadedMatches.length}${olderResults.length ? ` (+${olderResults.length} older)` : ''}`
              : serverResults.length
                ? `${serverResults.length} older`
                : '0 results'}
          </span>
        )}
        <button
          type="button"
          disabled={loadedMatches.length === 0}
          onClick={() => onStepMatch(1)}
          aria-label="Previous match"
          className="p-1.5 rounded-lg bg-elevated hover:bg-elevated-hover disabled:opacity-40 text-secondary"
        >
          <ChevronUp className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={loadedMatches.length === 0}
          onClick={() => onStepMatch(-1)}
          aria-label="Next match"
          className="p-1.5 rounded-lg bg-elevated hover:bg-elevated-hover disabled:opacity-40 text-secondary"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close search"
          className="p-1.5 rounded-lg hover:bg-elevated text-muted hover:text-ink"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {olderResults.length > 0 && (
        <div className="max-h-40 overflow-y-auto border-t border-line bg-elevated/50 px-3 sm:px-5 py-1.5 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
            Older matches (tap or scroll up to load)
          </p>
          {olderResults.slice(0, 8).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onJumpToMessage(m.id)}
              className="w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-xs hover:bg-surface"
            >
              <span className="min-w-0 truncate text-ink">
                <span className="font-semibold mr-1">@{m.sender_name}:</span>
                {previewOf(m)}
              </span>
              <span className="text-[11px] text-muted shrink-0">{formatTime(m.created_at)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
