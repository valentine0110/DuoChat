import { useEffect, useState } from 'react';
import { ImagePlus, Loader2, Search } from 'lucide-react';
import { BUILTIN_STICKERS, type BuiltinSticker, renderStickerToFile } from '../lib/stickers';
import { supabase } from '../lib/supabase';
import type { GifItem } from '../types/chat';

export const QUICK_EMOJIS = ['💖', '🔥', '😂', '🥳', '🙌', '😎', '✨', '🎉', '💯', '🫶', '🥹', '🤩'];

interface Props {
  tab: 'emoji' | 'stickers' | 'gifs';
  onTabChange: (tab: 'emoji' | 'stickers' | 'gifs') => void;
  onSelectEmoji: (emoji: string) => void;
  onSelectFile: (file: File) => void;
  onPickDeviceFile: () => void;
  onError: (message: string) => void;
}

export default function StickerDrawer({
  tab,
  onTabChange,
  onSelectEmoji,
  onSelectFile,
  onPickDeviceFile,
  onError,
}: Props) {
  const [gifQuery, setGifQuery] = useState('');
  const [gifs, setGifs] = useState<GifItem[]>([]);
  const [loadingGifs, setLoadingGifs] = useState(false);
  const [gifNotice, setGifNotice] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    if (tab !== 'gifs') return;
    if (!supabase) {
      setGifNotice('Connect Supabase with a Tenor or Giphy API key to search GIFs online.');
      return;
    }

    let alive = true;
    const timer = window.setTimeout(async () => {
      setLoadingGifs(true);
      setGifNotice(null);
      try {
        const { data, error } = await supabase!.functions.invoke('gif-search', {
          body: { query: gifQuery.trim() },
        });
        if (!alive) return;
        if (error) {
          setGifs([]);
          setGifNotice('GIF search service is not deployed yet — pick a saved GIF from your device below.');
        } else {
          const payload = data as { configured?: boolean; results?: GifItem[]; error?: string } | null;
          setGifs(payload?.results ?? []);
          if (payload?.configured === false) {
            setGifNotice(payload.error || 'GIF search needs TENOR_API_KEY or GIPHY_API_KEY configured.');
          }
        }
      } catch {
        if (alive) setGifNotice('Could not reach GIF search right now.');
      } finally {
        if (alive) setLoadingGifs(false);
      }
    }, gifQuery.trim() ? 320 : 0);

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [tab, gifQuery]);

  const pickSticker = async (sticker: BuiltinSticker) => {
    try {
      const file = await renderStickerToFile(sticker);
      onSelectFile(file);
    } catch {
      onError('Could not attach that sticker.');
    }
  };

  const pickGif = async (item: GifItem) => {
    if (!supabase || downloadingId) return;
    setDownloadingId(item.id);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
      if (!baseUrl || !anonKey) throw new Error('Supabase URL missing');

      const res = await fetch(`${baseUrl}/functions/v1/gif-search`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: anonKey,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ downloadUrl: item.gifUrl }),
      });
      if (!res.ok) throw new Error('Could not download GIF');
      const blob = await res.blob();
      const file = new File([blob], `${item.id || 'gif'}.gif`, { type: 'image/gif' });
      onSelectFile(file);
    } catch {
      onError('Could not download that GIF.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="absolute bottom-12 left-0 z-30 w-72 rounded-2xl border border-line-strong bg-surface p-2.5 shadow-2xl animate-pop">
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-elevated p-1 mb-2 border border-line">
        {(['emoji', 'stickers', 'gifs'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => onTabChange(key)}
            className={`py-1 rounded-lg text-xs font-semibold capitalize transition ${
              tab === key ? 'bg-surface text-ink shadow-sm border border-line' : 'text-muted hover:text-ink'
            }`}
          >
            {key === 'gifs' ? 'GIFs' : key}
          </button>
        ))}
      </div>

      {tab === 'emoji' && (
        <div className="grid grid-cols-4 gap-1">
          {QUICK_EMOJIS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onSelectEmoji(s)}
              className="rounded-lg p-2 text-2xl hover:bg-elevated transition"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {tab === 'stickers' && (
        <div className="grid grid-cols-3 gap-1.5 max-h-56 overflow-y-auto pr-0.5">
          {BUILTIN_STICKERS.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => void pickSticker(st)}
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

      {tab === 'gifs' && (
        <div className="space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={gifQuery}
              onChange={(e) => setGifQuery(e.target.value)}
              placeholder="Search GIFs…"
              aria-label="Search GIFs"
              className="w-full pl-8 pr-2.5 py-1.5 rounded-xl bg-input text-ink border border-line-strong text-xs placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
            />
          </div>
          {loadingGifs ? (
            <div className="flex justify-center py-8 text-muted">
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
          ) : gifNotice ? (
            <div className="rounded-xl border border-dashed border-line-strong bg-elevated/60 p-3 text-center text-[11px] text-muted leading-relaxed">
              {gifNotice}
            </div>
          ) : gifs.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted">No GIFs found.</p>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 max-h-52 overflow-y-auto pr-0.5">
              {gifs.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  disabled={Boolean(downloadingId)}
                  onClick={() => void pickGif(g)}
                  className="relative aspect-[4/3] overflow-hidden rounded-xl border border-line bg-elevated hover:opacity-90 transition"
                  aria-label={g.title || 'GIF'}
                >
                  <img src={g.previewUrl} alt={g.title} loading="lazy" className="h-full w-full object-cover" />
                  {downloadingId === g.id && (
                    <span className="absolute inset-0 grid place-items-center bg-black/50 text-white">
                      <Loader2 className="w-4 h-4 animate-spin" />
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={onPickDeviceFile}
        className="mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-elevated hover:bg-elevated-hover border border-line py-2 text-xs font-semibold text-ink transition"
      >
        <ImagePlus className="w-3.5 h-3.5 text-accent-fg" />
        Pick GIF or sticker from device
      </button>
    </div>
  );
}
