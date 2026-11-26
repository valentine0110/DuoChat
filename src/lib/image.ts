export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // must match the bucket limit in supabase/03_images.sql
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const ALLOWED_FILE_TYPES = [
  'application/pdf', 'text/plain', 'text/csv',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'video/mp4', 'video/webm', 'video/quicktime', 'image/gif'
];

const MAX_DIMENSION = 1600;
const RECOMPRESS_ABOVE_BYTES = 1024 * 1024;

const EXT_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

export const extensionFor = (mime: string) => EXT_BY_TYPE[mime] ?? 'jpg';

export const extensionForAudio = (mime: string) =>
  ({ 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' }[mime] ?? 'webm');

/**
 * Downscales big photos and re-encodes them as JPEG so they upload fast and stay under the size limit.
 * GIFs are never touched (re-encoding would drop the animation). Small images are sent as-is.
 * Falls back to the original file if anything goes wrong.
 */
export async function prepareImage(file: File): Promise<File> {
  if (file.type === 'image/gif') return file;

  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const longest = Math.max(bitmap.width, bitmap.height);
    const needsResize = longest > MAX_DIMENSION;

    if (!needsResize && file.size <= RECOMPRESS_ABOVE_BYTES) {
      bitmap.close();
      return file;
    }

    const scale = needsResize ? MAX_DIMENSION / longest : 1;
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }
    // JPEG has no transparency, so paint white behind PNG/WebP with alpha
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85)
    );
    // Keep the original if re-encoding somehow made it bigger and we didn't need to resize
    if (!blob || (!needsResize && blob.size >= file.size)) return file;

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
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
  if (!ALLOWED_FILE_TYPES.includes(file.type)) return 'Send a PDF, document, presentation, GIF, or small video.';
  if (file.size > MAX_FILE_BYTES) return 'File is too large (max 25 MB).';
  return null;
}
