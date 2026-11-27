export interface BuiltinSticker {
  id: string;
  label: string;
  emoji: string;
  bg: [string, string];
  text: string;
}

export const BUILTIN_STICKERS: BuiltinSticker[] = [
  { id: 'hi', label: 'Hey!', emoji: '👋', bg: ['#6366f1', '#3b82f6'], text: 'HEY!' },
  { id: 'love', label: 'Love', emoji: '💖', bg: ['#ec4899', '#f43f5e'], text: 'LOVE YOU' },
  { id: 'lol', label: 'HAHA', emoji: '😂', bg: ['#f59e0b', '#ef4444'], text: 'HAHAHA' },
  { id: 'fire', label: 'Fire', emoji: '🔥', bg: ['#f97316', '#dc2626'], text: 'SO GOOD' },
  { id: 'yay', label: 'Party', emoji: '🥳', bg: ['#8b5cf6', '#ec4899'], text: 'YAY!!' },
  { id: 'ok', label: 'On it', emoji: '🫡', bg: ['#10b981', '#0d9488'], text: 'ON IT!' },
  { id: 'miss', label: 'Miss you', emoji: '🥺', bg: ['#6366f1', '#a855f7'], text: 'MISS U' },
  { id: 'cheers', label: 'Cheers', emoji: '🥂', bg: ['#eab308', '#f97316'], text: 'CHEERS' },
  { id: 'cool', label: 'Cool', emoji: '😎', bg: ['#0284c7', '#4f46e5'], text: 'COOL' },
  { id: 'hug', label: 'Hug', emoji: '🫂', bg: ['#14b8a6', '#3b82f6'], text: 'BIG HUG' },
  { id: 'yes', label: '100%', emoji: '💯', bg: ['#e11d48', '#be123c'], text: '100%' },
  { id: 'gn', label: 'Sleepy', emoji: '😴', bg: ['#334155', '#1e293b'], text: 'GOODNIGHT' },
];

/** Renders a sticker badge SVG onto a transparent 256x256 PNG File for reliable cross-device display. */
export async function renderStickerToFile(sticker: BuiltinSticker): Promise<File> {
  const size = 256;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 256 256">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${sticker.bg[0]}"/>
        <stop offset="100%" stop-color="${sticker.bg[1]}"/>
      </linearGradient>
    </defs>
    <rect x="14" y="14" width="228" height="228" rx="56" fill="url(#g)"/>
    <rect x="20" y="20" width="216" height="216" rx="50" fill="none" stroke="rgba(255,255,255,0.32)" stroke-width="4"/>
    <text x="128" y="132" text-anchor="middle" font-size="96">${sticker.emoji}</text>
    <rect x="34" y="168" width="188" height="44" rx="22" fill="rgba(15,23,42,0.72)"/>
    <text x="128" y="197" text-anchor="middle" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="22" letter-spacing="1.2">${sticker.text}</text>
  </svg>`;

  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to render sticker'));
      el.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0, size, size);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );
    if (!pngBlob) throw new Error('Could not encode sticker');
    return new File([pngBlob], `sticker-${sticker.id}.png`, { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}
