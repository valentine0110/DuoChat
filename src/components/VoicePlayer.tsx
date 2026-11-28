import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Pause, Play } from 'lucide-react';
import { formatDuration } from '../lib/format';

interface Props {
  src: string;
  durationMs?: number | null;
  variant?: 'own' | 'partner' | 'preview';
  disabled?: boolean;
  onMediaError?: () => void;
}

const SPEEDS = [1, 1.5, 2] as const;
const BAR_COUNT = 24;
let pauseActivePlayer: (() => void) | null = null;

function fallbackBars(seedStr: string): number[] {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i += 1) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < BAR_COUNT; i += 1) {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    const raw = (h >>> 0) % 70;
    bars.push(24 + raw);
  }
  return bars;
}

/** Cross-browser voice player with waveform scrubber, playback speed, and expired-URL recovery. */
export default function VoicePlayer({ src, durationMs, variant = 'partner', disabled = false, onMediaError }: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const retriedRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [measuredDurationMs, setMeasuredDurationMs] = useState<number | null>(null);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [waveform, setWaveform] = useState<number[]>(() => fallbackBars(src));

  const totalMs = measuredDurationMs ?? (durationMs && durationMs > 0 ? durationMs : 0);
  const speed = SPEEDS[speedIndex];
  const staticFallback = useMemo(() => fallbackBars(src), [src]);

  useEffect(() => {
    setPlaying(false);
    setCurrentMs(0);
    setMeasuredDurationMs(null);
    setLoadError(false);
    retriedRef.current = false;
    setWaveform(staticFallback);

    let active = true;
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC || !src) return;

    fetch(src)
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error('fetch failed'))))
      .then(async (buf) => {
        const ctx = new AC();
        try {
          const decoded = await ctx.decodeAudioData(buf);
          if (!active) return;
          const samples = decoded.getChannelData(0);
          const blockSize = Math.max(1, Math.floor(samples.length / BAR_COUNT));
          const bars: number[] = [];
          let peakMax = 0.01;
          for (let i = 0; i < BAR_COUNT; i += 1) {
            const start = i * blockSize;
            let peak = 0;
            for (let j = 0; j < blockSize && start + j < samples.length; j += 1) {
              const v = Math.abs(samples[start + j]);
              if (v > peak) peak = v;
            }
            if (peak > peakMax) peakMax = peak;
            bars.push(peak);
          }
          setWaveform(bars.map((v) => Math.min(100, Math.max(18, Math.round((v / peakMax) * 100)))));
        } finally {
          void ctx.close().catch(() => {});
        }
      })
      .catch(() => {
        /* keep fallback bars cleanly */
      });

    return () => {
      active = false;
    };
  }, [src, staticFallback]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) audio.playbackRate = speed;
  }, [speed]);

  const pauseSelfRef = useRef<() => void>(() => {});
  pauseSelfRef.current = () => {
    audioRef.current?.pause();
    setPlaying(false);
  };

  useEffect(() => {
    return () => {
      const audio = audioRef.current;
      if (audio) audio.pause();
      if (pauseActivePlayer === pauseSelfRef.current) pauseActivePlayer = null;
    };
  }, []);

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
      if (!retriedRef.current && onMediaError) {
        retriedRef.current = true;
        onMediaError();
      } else {
        setLoadError(true);
      }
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
      /* ignore non-seekable metadata */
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
      className="flex min-w-[210px] max-w-full items-center gap-2.5 sm:min-w-[245px]"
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
          if (!retriedRef.current && onMediaError) {
            retriedRef.current = true;
            onMediaError();
          } else {
            setLoadError(true);
          }
        }}
      />

      <button
        type="button"
        onClick={(e) => void togglePlay(e)}
        disabled={disabled}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-60 ${
          isOwn ? 'bg-white/25 text-white hover:bg-white/35' : 'bg-accent-600 text-white hover:bg-accent-700'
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
          <div className="relative flex h-6 items-center gap-[2px]" aria-hidden="true">
            {waveform.map((height, idx) => {
              const barPct = ((idx + 0.5) / waveform.length) * 100;
              const filled = barPct <= progressPct;
              return (
                <span
                  key={idx}
                  style={{ height: `${Math.max(20, height)}%` }}
                  className={`flex-1 rounded-full transition-colors ${
                    filled
                      ? isOwn
                        ? 'bg-white'
                        : 'bg-accent-600 dark:bg-accent-400'
                      : isOwn
                        ? 'bg-white/35'
                        : 'bg-line-strong'
                  }`}
                />
              );
            })}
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
        <div
          className={`mt-0.5 flex items-center justify-between text-[11px] font-medium tabular-nums ${
            isOwn ? 'text-white/90' : 'text-muted'
          }`}
        >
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
          isOwn ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-elevated-hover text-ink border border-line'
        }`}
      >
        {speed}x
      </button>
    </div>
  );
}
