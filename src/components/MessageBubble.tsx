import { useRef } from 'react';
import {
  AlertCircle,
  Check,
  CheckCheck,
  CheckSquare,
  Clock,
  Copy,
  Download,
  EyeOff,
  FileText,
  Forward,
  Mic,
  Pencil,
  Pin,
  PinOff,
  Reply,
  RotateCw,
  SmilePlus,
  Square,
  Trash2,
} from 'lucide-react';
import Linkified from './Linkified';
import EmojiPicker from './EmojiPicker';
import VoicePlayer from './VoicePlayer';
import { fileExtensionBadge, formatFileSize, formatTime, isEmojiOnly } from '../lib/format';
import type { Message } from '../types/chat';

export const QUICK_EMOJIS = ['❤️', '😂', '👍', '🔥', '😮', '😢', '🙏', '🎉'];

interface Props {
  msg: Message;
  isOwn: boolean;
  myUsername: string;
  joinsPrev: boolean;
  joinsNext: boolean;
  selectionMode: boolean;
  selected: boolean;
  editing: boolean;
  editDraft: string;
  actionsOpen: boolean;
  pickerOpen: boolean;
  flash: boolean;
  pinned?: boolean;
  searchMatch?: boolean;
  onTap: (id: string) => void;
  onToggleSelect: (id: string) => void;
  onReact: (id: string, emoji: string) => void;
  onTogglePicker: (id: string) => void;
  onReply: (msg: Message) => void;
  onCopy: (text: string) => void;
  onStartEdit: (msg: Message) => void;
  onEditChange: (value: string) => void;
  onEditSave: (id: string) => void;
  onEditCancel: () => void;
  onDelete: (id: string) => void;
  onPin?: (id: string) => void;
  onForward?: (msg: Message) => void;
  onOpenImage: (msg: Message) => void;
  onJumpToReply: (id: string) => void;
  onImageLoad: () => void;
  onRetry: (id: string) => void;
  onDiscard: (id: string) => void;
  onRefreshMedia?: (id: string) => void;
}

export default function MessageBubble(p: Props) {
  const { msg, isOwn } = p;
  const retriedUrlsRef = useRef<Set<string>>(new Set());
  const triggerMediaRefresh = (url: string | null | undefined) => {
    if (!url || !p.onRefreshMedia || msg.status) return;
    if (retriedUrlsRef.current.has(url)) return;
    retriedUrlsRef.current.add(url);
    p.onRefreshMedia(msg.id);
  };
  const emojiOnly =
    !msg.image_url &&
    !msg.image_path &&
    !msg.audio_url &&
    !msg.audio_path &&
    !msg.file_url &&
    !msg.file_path &&
    !msg.reply_to_id &&
    isEmojiOnly(msg.text);
  const reactions = Object.entries(msg.reactions || {});
  const hasPhoto = Boolean(msg.image_url);
  const hasPhotoPointer = Boolean(msg.image_path || msg.image_url);
  const hasVoice = Boolean(msg.audio_url || msg.audio_path);
  const hasFile = Boolean(msg.file_url);
  const isGifAttachment = hasFile && msg.file_type === 'image/gif';
  const viewOnceOpened = Boolean(msg.is_view_once && msg.viewed_at && !hasPhotoPointer);
  const viewOnceLocked = Boolean(msg.is_view_once && !msg.viewed_at && !isOwn && hasPhotoPointer);
  const viewOnceRecoverable = Boolean(msg.is_view_once && msg.viewed_at && !isOwn && hasPhotoPointer);
  const showMeta = !p.joinsNext || Boolean(msg.status);
  const canAct = !p.selectionMode && !p.editing && !msg.status;

  const corner = isOwn
    ? `${p.joinsPrev ? 'rounded-tr-md' : ''} ${p.joinsNext ? '' : 'rounded-br-md'}`
    : `${p.joinsPrev ? 'rounded-tl-md' : ''} ${p.joinsNext ? '' : 'rounded-bl-md'}`;

  const bubbleStyle = emojiOnly
    ? 'bg-transparent px-1 py-0'
    : isOwn
    ? 'bg-accent-600 text-white px-3.5 py-2.5 shadow-sm'
    : 'bg-surface text-ink border border-line-strong px-3.5 py-2.5 shadow-sm';

  return (
    <div
      id={`msg-${msg.id}`}
      onClick={() => p.selectionMode && p.onToggleSelect(msg.id)}
      className={`group flex items-end gap-2.5 rounded-xl px-1 ${p.joinsPrev ? 'mt-0.5' : 'mt-3'} ${
        isOwn ? 'flex-row-reverse' : 'flex-row'
      } ${p.selectionMode ? 'cursor-pointer hover:bg-elevated/60' : ''} ${
        p.selected ? 'bg-accent-soft ring-1 ring-accent-500/50' : ''
      } ${p.flash ? 'animate-flash' : ''}`}
    >
      {p.selectionMode && (
        <div className="self-center px-1">
          {p.selected ? (
            <CheckSquare className="w-5 h-5 text-accent-fg" />
          ) : (
            <Square className="w-5 h-5 text-muted" />
          )}
        </div>
      )}

      <div className={`flex flex-col max-w-[84%] sm:max-w-[72%] lg:max-w-[64%] ${isOwn ? 'items-end' : 'items-start'}`}>
        <div className="relative">
          {canAct && (
            <div
              className={`absolute bottom-full pb-1 z-20 ${isOwn ? 'right-0' : 'left-0'} ${
                p.actionsOpen ? 'block' : 'hidden group-hover:block'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-0.5 bg-surface border border-line-strong rounded-2xl px-1.5 py-1 shadow-2xl animate-pop">
                {p.pickerOpen ? (
                  <EmojiPicker onSelect={(emoji) => p.onReact(msg.id, emoji)} />
                ) : (
                  <>
                    <ToolButton label="React" onClick={() => p.onTogglePicker(msg.id)}>
                      <SmilePlus className="w-4 h-4" />
                    </ToolButton>
                    <ToolButton label="Reply" onClick={() => p.onReply(msg)}>
                      <Reply className="w-4 h-4" />
                    </ToolButton>
                    {p.onForward && !msg.is_view_once && (
                      <ToolButton label="Forward" onClick={() => p.onForward?.(msg)}>
                        <Forward className="w-4 h-4" />
                      </ToolButton>
                    )}
                    {p.onPin && !msg.is_view_once && (
                      <ToolButton label={p.pinned ? 'Unpin' : 'Pin'} onClick={() => p.onPin?.(msg.id)}>
                        {p.pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                      </ToolButton>
                    )}
                    {msg.text && (
                      <ToolButton label="Copy" onClick={() => p.onCopy(msg.text)}>
                        <Copy className="w-4 h-4" />
                      </ToolButton>
                    )}
                    {isOwn && !viewOnceOpened && (
                      <ToolButton label="Edit" onClick={() => p.onStartEdit(msg)}>
                        <Pencil className="w-4 h-4" />
                      </ToolButton>
                    )}
                    <ToolButton label="Delete" danger onClick={() => p.onDelete(msg.id)}>
                      <Trash2 className="w-4 h-4" />
                    </ToolButton>
                  </>
                )}
              </div>
            </div>
          )}

          <div
            onClick={(e) => {
              if (p.selectionMode || p.editing) return;
              e.stopPropagation();
              p.onTap(msg.id);
            }}
            onDoubleClick={() => canAct && p.onReact(msg.id, '❤️')}
            className={`relative rounded-[1.25rem] text-[15px] sm:text-sm leading-relaxed animate-pop ${bubbleStyle} ${corner} ${
              msg.status === 'sending' ? 'opacity-70' : ''
            } ${msg.status === 'failed' ? 'ring-2 ring-rose-500' : ''} ${
              p.searchMatch ? 'ring-2 ring-amber-400' : ''
            }`}
          >
            {msg.reply_to_id && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  p.onJumpToReply(msg.reply_to_id!);
                }}
                className={`block w-full text-left mb-2 rounded-lg border-l-2 px-2.5 py-1.5 text-xs ${
                  isOwn
                    ? 'border-white/75 bg-black/20 text-white'
                    : 'border-accent-500 bg-elevated text-ink'
                }`}
              >
                <span className="block font-semibold">
                  {msg.reply_to_sender ? `@${msg.reply_to_sender}` : 'Replied message'}
                </span>
                <span className={`block truncate max-w-[240px] ${isOwn ? 'text-white/85' : 'text-muted'}`}>
                  {msg.reply_to_text || 'Photo'}
                </span>
              </button>
            )}

            {viewOnceOpened ? (
              <div className="flex items-center gap-1.5 py-1 text-xs opacity-85">
                <EyeOff className="w-3.5 h-3.5" /> Photo opened · no longer available
              </div>
            ) : viewOnceLocked || viewOnceRecoverable ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!p.selectionMode) p.onOpenImage(msg);
                }}
                className="flex items-center gap-2 py-2 px-1 text-sm font-medium hover:opacity-80"
              >
                <EyeOff className={`w-4 h-4 ${isOwn ? 'text-white' : 'text-accent-fg'}`} />
                {viewOnceRecoverable ? 'Tap to finish viewing photo' : 'Tap to view photo once'}
              </button>
            ) : (
              hasVoice && (
                <div className={msg.text || p.editing ? 'mb-2' : ''}>
                  {msg.audio_url ? (
                    <VoicePlayer
                      src={msg.audio_url}
                      durationMs={msg.audio_duration_ms}
                      variant={isOwn ? 'own' : 'partner'}
                      disabled={p.selectionMode}
                      onMediaError={() => triggerMediaRefresh(msg.audio_url)}
                    />
                  ) : (
                    <div className="flex items-center gap-2 py-1 text-xs opacity-85">
                      <Mic className="w-3.5 h-3.5" /> Loading voice message…
                    </div>
                  )}
                </div>
              )
            )}

            {!viewOnceOpened && !viewOnceLocked && !viewOnceRecoverable && (
              hasPhoto && (
                <div className="relative">
                  <img
                    src={msg.image_url!}
                    alt={msg.text || 'Shared image'}
                    loading="lazy"
                    onLoad={p.onImageLoad}
                    onError={() => triggerMediaRefresh(msg.image_url)}
                    onClick={(e) => {
                      if (p.selectionMode) return;
                      e.stopPropagation();
                      p.onOpenImage(msg);
                    }}
                    className={`block max-h-72 w-auto max-w-full rounded-xl object-contain ${
                      p.selectionMode ? '' : 'cursor-zoom-in'
                    } ${msg.text || p.editing ? 'mb-2' : ''}`}
                  />
                  {msg.is_view_once && (
                    <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/70 text-[10px] font-medium text-white">
                      <EyeOff className="w-3 h-3" /> View once
                    </span>
                  )}
                </div>
              )
            )}

            {isGifAttachment ? (
              <img
                src={msg.file_url!}
                alt={msg.text || msg.file_name || 'GIF'}
                loading="lazy"
                onLoad={p.onImageLoad}
                onError={() => triggerMediaRefresh(msg.file_url)}
                onClick={(e) => {
                  if (p.selectionMode) return;
                  e.stopPropagation();
                  p.onOpenImage(msg);
                }}
                className={`block max-h-72 w-auto max-w-full rounded-xl object-contain ${
                  p.selectionMode ? '' : 'cursor-zoom-in'
                } ${msg.text || p.editing ? 'mb-2' : ''}`}
              />
            ) : (
              hasFile && (
                <a
                  href={msg.file_url!}
                  target="_blank"
                  rel="noreferrer"
                  download={msg.file_name || true}
                  className={`flex items-center gap-3 rounded-xl border p-3 ${
                    isOwn
                      ? 'border-white/25 bg-black/15 text-white'
                      : 'border-line-strong bg-elevated text-ink'
                  } ${msg.text ? 'mb-2' : ''}`}
                >
                  <FileText className="w-7 h-7 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium truncate">{msg.file_name || 'Attachment'}</span>
                    <span className={`block text-[11px] ${isOwn ? 'text-white/80' : 'text-muted'}`}>
                      {msg.file_type?.startsWith('video/') ? 'Video' : fileExtensionBadge(msg.file_name)}
                      {msg.file_size != null ? ` · ${formatFileSize(msg.file_size)}` : ''}
                    </span>
                  </span>
                  <Download className="w-4 h-4 shrink-0" />
                </a>
              )
            )}
            {hasFile && msg.file_type?.startsWith('video/') && (
              <video controls preload="metadata" src={msg.file_url!} className="mb-2 max-h-64 rounded-xl max-w-full" />
            )}

            {p.editing ? (
              <div className="flex flex-col gap-2 min-w-[220px]">
                <input
                  type="text"
                  value={p.editDraft}
                  onChange={(e) => p.onEditChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') p.onEditSave(msg.id);
                    if (e.key === 'Escape') p.onEditCancel();
                  }}
                  autoFocus
                  aria-label="Edit message"
                  className="px-2.5 py-1.5 rounded-lg bg-surface text-ink text-base sm:text-sm border border-line-strong focus:outline-none focus:ring-2 focus:ring-accent-500"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={p.onEditCancel}
                    className="px-2.5 py-1 rounded-lg text-xs font-medium bg-elevated text-secondary border border-line"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => p.onEditSave(msg.id)}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1"
                  >
                    <Check className="w-3 h-3" /> Save
                  </button>
                </div>
              </div>
            ) : (
              msg.text && (
                <p className={`whitespace-pre-wrap break-words ${emojiOnly ? 'text-4xl leading-tight' : ''}`}>
                  <Linkified text={msg.text} />
                </p>
              )
            )}
          </div>
        </div>

        {reactions.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {reactions.map(([emoji, users]) => {
              const mine = users.includes(p.myUsername);
              return (
                <button
                  key={emoji}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!p.selectionMode) p.onReact(msg.id, emoji);
                  }}
                  title={users.map((u) => `@${u}`).join(', ')}
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border transition-colors ${
                    mine
                      ? 'bg-accent-soft border-accent-500 text-accent-fg'
                      : 'bg-surface border-line-strong text-secondary hover:bg-elevated'
                  }`}
                >
                  <span>{emoji}</span>
                  <span>{users.length}</span>
                </button>
              );
            })}
          </div>
        )}

        {msg.status === 'failed' && (
          <div className="flex items-center gap-2 mt-1 px-1 text-[11px] font-medium text-rose-600 dark:text-rose-300">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>Not sent</span>
            <button type="button" onClick={() => p.onRetry(msg.id)} className="inline-flex items-center gap-1 underline">
              <RotateCw className="w-3 h-3" /> Retry
            </button>
            <button type="button" onClick={() => p.onDiscard(msg.id)} className="underline text-muted">
              Discard
            </button>
          </div>
        )}

        {showMeta && msg.status !== 'failed' && (
          <div className="flex items-center gap-1.5 mt-1 px-1 text-[11px] text-muted">
            {p.pinned && <Pin className="w-3 h-3 text-accent-fg" aria-label="Pinned" />}
            <span>{formatTime(msg.created_at)}</span>
            {msg.is_edited && <span className="italic">(edited)</span>}
            {isOwn &&
              (msg.status === 'sending' ? (
                <Clock className="w-3 h-3" aria-label="Sending" />
              ) : msg.read_at ? (
                <CheckCheck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-label="Read" />
              ) : msg.delivered_at ? (
                <CheckCheck className="w-3.5 h-3.5 text-muted" aria-label="Delivered" />
              ) : (
                <Check className="w-3.5 h-3.5 text-muted" aria-label="Sent" />
              ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ToolButton({
  label,
  danger,
  onClick,
  children,
}: {
  label: string;
  danger?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`p-2 rounded-xl transition ${
        danger
          ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60'
          : 'text-secondary hover:bg-elevated hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}
