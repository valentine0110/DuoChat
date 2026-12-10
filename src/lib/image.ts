export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // must match the bucket limit in supabase/01_setup (1).sql
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const ALLOWED_FILE_TYPES = [
  'application/pdf', 'text/plain', 'text/csv',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'video/mp4', 'video/webm', 'video/quicktime', 'image/gif',
];

const BLOCKED_ATTACHMENT_EXT_RE = /\.(exe|msi|bat|cmd|com|scr|pif|vbs|vbe|wsf|wsh|ps1|psm1|dll|sys|drv|cpl|hta|reg|jar|apk|ipa|dmg|pkg|deb|rpm|appimage)$/i;
const BLOCKED_ATTACHMENT_MIMES = new Set([
  'application/x-msdownload',
  'application/x-executable',
  'application/x-dosexec',
  'application/x-msdos-program',
  'application/x-ms-installer',
]);
const TEXT_ATTACHMENT_EXT_RE = /\.(py|pyw|cpp|cc|cxx|c|h|hpp|hh|html?|css|scss|sass|less|js|mjs|cjs|ts|tsx|jsx|json|jsonc|md|markdown|txt|text|csv|tsv|xml|yaml|yml|toml|ini|conf|cfg|env|sql|sh|bash|zsh|fish|rs|go|java|kt|kts|swift|rb|php|r|lua|pl|pm|scala|dart|vue|svelte|astro|dockerfile|makefile|gitignore|log)$/i;

const MAX_DIMENSION = 1600;
const RECOMPRESS_ABOVE_BYTES = 1024 * 1024;
const IMAGE_NAME_RE = /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|tiff?|apng)$/i;

const EXT_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

const AUDIO_EXT_BY_TYPE: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
};

export const extensionFor = (mime: string) => EXT_BY_TYPE[normalizeImageMime(mime)] ?? 'jpg';

/** Strips codec parameters and maps browser aliases to Supabase-allowed audio MIME types. */
export function normalizeAudioMime(mime: string): string {
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-m4a' || base === 'audio/m4a' || base === 'audio/aac' || base === 'video/mp4') {
    return 'audio/mp4';
  }
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'video/webm') return 'audio/webm';
  if (base === 'application/ogg') return 'audio/ogg';
  return base || 'audio/webm';
}

export const extensionForAudio = (mime: string) =>
  AUDIO_EXT_BY_TYPE[normalizeAudioMime(mime)] ?? 'webm';

export function normalizeImageMime(mime: string): string {
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base === 'image/jpg' || base === 'image/pjpeg') return 'image/jpeg';
  if (base === 'image/x-png') return 'image/png';
  return base;
}

function replaceExtension(name: string, ext: string, fallbackBase: string): string {
  const clean = name.replace(/\.[^.]+$/, '') || fallbackBase;
  return `${clean}.${ext}`;
}

async function sniffMagicMime(file: File): Promise<string | null> {
  try {
    const buf = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (buf.length >= 6) {
      const head6 = String.fromCharCode(...buf.slice(0, 6));
      if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'image/gif';
    }
    if (buf.length >= 12) {
      const riff = String.fromCharCode(...buf.slice(0, 4));
      const webp = String.fromCharCode(...buf.slice(8, 12));
      if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp';
    }
    if (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return 'image/png';
    }
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
    }
  } catch {
    return null;
  }
  return null;
}

/** Ensures clipboard/keyboard images have an accurate MIME type before processing. */
export async function normalizeImageFile(file: File): Promise<File> {
  const normalized = normalizeImageMime(file.type);
  const sniffed = await sniffMagicMime(file);
  const targetMime = sniffed ?? normalized;
  if (!targetMime || targetMime === file.type) return file;
  const ext = EXT_BY_TYPE[targetMime];
  const nextName = ext ? replaceExtension(file.name || 'image', ext, 'image') : (file.name || 'image');
  return new File([file], nextName, { type: targetMime, lastModified: file.lastModified });
}

/** Detects animated WebP stickers so recompression never strips their frames. */
export async function isAnimatedWebP(file: File): Promise<boolean> {
  try {
    const bytes = new Uint8Array(await file.slice(0, 16384).arrayBuffer());
    if (bytes.length < 16) return false;
    if (String.fromCharCode(...bytes.slice(0, 4)) !== 'RIFF') return false;
    if (String.fromCharCode(...bytes.slice(8, 12)) !== 'WEBP') return false;
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const chunk = String.fromCharCode(...bytes.slice(offset, offset + 4));
      const size =
        (bytes[offset + 4] |
          (bytes[offset + 5] << 8) |
          (bytes[offset + 6] << 16) |
          (bytes[offset + 7] << 24)) >>>
        0;
      if (chunk === 'ANIM' || chunk === 'ANMF') return true;
      if (chunk === 'VP8X' && offset + 8 < bytes.length && (bytes[offset + 8] & 0x02) !== 0) {
        return true;
      }
      offset += 8 + size + (size & 1);
    }
  } catch {
    return false;
  }
  return false;
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
}

/**
 * Downscales big photos and re-encodes when needed so they upload fast and stay under the size limit.
 * Animated GIFs and animated WebP stickers are never re-encoded, and PNG/WebP transparency is preserved.
 */
export async function prepareImage(rawFile: File): Promise<File> {
  const file = await normalizeImageFile(rawFile);
  if (file.type === 'image/gif') return file;
  if (file.type === 'image/webp' && (await isAnimatedWebP(file))) return file;

  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const longest = Math.max(bitmap.width, bitmap.height);
    const needsResize = longest > MAX_DIMENSION;
    const isAllowed = ALLOWED_IMAGE_TYPES.includes(file.type);

    if (isAllowed && !needsResize && file.size <= RECOMPRESS_ABOVE_BYTES) {
      bitmap.close();
      return file;
    }

    const scale = needsResize ? MAX_DIMENSION / longest : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }

    const preserveAlpha = file.type === 'image/png' || file.type === 'image/webp' || !isAllowed;
    let blob: Blob | null = null;

    if (preserveAlpha) {
      ctx.drawImage(bitmap, 0, 0, width, height);
      blob = await canvasToBlob(canvas, 'image/webp', 0.9);
      if (!blob || !ALLOWED_IMAGE_TYPES.includes(blob.type)) {
        blob = await canvasToBlob(canvas, 'image/png');
      }
      // If a huge 4K screenshot in lossless/WebP still exceeds the 5 MB bucket limit, encode as JPEG.
      if (blob && blob.size > MAX_IMAGE_BYTES) {
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.globalCompositeOperation = 'source-over';
        blob = await canvasToBlob(canvas, 'image/jpeg', 0.85);
      }
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);
      blob = await canvasToBlob(canvas, 'image/jpeg', 0.85);
    }
    bitmap.close();

    if (!blob || !ALLOWED_IMAGE_TYPES.includes(blob.type)) return file;
    if (isAllowed && !needsResize && file.size <= MAX_IMAGE_BYTES && blob.size >= file.size) {
      return file;
    }

    return new File([blob], replaceExtension(file.name || 'image', extensionFor(blob.type), 'image'), {
      type: blob.type,
    });
  } catch {
    return file;
  }
}

/** Extracts a pasted/dropped image file synchronously so callers can preventDefault() safely. */
export function findImageFileInDataTransfer(dt: DataTransfer | null | undefined): File | null {
  if (!dt) return null;
  for (const file of Array.from(dt.files ?? [])) {
    if (file.type.startsWith('image/') || (!file.type && IMAGE_NAME_RE.test(file.name))) {
      return file;
    }
  }
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind !== 'file') continue;
    if (item.type.startsWith('image/') || item.type === '') {
      const file = item.getAsFile();
      if (file && (file.type.startsWith('image/') || IMAGE_NAME_RE.test(file.name) || file.type === '')) {
        return file;
      }
    }
  }
  return null;
}

/** Pulls a standalone pasted image's src from HTML clipboard payloads (e.g. mobile stickers/GIFs). */
export function findStandaloneHtmlImage(html: string): { src: string; alt: string } | null {
  if (!html || !html.includes('<img')) return null;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const img = doc.querySelector('img');
    const src = img?.getAttribute('src')?.trim() ?? '';
    if (!src) return null;
    if ((doc.body.textContent ?? '').trim().length > 0) return null;
    if (/^(data:image\/|blob:|https?:\/\/)/i.test(src)) {
      return { src, alt: img?.getAttribute('alt')?.trim() ?? '' };
    }
  } catch {
    return null;
  }
  return null;
}

/** Converts a data/blob/http image URL (or rendered DOM <img>) into a File for attachment. */
export async function imageSourceToFile(
  src: string,
  hintName = 'sticker',
  imgEl?: HTMLImageElement
): Promise<File | null> {
  const safeName = hintName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'sticker';

  if (src.startsWith('data:')) {
    const comma = src.indexOf(',');
    if (comma !== -1) {
      const meta = src.slice(5, comma);
      const mime = normalizeImageMime(meta.split(';')[0] || 'image/png');
      const payload = src.slice(comma + 1);
      try {
        let bytes: Uint8Array<ArrayBuffer>;
        if (meta.includes(';base64')) {
          const bin = atob(payload);
          bytes = new Uint8Array(new ArrayBuffer(bin.length));
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        } else {
          const encoded = new TextEncoder().encode(decodeURIComponent(payload));
          bytes = new Uint8Array(new ArrayBuffer(encoded.byteLength));
          bytes.set(encoded);
        }
        const ext = EXT_BY_TYPE[mime] ?? 'png';
        return new File([bytes], replaceExtension(safeName, ext, 'sticker'), { type: mime });
      } catch {
        // Fall through to fetch/canvas
      }
    }
  }

  if (src && !src.startsWith('webkit-fake-url:')) {
    try {
      const res = await fetch(src);
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0 && (!blob.type || blob.type.startsWith('image/'))) {
          const mime = normalizeImageMime(blob.type);
          const ext = EXT_BY_TYPE[mime] ?? 'png';
          const raw = new File([blob], replaceExtension(safeName, ext, 'sticker'), { type: mime });
          return await normalizeImageFile(raw);
        }
      }
    } catch {
      // Cross-origin or unsupported scheme; try canvas snapshot below if imgEl is provided
    }
  }

  if (imgEl) {
    if (!imgEl.complete) {
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        imgEl.addEventListener('load', done, { once: true });
        imgEl.addEventListener('error', done, { once: true });
        window.setTimeout(done, 2000);
      });
    }
    if (imgEl.complete && imgEl.naturalWidth > 0) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = imgEl.naturalWidth;
        canvas.height = imgEl.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(imgEl, 0, 0);
          const blob = await canvasToBlob(canvas, 'image/png');
          if (blob) {
            return new File([blob], replaceExtension(safeName, 'png', 'sticker'), { type: 'image/png' });
          }
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

/** Returns an error message if the file can't be sent, otherwise null. */
export function validateImage(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return 'Only JPEG, PNG, GIF or WebP images can be sent.';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return 'Image is too large (max 5 MB).';
  }
  return null;
}

export function validateAttachment(file: File): string | null {
  const mime = file.type.split(';')[0].trim().toLowerCase();
  if (BLOCKED_ATTACHMENT_EXT_RE.test(file.name) || BLOCKED_ATTACHMENT_MIMES.has(mime)) {
    return 'Executable or installer files cannot be sent directly.';
  }
  if (file.size > MAX_FILE_BYTES) return 'File is too large (max 25 MB).';
  return null;
}

/**
 * Picks a safe Supabase Storage Content-Type for attachments: maps code/HTML/SVG files to text/plain
 * so active markup never executes inline in Storage and works cleanly even with text-only bucket policies.
 */
export function attachmentContentType(file: File): string {
  const mime = file.type.split(';')[0].trim().toLowerCase();
  if (mime === 'text/csv' || /\.csv$/i.test(file.name)) return 'text/csv';
  if (
    TEXT_ATTACHMENT_EXT_RE.test(file.name) ||
    mime === 'text/html' ||
    mime === 'application/xhtml+xml' ||
    mime === 'image/svg+xml' ||
    mime.startsWith('text/')
  ) {
    return 'text/plain';
  }
  if (mime === 'image/gif' || mime.startsWith('video/') || ALLOWED_FILE_TYPES.includes(mime)) {
    return mime;
  }
  return mime || 'application/octet-stream';
}

/** True when a chat-files attachment should trigger download with its original filename instead of inline playback. */
export function shouldDownloadAttachment(fileType: string | null | undefined): boolean {
  const mime = (fileType ?? '').split(';')[0].trim().toLowerCase();
  return mime !== 'image/gif' && !mime.startsWith('video/');
}

