import { supabase } from './supabase';
import type { Profile } from '../types/chat';

interface CachedUrl {
  url: string;
  expiresAt: number;
}

const CACHE = new Map<string, CachedUrl>();
const IN_FLIGHT = new Map<string, Promise<string | null>>();

const SAFETY_WINDOW_MS = 120_000;

export function clearSignedUrlCache() {
  CACHE.clear();
}

export function invalidateSignedUrl(bucket: string, path: string | null | undefined) {
  if (!path) return;
  CACHE.delete(`${bucket}:${path}`);
}

/** Returns a cached Supabase Storage signed URL, refreshing automatically near expiry. */
export async function getSignedUrl(
  bucket: string,
  path: string | null | undefined,
  ttlSeconds = 3600,
  download?: string | boolean
): Promise<string | null> {
  if (!supabase || !path) return null;
  const key = `${bucket}:${path}:${download ? 'dl' : 'view'}`;
  const hit = CACHE.get(key);
  if (hit && hit.expiresAt - Date.now() > SAFETY_WINDOW_MS) {
    return hit.url;
  }
  const existing = IN_FLIGHT.get(key);
  if (existing) return existing;

  const task = supabase.storage
    .from(bucket)
    .createSignedUrl(path, ttlSeconds, download ? { download } : undefined)
    .then(({ data, error }) => {
      IN_FLIGHT.delete(key);
      if (error || !data?.signedUrl) return null;
      CACHE.set(key, {
        url: data.signedUrl,
        expiresAt: Date.now() + ttlSeconds * 1000,
      });
      return data.signedUrl;
    })
    .catch(() => {
      IN_FLIGHT.delete(key);
      return null;
    });

  IN_FLIGHT.set(key, task);
  return task;
}

/** Dynamically signs a profile's avatar_path so cached 30-day URLs never rot. */
export async function resolveProfileAvatar<T extends Pick<Profile, 'avatar_path' | 'avatar_url'>>(
  profile: T | null | undefined
): Promise<T | null | undefined> {
  if (!profile || !profile.avatar_path) return profile;
  const fresh = await getSignedUrl('profile-avatars', profile.avatar_path, 3600 * 12);
  return fresh ? { ...profile, avatar_url: fresh } : profile;
}
