import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EyeOff, ImagePlus, Mic, Paperclip, Reply, Send, Square, Sticker, Trash2, X } from 'lucide-react';
import VoicePlayer from './VoicePlayer';
import {
  ALLOWED_FILE_TYPES,
  MAX_FILE_BYTES,
  MAX_IMAGE_BYTES,
  extensionForAudio,
  findImageFileInDataTransfer,
  findStandaloneHtmlImage,
  imageSourceToFile,
  normalizeAudioMime,
  normalizeImageFile,
  prepareImage,
  validateAttachment,
  validateImage,
} from '../lib/image';
import { BUILTIN_STICKERS, type BuiltinSticker, renderStickerToFile } from '../lib/stickers';
import { formatDuration, previewOf } from '../lib/format';
import type { OutgoingMessage } from '../hooks/useConversation';
import type { Message } from '../types/chat';

interface Props {
  placeholder: string;
  replyTo: Message | null;
  onCancelReply: () => void;
  onSend: (message: OutgoingMessage) => void;
  onTyping: () => void;
  onError: (message: string) => void;
}

interface PendingImage {
  file: File;
  url: string;
}

interface PendingVoice {
  file: File;
  url: string;
  durationMs: number;
}

const MAX_TEXT_LENGTH = 4000;
const MAX_VOICE_BYTES = 10 * 1024 * 1024;
const MAX_VOICE_DURATION_MS = 595_000;
const AUDIO_MIME_CANDIDATES = [
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];
const QUICK_STICKERS = ['💖', '🔥', '😂', '🥳', '🙌', '😎', '✨', '🎉', '💯', '🫶', '🥹', '🤩'];

function insertPlainTextAtCaret(el: HTMLElement, text: string) {
  el.focus();
  if (typeof document.execCommand === 'function' && document.execCommand('insertText', false, text)) {
    return;
  }
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) {
    el.appendChild(document.createTextNode(text));
    return;
  }
  const range = sel.getRangeAt(0);
  range.deleteContents();
  const node = document.createTextNode(text);
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

function moveCaretToEnd(el: HTMLElement) {
  el.focus();
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

export default function Composer({ placeholder, replyTo, onCancelReply, onSend, onTyping, onError }: Props) {
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<PendingImage | null>(null);
  const [voice, setVoice] = useState<PendingVoice | null>(null);
  const [attachment, setAttachment] = useState<PendingImage | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [stickersOpen, setStickersOpen] = useState(false);
  const [stickerTab, setStickerTab] = useState<'emoji' | 'stickers'>('emoji');
  const [recording, setRecording] = useState(false);
  const [recordingElapsed, setRecordingElapsed] = useState(0);
  const [viewOnce, setViewOnce] = useState(false);

  const textRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const attachmentRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLElement | null>(null);

  const pendingUrlRef = useRef<string | null>(null);
  const voiceUrlRef = useRef<string | null>(null);
  const attachmentUrlRef = useRef<string | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const replyToRef = useRef(replyTo);
  replyToRef.current = replyTo;

  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingStartedAt = useRef(0);
  const recordingTimerRef = useRef<number | undefined>(undefined);
  const recordingDiscardRef = useRef(false);
  const recordingSendRef = useRef(false);
  const startingRecordingRef = useRef(false);
  const lastAttachSigRef = useRef<{ sig: string; at: number }>({ sig: '', at: 0 });

  // On phones Enter should add a new line (the Send button sends); on computers Enter sends.
  const touchKeyboard = useMemo(() => window.matchMedia?.('(pointer: coarse)').matches ?? false, []);

  useEffect(() => {
    if (replyTo) textRef.current?.focus();
  }, [replyTo]);

  useEffect(() => {
    pendingUrlRef.current = pending?.url ?? null;
  }, [pending]);
  useEffect(() => {
    voiceUrlRef.current = voice?.url ?? null;
  }, [voice]);
  useEffect(() => {
    attachmentUrlRef.current = attachment?.url ?? null;
  }, [attachment]);

  useEffect(
    () => () => {
      if (pendingUrlRef.current) URL.revokeObjectURL(pendingUrlRef.current);
      if (voiceUrlRef.current) URL.revokeObjectURL(voiceUrlRef.current);
      if (attachmentUrlRef.current) URL.revokeObjectURL(attachmentUrlRef.current);
      window.clearInterval(recordingTimerRef.current);
      recordingDiscardRef.current = true;
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // Ignore stop errors during unmount
        }
      }
      rec?.stream.getTracks().forEach((track) => track.stop());
    },
    []
  );

  // Close mobile tools / sticker popovers on outside tap or Escape
  useEffect(() => {
    if (!toolsOpen && !stickersOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (composerRef.current && !composerRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
        setStickersOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setToolsOpen(false);
        setStickersOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [toolsOpen, stickersOpen]);

  const clearPending = useCallback(() => {
    setPending((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
    setViewOnce(false);
    if (fileRef.current) fileRef.current.value = '';
  }, []);

  const clearVoice = useCallback(() => {
    setVoice((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
  }, []);

  const clearAttachment = useCallback(() => {
    setAttachment((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
    if (attachmentRef.current) attachmentRef.current.value = '';
  }, []);

  const clearDraft = useCallback(() => {
    setDraft('');
    if (textRef.current) textRef.current.innerHTML = '';
  }, []);

  const attachFile = useCallback(
    (file: File) => {
      const problem = validateAttachment(file);
      if (problem) {
        onError(problem);
        return;
      }
      clearPending();
      clearVoice();
      setAttachment((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { file, url: URL.createObjectURL(file) };
      });
    },
    [clearPending, clearVoice, onError]
  );

  const attach = useCallback(
    async (rawFile: File) => {
      const sig = `${rawFile.size}:${rawFile.type}:${rawFile.name}`;
      const now = Date.now();
      // Guard against browsers firing both paste and beforeinput for a single keyboard sticker tap
      if (sig === lastAttachSigRef.current.sig && now - lastAttachSigRef.current.at < 120) {
        return;
      }
      lastAttachSigRef.current = { sig, at: now };

      const normalized = await normalizeImageFile(rawFile);

      // Large GIFs from keyboards exceed the 5 MB image bucket; send via chat-files (25 MB) instead.
      if (
        normalized.type === 'image/gif' &&
        normalized.size > MAX_IMAGE_BYTES &&
        normalized.size <= MAX_FILE_BYTES
      ) {
        attachFile(normalized);
        return;
      }

      const prepared = await prepareImage(normalized);
      const problem = validateImage(prepared);
      if (problem) {
        onError(problem);
        return;
      }
      setPending((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { file: prepared, url: URL.createObjectURL(prepared) };
      });
      clearVoice();
      clearAttachment();
    },
    [attachFile, clearAttachment, clearVoice, onError]
  );

  const syncDraftFromDom = useCallback(() => {
    const el = textRef.current;
    if (!el) return;
    if (!el.textContent && !el.querySelector('img')) {
      if (el.innerHTML) el.innerHTML = '';
      setDraft('');
      return;
    }
    const text = el.innerText.replace(/\r\n?/g, '\n');
    setDraft(text);
    if (text.trim()) onTyping();
  }, [onTyping]);

  const stopRecorder = useCallback((mode: 'preview' | 'discard' | 'send') => {
    window.clearInterval(recordingTimerRef.current);
    recordingDiscardRef.current = mode === 'discard';
    recordingSendRef.current = mode === 'send';
    const rec = recorderRef.current;
    if (rec && rec.state === 'recording') {
      try {
        rec.stop();
      } catch {
        rec.stream.getTracks().forEach((track) => track.stop());
        recorderRef.current = null;
        setRecording(false);
        setRecordingElapsed(0);
      }
    } else {
      setRecording(false);
      setRecordingElapsed(0);
    }
  }, []);

  const startRecording = async () => {
    if (recording || startingRecordingRef.current) return;
    if (!window.isSecureContext) {
      onError('Voice recording requires a secure (HTTPS) connection.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      onError('Voice messages are not supported by this browser.');
      return;
    }

    startingRecordingRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred = AUDIO_MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type));

      let recorder: MediaRecorder;
      let chosenMime = preferred ?? '';
      try {
        recorder = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined);
      } catch {
        chosenMime = '';
        recorder = new MediaRecorder(stream);
      }

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = () => {
        window.clearInterval(recordingTimerRef.current);
        stream.getTracks().forEach((track) => track.stop());
        recorderRef.current = null;
        recordingDiscardRef.current = false;
        recordingSendRef.current = false;
        setRecording(false);
        setRecordingElapsed(0);
        onError('Could not record voice message. Please try again.');
      };
      recorder.onstop = () => {
        window.clearInterval(recordingTimerRef.current);
        stream.getTracks().forEach((track) => track.stop());
        recorderRef.current = null;
        setRecording(false);
        setRecordingElapsed(0);

        const shouldDiscard = recordingDiscardRef.current;
        const shouldSend = recordingSendRef.current;
        recordingDiscardRef.current = false;
        recordingSendRef.current = false;
        if (shouldDiscard) return;

        const chunkType = chunks.find((c): c is Blob => c instanceof Blob && Boolean(c.type))?.type;
        const rawMime = recorder.mimeType || chunkType || chosenMime || 'audio/webm';
        const mime = normalizeAudioMime(rawMime);
        const ext = extensionForAudio(mime);
        const blob = new Blob(chunks, { type: mime });
        if (!blob.size) {
          onError('Voice recording was empty. Please speak a little longer and try again.');
          return;
        }
        if (blob.size > MAX_VOICE_BYTES) {
          onError('Voice message is too large (max 10 MB).');
          return;
        }

        const durationMs = Math.min(600_000, Math.max(1, Date.now() - recordingStartedAt.current));
        const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: mime });
        clearPending();
        clearAttachment();

        if (shouldSend) {
          const text = draftRef.current.trim().slice(0, MAX_TEXT_LENGTH);
          onSend({
            text,
            file: null,
            voice: { file, durationMs },
            attachment: null,
            viewOnce: false,
            replyTo: replyToRef.current,
          });
          clearDraft();
          onCancelReply();
          return;
        }

        setVoice((prev) => {
          if (prev) URL.revokeObjectURL(prev.url);
          return { file, url: URL.createObjectURL(file), durationMs };
        });
      };

      recordingDiscardRef.current = false;
      recordingSendRef.current = false;
      recorderRef.current = recorder;
      recordingStartedAt.current = Date.now();
      setRecordingElapsed(0);

      try {
        recorder.start();
      } catch {
        // Retry with browser default container if the chosen codec fails at start()
        chosenMime = '';
        const fallback = new MediaRecorder(stream);
        fallback.ondataavailable = recorder.ondataavailable;
        fallback.onerror = recorder.onerror;
        fallback.onstop = recorder.onstop;
        recorderRef.current = fallback;
        fallback.start();
      }

      setRecording(true);
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - recordingStartedAt.current;
        setRecordingElapsed(elapsed);
        if (elapsed >= MAX_VOICE_DURATION_MS) {
          stopRecorder('preview');
        }
      }, 200);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        onError('No microphone was found on this device.');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        onError('Microphone is busy or unavailable. Close other apps using it and try again.');
      } else {
        onError('Microphone access was blocked. Allow it in your browser settings and try again.');
      }
    } finally {
      startingRecordingRef.current = false;
    }
  };

  // Paste or drop images/GIFs/stickers anywhere on the page
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = findImageFileInDataTransfer(e.clipboardData);
      if (file) {
        e.preventDefault();
        void attach(file);
        return;
      }
      const htmlImg = findStandaloneHtmlImage(e.clipboardData?.getData('text/html') ?? '');
      if (htmlImg) {
        e.preventDefault();
        void imageSourceToFile(htmlImg.src, htmlImg.alt || 'sticker').then((f) => {
          if (f) void attach(f);
        });
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      const file = findImageFileInDataTransfer(e.dataTransfer);
      if (file) {
        e.preventDefault();
        void attach(file);
      }
    };
    window.addEventListener('paste', onPaste);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [attach]);

  // Attach native beforeinput directly because React 18's synthetic onBeforeInput skips InputEvent.dataTransfer
  useEffect(() => {
    const el = textRef.current;
    if (!el || recording) return;
    const onBeforeInput = (e: InputEvent) => {
      const file = findImageFileInDataTransfer(e.dataTransfer);
      if (file) {
        e.preventDefault();
        void attach(file);
        return;
      }
      if (
        e.inputType === 'insertText' &&
        !e.isComposing &&
        draftRef.current.length >= MAX_TEXT_LENGTH
      ) {
        e.preventDefault();
      }
    };
    el.addEventListener('beforeinput', onBeforeInput);
    return () => el.removeEventListener('beforeinput', onBeforeInput);
  }, [attach, recording]);

  const handleInputPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const file = findImageFileInDataTransfer(e.clipboardData);
    if (file) {
      e.preventDefault();
      e.stopPropagation();
      void attach(file);
      return;
    }

    const htmlImg = findStandaloneHtmlImage(e.clipboardData?.getData('text/html') ?? '');
    if (htmlImg) {
      e.preventDefault();
      e.stopPropagation();
      void imageSourceToFile(htmlImg.src, htmlImg.alt || 'sticker').then((f) => {
        if (f) void attach(f);
        else onError('Could not load that sticker or GIF.');
      });
      return;
    }

    const plain = e.clipboardData?.getData('text/plain');
    if (plain && textRef.current) {
      e.preventDefault();
      e.stopPropagation();
      const remaining = Math.max(0, MAX_TEXT_LENGTH - draftRef.current.length);
      if (remaining > 0) {
        insertPlainTextAtCaret(textRef.current, plain.slice(0, remaining));
      }
      syncDraftFromDom();
    }
  };

  // Fallback for iOS Memoji/Stickers and Android WebViews that insert <img> directly into contenteditable
  const handleInput = () => {
    const el = textRef.current;
    if (!el) return;
    const imgs = Array.from(el.querySelectorAll('img'));
    if (imgs.length > 0) {
      for (const img of imgs) {
        const src = img.currentSrc || img.getAttribute('src') || '';
        const alt = img.getAttribute('alt') || 'sticker';
        const clone = img.cloneNode(false) as HTMLImageElement;
        img.remove();
        void imageSourceToFile(src, alt, clone).then((file) => {
          if (file) void attach(file);
          else onError('Could not import that sticker or GIF.');
        });
      }
    }
    syncDraftFromDom();
  };

  const submit = () => {
    const text = draft.trim().slice(0, MAX_TEXT_LENGTH);
    if (!text && !pending && !voice && !attachment) return;
    onSend({
      text,
      file: pending?.file ?? null,
      voice: voice ? { file: voice.file, durationMs: voice.durationMs } : null,
      attachment: attachment?.file ?? null,
      viewOnce: Boolean(pending && viewOnce),
      replyTo,
    });
    clearDraft();
    clearPending();
    clearVoice();
    clearAttachment();
    onCancelReply();
    textRef.current?.focus();
  };

  const pickQuickSticker = (sticker: string) => {
    setStickersOpen(false);
    const el = textRef.current;
    if (!el) {
      setDraft((prev) => `${prev}${sticker}`);
      return;
    }
    el.appendChild(document.createTextNode(sticker));
    syncDraftFromDom();
    moveCaretToEnd(el);
  };

  const pickBuiltinSticker = async (sticker: BuiltinSticker) => {
    setStickersOpen(false);
    try {
      const file = await renderStickerToFile(sticker);
      await attach(file);
    } catch {
      onError('Could not attach that sticker.');
    }
  };

  const renderStickerPopover = () => (
    <div className="absolute bottom-12 left-0 z-30 w-64 rounded-2xl border border-line-strong bg-surface p-2.5 shadow-2xl animate-pop">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-elevated p-1 mb-2 border border-line">
        <button
          type="button"
          onClick={() => setStickerTab('emoji')}
          className={`py-1 rounded-lg text-xs font-semibold transition ${
            stickerTab === 'emoji' ? 'bg-surface text-ink shadow-sm border border-line' : 'text-muted hover:text-ink'
          }`}
        >
          Emoji
        </button>
        <button
          type="button"
          onClick={() => setStickerTab('stickers')}
          className={`py-1 rounded-lg text-xs font-semibold transition ${
            stickerTab === 'stickers' ? 'bg-surface text-ink shadow-sm border border-line' : 'text-muted hover:text-ink'
          }`}
        >
          Stickers
        </button>
      </div>

      {stickerTab === 'emoji' ? (
        <div className="grid grid-cols-4 gap-1">
          {QUICK_STICKERS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => pickQuickSticker(s)}
              className="rounded-lg p-2 text-2xl hover:bg-elevated transition"
            >
              {s}
            </button>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-1.5 max-h-52 overflow-y-auto pr-0.5">
          {BUILTIN_STICKERS.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => void pickBuiltinSticker(st)}
              style={{ backgroundImage: `linear-gradient(135deg, ${st.bg[0]}, ${st.bg[1]})` }}
              className="flex flex-col items-center justify-center rounded-xl p-2 text-white shadow-sm hover:opacity-90 active:scale-95 transition"
              aria-label={`Sticker ${st.label}`}
            >
              <span className="text-2xl leading-none">{st.emoji}</span>
              <span className="mt-1 rounded-full bg-slate-950/65 px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide">
                {st.text}
              </span>
            </button>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          setStickersOpen(false);
          fileRef.current?.click();
        }}
        className="mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-elevated hover:bg-elevated-hover border border-line py-2 text-xs font-semibold text-ink transition"
      >
        <ImagePlus className="w-3.5 h-3.5 text-accent-fg" />
        Pick GIF or sticker from device
      </button>
    </div>
  );

  const canSend = draft.trim().length > 0 || Boolean(pending) || Boolean(voice) || Boolean(attachment);

  return (
    <footer
      ref={composerRef}
      className="px-2.5 pt-3 sm:px-5 sm:pt-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-surface/95 backdrop-blur-xl border-t border-line"
    >
      {pending && (
        <div className="mb-2.5 flex items-center gap-3 p-2.5 rounded-xl bg-elevated border border-line-strong">
          <img
            src={pending.url}
            alt="Selected media preview"
            className="w-16 h-16 rounded-lg object-contain bg-canvas border border-line"
          />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-ink truncate">{pending.file.name}</p>
            <p className="text-[11px] text-muted">
              {pending.file.type === 'image/gif' ? 'GIF' : 'Image'} · {(pending.file.size / 1024).toFixed(0)} KB · caption is optional
            </p>
            <button
              type="button"
              onClick={() => setViewOnce((v) => !v)}
              aria-pressed={viewOnce}
              className={`mt-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                viewOnce
                  ? 'bg-accent-soft border-accent-500 text-accent-fg'
                  : 'bg-surface border-line-strong text-secondary hover:bg-elevated-hover'
              }`}
            >
              <EyeOff className="w-3 h-3" />
              View once
            </button>
          </div>
          <button
            type="button"
            onClick={clearPending}
            aria-label="Remove photo"
            className="p-1.5 rounded-lg bg-surface hover:bg-elevated-hover border border-line text-secondary"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {voice && (
        <div className="mb-2.5 flex items-center gap-3 p-2.5 rounded-xl bg-elevated border border-line-strong">
          <Mic className="w-5 h-5 text-accent-fg shrink-0" />
          <div className="flex-1 min-w-0">
            <VoicePlayer src={voice.url} durationMs={voice.durationMs} variant="preview" />
          </div>
          <button
            type="button"
            onClick={clearVoice}
            aria-label="Remove voice message"
            className="p-1.5 rounded-lg bg-surface hover:bg-elevated-hover border border-line text-secondary shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {attachment && (
        <div className="mb-2.5 flex items-center gap-3 p-2.5 rounded-xl bg-elevated border border-line-strong">
          {attachment.file.type === 'image/gif' ? (
            <img src={attachment.url} alt="GIF preview" className="w-16 h-16 rounded-lg object-contain bg-canvas border border-line" />
          ) : (
            <Paperclip className="w-5 h-5 text-accent-fg shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-ink truncate">{attachment.file.name}</p>
            <p className="text-[11px] text-muted">
              {(attachment.file.size / 1024 / 1024).toFixed(1)} MB · caption is optional
            </p>
          </div>
          <button
            type="button"
            onClick={clearAttachment}
            aria-label="Remove file"
            className="p-1.5 rounded-lg bg-surface hover:bg-elevated-hover border border-line text-secondary"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {replyTo && (
        <div className="mb-2 flex items-center gap-2 rounded-xl border border-accent-500/40 bg-accent-soft px-3 py-2">
          <Reply className="w-4 h-4 text-accent-fg shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-accent-fg">Replying to @{replyTo.sender_name}</p>
            <p className="truncate text-xs text-secondary">{previewOf(replyTo) || 'Message'}</p>
          </div>
          <button type="button" onClick={onCancelReply} aria-label="Cancel reply" className="p-1 text-secondary hover:text-ink">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void attach(file);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={attachmentRef}
        type="file"
        accept={ALLOWED_FILE_TYPES.join(',')}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) attachFile(file);
          e.target.value = '';
        }}
        className="hidden"
      />

      {recording ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 rounded-2xl border border-rose-500/50 bg-rose-50 dark:bg-rose-950/45 px-2.5 py-1.5"
        >
          <button
            type="button"
            onClick={() => stopRecorder('discard')}
            aria-label="Discard voice recording"
            title="Discard recording"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface hover:bg-elevated-hover border border-line-strong text-secondary hover:text-rose-600 dark:hover:text-rose-300 transition active:scale-95"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2.5 px-1">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-600 dark:bg-rose-500 animate-pulse" />
            <span className="text-sm font-semibold text-rose-900 dark:text-rose-100 truncate">Recording</span>
            <span className="ml-auto text-sm font-mono font-semibold tabular-nums text-rose-800 dark:text-rose-200">
              {formatDuration(recordingElapsed)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => stopRecorder('preview')}
            aria-label="Stop recording to preview"
            title="Stop and preview"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface hover:bg-elevated-hover border border-line-strong text-ink transition active:scale-95"
          >
            <Square className="w-4 h-4 fill-current" />
          </button>
          <button
            type="button"
            onClick={() => stopRecorder('send')}
            aria-label="Send voice message"
            title="Send voice message"
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-accent-600 hover:bg-accent-700 px-3 sm:px-4 text-sm font-semibold text-white shadow-sm transition active:scale-95"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="flex items-end gap-1.5 sm:gap-2"
        >
          <div className="relative sm:hidden">
            <button
              type="button"
              onClick={() => {
                setToolsOpen((open) => !open);
                setStickersOpen(false);
              }}
              aria-label="More message options"
              aria-expanded={toolsOpen}
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-line-strong bg-elevated hover:bg-elevated-hover text-secondary transition active:scale-95"
            >
              <Paperclip className="h-5 w-5" />
            </button>
            {toolsOpen && (
              <div className="absolute bottom-12 left-0 z-30 grid w-48 grid-cols-2 gap-1 rounded-xl border border-line-strong bg-surface p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    fileRef.current?.click();
                  }}
                  className="rounded-lg px-2 py-2 text-xs font-medium text-ink hover:bg-elevated"
                >
                  Photo / GIF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    attachmentRef.current?.click();
                  }}
                  className="rounded-lg px-2 py-2 text-xs font-medium text-ink hover:bg-elevated"
                >
                  File
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    setStickerTab('stickers');
                    setStickersOpen(true);
                  }}
                  className="rounded-lg px-2 py-2 text-xs font-medium text-ink hover:bg-elevated"
                >
                  Stickers
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    void startRecording();
                  }}
                  className="rounded-lg px-2 py-2 text-xs font-medium text-ink hover:bg-elevated"
                >
                  Voice
                </button>
              </div>
            )}
            {stickersOpen && renderStickerPopover()}
          </div>

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label="Send a photo or GIF"
            title="Send a photo or GIF"
            className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-elevated text-secondary transition active:scale-95 sm:inline-flex sm:hover:bg-elevated-hover sm:hover:text-ink"
          >
            <ImagePlus className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => attachmentRef.current?.click()}
            aria-label="Send a file"
            title="Send file"
            className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-elevated text-secondary transition active:scale-95 sm:inline-flex sm:hover:bg-elevated-hover sm:hover:text-ink"
          >
            <Paperclip className="w-5 h-5" />
          </button>
          <div className="relative hidden sm:block">
            <button
              type="button"
              onClick={() => setStickersOpen((v) => !v)}
              aria-label="Send emoji"
              title="Emoji & stickers"
              className="h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-xl bg-elevated hover:bg-elevated-hover border border-line-strong text-secondary hover:text-ink transition active:scale-95"
            >
              <Sticker className="w-5 h-5" />
            </button>
            {stickersOpen && renderStickerPopover()}
          </div>
          <button
            type="button"
            onClick={() => void startRecording()}
            aria-label="Record a voice message"
            title="Record a voice message"
            className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-elevated text-secondary transition active:scale-95 sm:inline-flex sm:hover:bg-elevated-hover sm:hover:text-ink"
          >
            <Mic className="w-5 h-5" />
          </button>

          {/* contentEditable enables Android Gboard/Samsung commitContent and iOS keyboard stickers/GIFs */}
          <div className="relative min-w-0 flex-1">
            {!draft && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-[11px] left-[13px] right-[13px] sm:left-[17px] sm:right-[17px] truncate text-base sm:text-sm leading-6 text-muted select-none"
              >
                {pending || voice || attachment ? 'Add a caption…' : placeholder}
              </span>
            )}
            <div
              ref={textRef}
              role="textbox"
              aria-label="Message"
              aria-multiline="true"
              contentEditable
              suppressContentEditableWarning
              enterKeyHint={touchKeyboard ? 'enter' : 'send'}
              onInput={handleInput}
              onPaste={handleInputPaste}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !touchKeyboard && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                } else if (e.key === 'Escape' && replyTo) {
                  onCancelReply();
                }
              }}
              className="min-h-[46px] max-h-36 w-full select-text overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-2xl border border-line-strong bg-input px-3 py-2.5 text-base leading-6 text-ink transition focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent-500 sm:px-4 sm:text-sm"
            />
          </div>

          {!canSend && (
            <button
              type="button"
              onClick={() => void startRecording()}
              aria-label="Record a voice message"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-elevated hover:bg-elevated-hover text-ink transition active:scale-95 sm:hidden"
            >
              <Mic className="w-5 h-5" />
            </button>
          )}

          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send"
            className={`${
              canSend ? 'inline-flex' : 'hidden sm:inline-flex'
            } h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-600 hover:bg-accent-700 text-sm font-semibold text-white shadow-sm transition disabled:opacity-40 sm:w-auto sm:gap-1.5 sm:px-4`}
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      )}
    </footer>
  );
}
