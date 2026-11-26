import {
  AlertCircle,
  Check,
  CheckCheck,
  Clock,
  Copy,
  EyeOff,
  Mic,
  FileText,
  Download,
  Pencil,
  Reply,
  RotateCw,
  SmilePlus,
  Square,
  CheckSquare,
  Trash2,
} from 'lucide-react';
import Linkified from './Linkified';
import EmojiPicker from './EmojiPicker';
import { formatTime, isEmojiOnly } from '../lib/format';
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
  onOpenImage: (msg: Message) => void;
  onJumpToReply: (id: string) => void;
  onImageLoad: () => void;
  onRetry: (id: string) => void;
  onDiscard: (id: string) => void;
}

export default function MessageBubble(p: Props) {
  const { msg, isOwn } = p;
  const emojiOnly = !msg.image_url && !msg.reply_to_id && isEmojiOnly(msg.text);
  const reactions = Object.entries(msg.reactions || {});
  const hasPhoto = Boolean(msg.image_url);
  // Signed media URLs are attached asynchronously. image_path is the authoritative indication
  // that a view-once photo still exists; image_url can briefly be empty while it is refreshed.
  const hasPhotoPointer = Boolean(msg.image_path || msg.image_url);
  const hasVoice = Boolean(msg.audio_url);
  const hasFile = Boolean(msg.file_url);
  // A legacy client could set viewed_at before the object-removal step completed. If the image is
  // still present, keep it accessible instead of showing a misleading “already opened” state.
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
    ? 'bg-gradient-to-br from-accent-500 to-accent-700 text-white px-3.5 py-2.5 shadow-md shadow-accent-950/30'
    : 'bg-slate-800/95 text-slate-100 border border-slate-700 px-3.5 py-2.5 shadow-sm';

  return (
    <div
      id={`msg-${msg.id}`}
      onClick={() => p.selectionMode && p.onToggleSelect(msg.id)}
      className={`group flex items-end gap-2.5 rounded-xl px-1 ${p.joinsPrev ? 'mt-0.5' : 'mt-3'} ${
        isOwn ? 'flex-row-reverse' : 'flex-row'
      } ${p.selectionMode ? 'cursor-pointer hover:bg-slate-800/40' : ''} ${
        p.selected ? 'bg-accent-950/40 ring-1 ring-accent-500/40' : ''
      } ${p.flash ? 'animate-flash' : ''}`}
    >
      {p.selectionMode && (
        <div className="self-center px-1">
          {p.selected ? (
            <CheckSquare className="w-5 h-5 text-accent-400" />
          ) : (
            <Square className="w-5 h-5 text-slate-500" />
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
              <div className="flex items-center gap-0.5 bg-slate-900/95 backdrop-blur border border-slate-600 rounded-2xl px-1.5 py-1 shadow-2xl animate-pop">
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
            } ${msg.status === 'failed' ? 'ring-1 ring-rose-500' : ''}`}
          >
            {msg.reply_to_id && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  p.onJumpToReply(msg.reply_to_id!);
                }}
                className={`block w-full text-left mb-2 rounded-lg border-l-2 px-2 py-1 text-xs ${
                  isOwn ? 'border-accent-200 bg-black/20' : 'border-accent-400 bg-slate-900/70'
                }`}
              >
                <span className="block font-semibold">
                  {msg.reply_to_sender ? `@${msg.reply_to_sender}` : 'Replied message'}
                </span>
                <span className="block opacity-80 truncate max-w-[240px]">{msg.reply_to_text || 'Photo'}</span>
              </button>
            )}

            {viewOnceOpened ? (
              <div className="flex items-center gap-1.5 py-1 text-xs opacity-80">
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
                <EyeOff className="w-4 h-4 text-accent-300" />
                {viewOnceRecoverable ? 'Tap to finish viewing photo' : 'Tap to view photo once'}
              </button>
            ) : (
              hasVoice && (
                <div className={msg.text || p.editing ? 'mb-2' : ''}>
                  <div className="flex items-center gap-2 text-xs opacity-80 mb-1"><Mic className="w-3.5 h-3.5" /> Voice message {msg.audio_duration_ms ? `· ${(msg.audio_duration_ms / 1000).toFixed(1)}s` : ''}</div>
                  <audio controls preload="metadata" src={msg.audio_url!} className="h-9 max-w-full" />
                </div>
              )
            )}

            {!viewOnceOpened && !viewOnceLocked && !viewOnceRecoverable && (
              hasPhoto && (
                <div className="relative">
                  <img
                    src={msg.image_url!}
                    alt={msg.text || 'Shared photo'}
                    loading="lazy"
                    onLoad={p.onImageLoad}
                    onClick={(e) => {
                      if (p.selectionMode) return;
                      e.stopPropagation();
                      p.onOpenImage(msg);
                    }}
                    className={`block max-h-72 w-auto max-w-full rounded-xl object-cover ${
                      p.selectionMode ? '' : 'cursor-zoom-in'
                    } ${msg.text || p.editing ? 'mb-2' : ''}`}
                  />
                  {msg.is_view_once && (
                    <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-black/60 text-[10px] text-white">
                      <EyeOff className="w-3 h-3" /> View once
                    </span>
                  )}
                </div>
              )
            )}

            {hasFile && (
              <a href={msg.file_url!} target="_blank" rel="noreferrer" download={msg.file_name || true} className={`flex items-center gap-3 rounded-xl border p-3 ${isOwn ? 'border-white/25 bg-black/15' : 'border-slate-600 bg-slate-900/50'} ${msg.text ? 'mb-2' : ''}`}>
                <FileText className="w-7 h-7 shrink-0" /><span className="min-w-0 flex-1"><span className="block text-sm font-medium truncate">{msg.file_name || 'Attachment'}</span><span className="block text-[11px] opacity-75">{msg.file_type?.startsWith('video/') ? 'Video' : 'File'}{msg.file_size ? ` · ${(msg.file_size / 1024 / 1024).toFixed(1)} MB` : ''}</span></span><Download className="w-4 h-4 shrink-0" />
              </a>
            )}
            {hasFile && msg.file_type?.startsWith('video/') && <video controls preload="metadata" src={msg.file_url!} className="mb-2 max-h-64 rounded-xl max-w-full" />}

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
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-slate-100 text-base sm:text-sm border border-accent-400 focus:outline-none"
                />
                <div className="flex justify-end gap-1.5">
                  <button type="button" onClick={p.onEditCancel} className="px-2.5 py-1 rounded text-xs bg-slate-700 text-slate-100">
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => p.onEditSave(msg.id)}
                    className="px-2.5 py-1 rounded text-xs bg-emerald-600 text-white inline-flex items-center gap-1"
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
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border transition-colors ${
                    mine
                      ? 'bg-accent-600/30 border-accent-500 text-accent-200'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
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
          <div className="flex items-center gap-2 mt-1 px-1 text-[11px] text-rose-300">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>Not sent</span>
            <button type="button" onClick={() => p.onRetry(msg.id)} className="inline-flex items-center gap-1 underline">
              <RotateCw className="w-3 h-3" /> Retry
            </button>
            <button type="button" onClick={() => p.onDiscard(msg.id)} className="underline text-slate-400">
              Discard
            </button>
          </div>
        )}

        {showMeta && msg.status !== 'failed' && (
          <div className="flex items-center gap-1.5 mt-1 px-1 text-[11px] text-slate-500">
            <span>{formatTime(msg.created_at)}</span>
            {msg.is_edited && <span className="italic">(edited)</span>}
            {isOwn &&
              (msg.status === 'sending' ? (
                <Clock className="w-3 h-3" aria-label="Sending" />
              ) : msg.read_at ? (
                <CheckCheck className="w-3.5 h-3.5 text-sky-400" aria-label="Read" />
              ) : msg.delivered_at ? (
                <CheckCheck className="w-3.5 h-3.5 text-slate-400" aria-label="Delivered" />
              ) : (
                <Check className="w-3.5 h-3.5 text-slate-500" aria-label="Sent" />
              ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ToolButton({
  label,
  onClick,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`w-8 h-8 rounded-full inline-flex items-center justify-center hover:bg-slate-700 ${
        danger ? 'text-rose-400' : 'text-slate-300'
      }`}
    >
      {children}
    </button>
  );
}
