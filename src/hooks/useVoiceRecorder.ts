import { useCallback, useEffect, useRef, useState } from 'react';
import { extensionForAudio, normalizeAudioMime } from '../lib/image';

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
const BAR_COUNT = 16;

export interface VoiceRecordingResult {
  file: File;
  durationMs: number;
}

function createRecorder(stream: MediaStream): MediaRecorder {
  if (typeof MediaRecorder.isTypeSupported === 'function') {
    for (const candidate of AUDIO_MIME_CANDIDATES) {
      if (MediaRecorder.isTypeSupported(candidate)) {
        try {
          return new MediaRecorder(stream, { mimeType: candidate, audioBitsPerSecond: 32_000 });
        } catch {
          try {
            return new MediaRecorder(stream, { mimeType: candidate });
          } catch {
            // Try next candidate
          }
        }
      }
    }
  }
  try {
    return new MediaRecorder(stream, { audioBitsPerSecond: 32_000 });
  } catch {
    return new MediaRecorder(stream);
  }
}

export function useVoiceRecorder({
  onPreview,
  onSendDirect,
  onError,
  onBeforeStart,
}: {
  onPreview: (result: VoiceRecordingResult) => void;
  onSendDirect: (result: VoiceRecordingResult) => void;
  onError: (message: string) => void;
  onBeforeStart?: () => void;
}) {
  const [recording, setRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(BAR_COUNT).fill(18));

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterTimerRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startTimeRef = useRef(0);
  const actionRef = useRef<'preview' | 'send' | 'discard'>('preview');

  const cleanup = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
    chunksRef.current = [];
    setLevels(Array(BAR_COUNT).fill(18));
    setRecording(false);
    setElapsedMs(0);
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const stop = useCallback((action: 'preview' | 'send' | 'discard') => {
    actionRef.current = action;
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
        return;
      } catch {
        // Fall through
      }
    }
    cleanup();
  }, [cleanup]);

  const start = useCallback(async () => {
    if (recording) return;
    if (!window.isSecureContext) {
      onError('Voice recording requires HTTPS or localhost.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onError('Voice messages are not supported in this browser.');
      return;
    }

    onBeforeStart?.();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        onError('No microphone was found on this device.');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        onError('Microphone is busy in another app.');
      } else {
        onError('Allow microphone access to record a voice message.');
      }
      return;
    }

    const setupMeter = () => {
      try {
        const AC =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        const ctx = new AC();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        meterTimerRef.current = window.setInterval(() => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i += 1) sum += data[i];
          const avg = sum / Math.max(1, data.length);
          const pct = Math.min(100, Math.max(14, Math.round((avg / 140) * 100)));
          setLevels((prev) => [...prev.slice(1), pct]);
        }, 90);
      } catch {
        /* meter is visual enhancement only */
      }
    };

    const startWithRecorder = (rec: MediaRecorder) => {
      streamRef.current = stream;
      recorderRef.current = rec;
      chunksRef.current = [];
      actionRef.current = 'preview';
      startTimeRef.current = Date.now();

      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onerror = () => {
        cleanup();
        onError('Voice recording failed. Try again.');
      };
      rec.onstop = () => {
        const action = actionRef.current;
        const rawMime = rec.mimeType || chunksRef.current[0]?.type || 'audio/webm';
        const mime = normalizeAudioMime(rawMime);
        const rawChunks = chunksRef.current.slice();
        const durationMs = Math.min(MAX_VOICE_DURATION_MS, Math.max(1, Date.now() - startTimeRef.current));
        cleanup();

        if (action === 'discard') return;
        const blob = new Blob(rawChunks, { type: mime });
        if (blob.size < 64) {
          onError('Voice message was too short. Hold or speak a little longer.');
          return;
        }
        if (blob.size > MAX_VOICE_BYTES) {
          onError('Voice message must be 10 MB or smaller.');
          return;
        }

        const file = new File([blob], `voice-${Date.now()}.${extensionForAudio(mime)}`, { type: mime });
        const result = { file, durationMs };
        if (action === 'send') onSendDirect(result);
        else onPreview(result);
      };

      try {
        rec.start(250);
      } catch {
        const fallback = new MediaRecorder(stream);
        startWithRecorder(fallback);
        return;
      }

      setupMeter();
      setElapsedMs(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        const nextElapsed = Date.now() - startTimeRef.current;
        setElapsedMs(nextElapsed);
        if (nextElapsed >= MAX_VOICE_DURATION_MS) stop('preview');
      }, 200);
    };

    try {
      startWithRecorder(createRecorder(stream));
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      cleanup();
      onError('Could not start voice recording on this device.');
    }
  }, [recording, onBeforeStart, onError, onPreview, onSendDirect, cleanup, stop]);

  return { recording, elapsedMs, levels, start, stop };
}
