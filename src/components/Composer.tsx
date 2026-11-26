import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EyeOff, ImagePlus, Mic, Paperclip, Reply, Send, Square, Sticker, X } from 'lucide-react';
import { ALLOWED_FILE_TYPES, ALLOWED_IMAGE_TYPES, prepareImage, validateAttachment, validateImage } from '../lib/image';
import { previewOf } from '../lib/format';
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

export default function Composer({ placeholder, replyTo, onCancelReply, onSend, onTyping, onError }: Props) {
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<PendingImage | null>(null);
  const [voice, setVoice] = useState<PendingVoice | null>(null);
  const [attachment, setAttachment] = useState<PendingImage | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [stickersOpen, setStickersOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [viewOnce, setViewOnce] = useState(false);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const attachmentRef = useRef<HTMLInputElement | null>(null);
  const pendingUrlRef = useRef<string | null>(null);
  const voiceUrlRef = useRef<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingStartedAt = useRef(0);

  // On phones Enter should add a new line (the Send button sends); on computers Enter sends.
  const touchKeyboard = useMemo(() => window.matchMedia?.('(pointer: coarse)').matches ?? false, []);

  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [draft]);

  useEffect(() => {
    if (replyTo) textRef.current?.focus();
  }, [replyTo]);

  useEffect(() => {
    pendingUrlRef.current = pending?.url ?? null;
  }, [pending]);
  useEffect(() => { voiceUrlRef.current = voice?.url ?? null; }, [voice]);
  useEffect(
    () => () => {
      if (pendingUrlRef.current) URL.revokeObjectURL(pendingUrlRef.current);
      if (voiceUrlRef.current) URL.revokeObjectURL(voiceUrlRef.current);
      recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
    },
    []
  );

  const clearPending = useCallback(() => {
    setPending((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
    setViewOnce(false);
    if (fileRef.current) fileRef.current.value = '';
  }, []);

  const clearVoice = useCallback(() => {
    setVoice((prev) => { if (prev) URL.revokeObjectURL(prev.url); return null; });
  }, []);
  const clearAttachment = useCallback(() => setAttachment((prev) => { if (prev) URL.revokeObjectURL(prev.url); return null; }), []);

  const attach = useCallback(
    async (file: File) => {
      if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
        onError('Only JPEG, PNG, GIF or WebP images can be sent.');
        return;
      }
      const prepared = await prepareImage(file);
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
    [clearAttachment, clearVoice, onError]
  );

  const attachFile = (file: File) => {
    const problem = validateAttachment(file);
    if (problem) return onError(problem);
    clearPending(); clearVoice();
    setAttachment((prev) => { if (prev) URL.revokeObjectURL(prev.url); return { file, url: URL.createObjectURL(file) }; });
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      onError('Voice messages are not supported by this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (!blob.size) return;
        if (blob.size > 10 * 1024 * 1024) { onError('Voice message is too large (max 10 MB).'); return; }
        const file = new File([blob], `voice-${Date.now()}.webm`, { type: blob.type || 'audio/webm' });
        clearPending();
        setVoice((prev) => { if (prev) URL.revokeObjectURL(prev.url); return { file, url: URL.createObjectURL(file), durationMs: Date.now() - recordingStartedAt.current }; });
      };
      recorderRef.current = recorder;
      recordingStartedAt.current = Date.now();
      recorder.start();
      setRecording(true);
    } catch {
      onError('Microphone access was blocked. Allow it in your browser settings and try again.');
    }
  };

  const stopRecording = () => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    setRecording(false);
  };

  // Paste or drop a photo anywhere on the page
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith('image/'));
      const file = item?.getAsFile();
      if (file) {
        e.preventDefault();
        void attach(file);
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      const file = Array.from(e.dataTransfer?.files ?? []).find((f) => f.type.startsWith('image/'));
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

  const submit = () => {
    const text = draft.trim();
    if (!text && !pending && !voice && !attachment) return;
    onSend({ text, file: pending?.file ?? null, voice: voice ? { file: voice.file, durationMs: voice.durationMs } : null, attachment: attachment?.file ?? null, viewOnce: Boolean(pending && viewOnce), replyTo });
    setDraft('');
    clearPending();
    clearVoice();
    clearAttachment();
    onCancelReply();
    textRef.current?.focus();
  };

  const canSend = draft.trim().length > 0 || Boolean(pending) || Boolean(voice) || Boolean(attachment);

  return (
    <footer className="px-2.5 pt-3 sm:px-5 sm:pt-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-slate-900/95 backdrop-blur-xl border-t border-slate-800">
      {pending && (
        <div className="mb-2.5 flex items-center gap-3 p-2 rounded-xl bg-slate-800/70 border border-slate-700">
          <img src={pending.url} alt="Selected photo preview" className="w-14 h-14 rounded-lg object-cover" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-slate-200 truncate">{pending.file.name}</p>
            <p className="text-[11px] text-slate-400">{(pending.file.size / 1024).toFixed(0)} KB · caption is optional</p>
            <button
              type="button"
              onClick={() => setViewOnce((v) => !v)}
              aria-pressed={viewOnce}
              className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border transition-colors ${
                viewOnce
                  ? 'bg-accent-600/30 border-accent-500 text-accent-200'
                  : 'bg-slate-800 border-slate-600 text-slate-300 hover:bg-slate-700'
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
            className="p-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {voice && (
        <div className="mb-2.5 flex items-center gap-3 p-2 rounded-xl bg-slate-800/70 border border-slate-700">
          <Mic className="w-5 h-5 text-accent-300" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-slate-200">Voice message · {(voice.durationMs / 1000).toFixed(1)}s</p>
            <audio controls src={voice.url} className="mt-1 h-7 max-w-full" />
          </div>
          <button type="button" onClick={clearVoice} aria-label="Remove voice message" className="p-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200"><X className="w-4 h-4" /></button>
        </div>
      )}
      {attachment && (
        <div className="mb-2.5 flex items-center gap-3 p-2 rounded-xl bg-slate-800/70 border border-slate-700">
          <Paperclip className="w-5 h-5 text-accent-300" /><div className="min-w-0 flex-1"><p className="text-xs font-medium truncate">{attachment.file.name}</p><p className="text-[11px] text-slate-400">{(attachment.file.size / 1024 / 1024).toFixed(1)} MB · caption is optional</p></div>
          <button type="button" onClick={clearAttachment} aria-label="Remove file" className="p-1.5 rounded-lg bg-slate-700"><X className="w-4 h-4" /></button>
        </div>
      )}

      {replyTo && (
        <div className="mb-2 flex items-center gap-2 rounded-xl border border-accent-500/40 bg-accent-950/40 px-3 py-2">
          <Reply className="w-4 h-4 text-accent-300 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-accent-200">Replying to @{replyTo.sender_name}</p>
            <p className="truncate text-xs text-slate-300">{previewOf(replyTo) || 'Message'}</p>
          </div>
          <button type="button" onClick={onCancelReply} aria-label="Cancel reply" className="p-1 text-slate-300">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex items-end gap-1.5 sm:gap-2"
      >
        <input
          ref={fileRef}
          type="file"
          accept={ALLOWED_IMAGE_TYPES.join(',')}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void attach(file);
            e.target.value = '';
          }}
          className="hidden"
        />
        <input ref={attachmentRef} type="file" accept={ALLOWED_FILE_TYPES.join(',')} onChange={(e) => { const file = e.target.files?.[0]; if (file) attachFile(file); e.target.value = ''; }} className="hidden" />

        <div className="relative sm:hidden">
          <button
            type="button"
            onClick={() => { setToolsOpen((open) => !open); setStickersOpen(false); }}
            aria-label="More message options"
            aria-expanded={toolsOpen}
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 transition active:scale-95"
          >
            <Paperclip className="h-5 w-5" />
          </button>
          {toolsOpen && (
            <div className="absolute bottom-12 left-0 z-30 grid w-44 grid-cols-2 gap-1 rounded-xl border border-slate-700 bg-slate-800 p-1.5 shadow-xl">
              <button type="button" onClick={() => { setToolsOpen(false); fileRef.current?.click(); }} className="rounded-lg px-2 py-2 text-xs text-slate-200 hover:bg-slate-700">Photo</button>
              <button type="button" onClick={() => { setToolsOpen(false); attachmentRef.current?.click(); }} className="rounded-lg px-2 py-2 text-xs text-slate-200 hover:bg-slate-700">File</button>
              <button type="button" onClick={() => { setToolsOpen(false); setStickersOpen(true); }} className="rounded-lg px-2 py-2 text-xs text-slate-200 hover:bg-slate-700">Sticker</button>
              <button type="button" onClick={() => { setToolsOpen(false); void startRecording(); }} className="rounded-lg px-2 py-2 text-xs text-slate-200 hover:bg-slate-700">Voice</button>
            </div>
          )}
          {stickersOpen && (
            <div className="absolute bottom-12 left-0 z-30 grid w-44 grid-cols-4 gap-1 rounded-xl border border-slate-700 bg-slate-800 p-2 shadow-xl">
              {['💖','🔥','😂','🥳','🙌','😎','✨','🎉','💯','🫶','🥹','🤩'].map((s) => <button key={s} type="button" onClick={() => { setDraft(s); setStickersOpen(false); textRef.current?.focus(); }} className="rounded-lg p-2 text-2xl hover:bg-slate-700">{s}</button>)}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          aria-label="Send a photo"
          title="Send a photo"
          className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 transition active:scale-95 sm:inline-flex sm:hover:bg-slate-700"
        >
          <ImagePlus className="w-5 h-5" />
        </button>
        <button type="button" onClick={() => attachmentRef.current?.click()} aria-label="Send a file" title="Send file" className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 transition active:scale-95 sm:inline-flex sm:hover:bg-slate-700"><Paperclip className="w-5 h-5" /></button>
        <div className="relative hidden sm:block">
          <button type="button" onClick={() => setStickersOpen((v) => !v)} aria-label="Send sticker" title="Send sticker" className="h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 transition active:scale-95"><Sticker className="w-5 h-5" /></button>
          {stickersOpen && <div className="absolute bottom-12 left-0 z-30 grid grid-cols-4 gap-1 w-44 p-2 rounded-xl bg-slate-800 border border-slate-700 shadow-xl">{['💖','🔥','😂','🥳','🙌','😎','✨','🎉','💯','🫶','🥹','🤩'].map((s) => <button key={s} type="button" onClick={() => { setDraft(s); setStickersOpen(false); textRef.current?.focus(); }} className="p-2 text-2xl hover:bg-slate-700 rounded-lg">{s}</button>)}</div>}
        </div>
        <button
          type="button"
          onClick={recording ? stopRecording : () => void startRecording()}
          aria-label={recording ? 'Stop recording voice message' : 'Record a voice message'}
          title={recording ? 'Stop recording' : 'Record a voice message'}
          className={`hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition active:scale-95 sm:inline-flex ${recording ? 'bg-rose-600 border-rose-500 text-white animate-pulse' : 'bg-slate-800 sm:hover:bg-slate-700 border-slate-700 text-slate-300'}`}
        >
          {recording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-5 h-5" />}
        </button>

        <textarea
          ref={textRef}
          rows={1}
          value={draft}
          maxLength={4000}
          onChange={(e) => {
            setDraft(e.target.value);
            if (e.target.value) onTyping();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !touchKeyboard && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            } else if (e.key === 'Escape' && replyTo) {
              onCancelReply();
            }
          }}
          placeholder={pending || voice ? 'Add a caption…' : placeholder}
          aria-label="Message"
          enterKeyHint={touchKeyboard ? 'enter' : 'send'}
          className="min-w-0 flex-1 resize-none rounded-2xl border border-slate-700 bg-slate-950/45 px-3 py-2.5 text-base leading-6 placeholder:text-slate-500 transition focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent-500 sm:px-4 sm:text-sm"
        />

        <button
          type="submit"
          disabled={!canSend}
          aria-label="Send"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-600 text-sm font-semibold text-white shadow-sm shadow-accent-950/50 transition disabled:opacity-40 sm:w-auto sm:gap-1.5 sm:px-4 sm:hover:bg-accent-500"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </footer>
  );
}
