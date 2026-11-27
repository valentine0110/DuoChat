import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Pause, Play } from 'lucide-react';
import { formatDuration } from '../lib/format';

interface Props {
  src: string;
  durationMs?: number | null;
  variant?: 'own' | 'partner' | 'preview';
  disabled?: boolean;
}

const SPEEDS = [1, 1.5, 2] as const;
let pauseActivePlayer: (() => void) | null = null;

/** Compact cross-browser voice player with playback speed, scrubbing, and fallback duration handling. */
export default function VoicePlayer({ src, durationMs, variant = 'partner', disabled = false }: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [measuredDurationMs, setMeasuredDurationMs] = useState<number | null>(null);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [loadError, setLoadError] = useState(false);

  const totalMs = measuredDurationMs ?? (durationMs && durationMs > 0 ? durationMs : 0);
  const speed = SPEEDS[speedIndex];

  useEffect(() => {
    setPlaying(false);
    setCurrentMs(0);
    setMeasuredDurationMs(null);
    setLoadError(false);
  }, [src]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) audio.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    return () => {
      const audio = audioRef.current;
      if (audio) audio.pause();
      if (pauseActivePlayer === pauseSelfRef.current) {
        pauseActivePlayer = null;
      }
    };
  }, []);

  const pauseSelfRef = useRef<() => void>(() => {});
  pauseSelfRef.current = () => {
    audioRef.current?.pause();
    setPlaying(false);
  };

  const syncDuration = (audio: HTMLAudioElement) => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      setMeasuredDurationMs(Math.round(audio.duration * 1000));
    }
  };

  const togglePlay = async (e: React.MouseEvent) => {
    if (disabled) return;
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;

    if (!audio.paused) {
      audio.pause();
      setPlaying(false);
      return;
    }

    if (pauseActivePlayer && pauseActivePlayer !== pauseSelfRef.current) {
      pauseActivePlayer();
    }
    pauseActivePlayer = pauseSelfRef.current;

    try {
      setLoadError(false);
      audio.playbackRate = speed;
      await audio.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
      setLoadError(true);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    const audio = audioRef.current;
    if (!audio || totalMs <= 0) return;
    const nextMs = Number(e.target.value);
    setCurrentMs(nextMs);
    try {
      audio.currentTime = nextMs / 1000;
    } catch {
      // Ignore seek errors on streams without seekable metadata
    }
  };

  const cycleSpeed = (e: React.MouseEvent) => {
    if (disabled) return;
    e.stopPropagation();
    setSpeedIndex((i) => (i + 1) % SPEEDS.length);
  };

  const isOwn = variant === 'own';
  const progressPct = totalMs > 0 ? Math.min(100, (currentMs / totalMs) * 100) : 0;
  const displayTime = playing || currentMs > 0 ? formatDuration(currentMs) : formatDuration(totalMs);

  return (
    <div
      onClick={(e) => {
        if (!disabled) e.stopPropagation();
      }}
      className="flex min-w-[205px] max-w-full items-center gap-2.5 sm:min-w-[235px]"
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        playsInline
        onLoadedMetadata={(e) => syncDuration(e.currentTarget)}
        onDurationChange={(e) => syncDuration(e.currentTarget)}
        onTimeUpdate={(e) => setCurrentMs(Math.round(e.currentTarget.currentTime * 1000))}
        onEnded={() => {
          setPlaying(false);
          setCurrentMs(0);
          if (pauseActivePlayer === pauseSelfRef.current) pauseActivePlayer = null;
        }}
        onPause={() => setPlaying(false)}
        onError={() => {
          setPlaying(false);
          setLoadError(true);
        }}
      />

      <button
        type="button"
        onClick={(e) => void togglePlay(e)}
        disabled={disabled}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-60 ${
          isOwn
            ? 'bg-white/25 text-white hover:bg-white/35'
            : 'bg-accent-600 text-white hover:bg-accent-700'
        }`}
      >
        {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
      </button>

      <div className="min-w-0 flex-1">
        {loadError ? (
          <div className={`flex items-center gap-1.5 text-xs ${isOwn ? 'text-white' : 'text-rose-600 dark:text-rose-300'}`}>
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Could not play audio</span>
          </div>
        ) : (
          <div className="relative flex h-5 items-center">
            <div className={`h-1.5 w-full overflow-hidden rounded-full ${isOwn ? 'bg-white/30' : 'bg-line-strong'}`}>
              <div
                className={`h-full rounded-full transition-[width] duration-75 ${isOwn ? 'bg-white' : 'bg-accent-600 dark:bg-accent-400'}`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(1, totalMs)}
              step={50}
              value={Math.min(currentMs, Math.max(1, totalMs))}
              disabled={disabled || totalMs <= 0}
              onChange={handleSeek}
              onClick={(e) => e.stopPropagation()}
              aria-label="Seek voice message"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
            />
          </div>
        )}
        <div className={`mt-0.5 flex items-center justify-between text-[11px] font-medium tabular-nums ${isOwn ? 'text-white/90' : 'text-muted'}`}>
          <span>{displayTime}</span>
          {totalMs > 0 && (playing || currentMs > 0) && <span>{formatDuration(totalMs)}</span>}
        </div>
      </div>

      <button
        type="button"
        onClick={cycleSpeed}
        disabled={disabled}
        aria-label={`Playback speed ${speed}x`}
        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums transition ${
          isOwn
            ? 'bg-white/20 text-white hover:bg-white/30'
            : 'bg-elevated-hover text-ink hover:opacity-85 border border-line'
        }`}
      >
        {speed}x
      </button>
    </div>
  );
}
