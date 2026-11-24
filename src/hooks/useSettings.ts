import { useCallback, useEffect, useState } from 'react';
import type { AccentName, Settings } from '../types/chat';

const KEY = 'duochat_settings';

export const ACCENTS: { name: AccentName; label: string; swatch: string }[] = [
  { name: 'indigo', label: 'Indigo', swatch: '#6366f1' },
  { name: 'violet', label: 'Violet', swatch: '#8b5cf6' },
  { name: 'rose', label: 'Rose', swatch: '#f43f5e' },
  { name: 'emerald', label: 'Emerald', swatch: '#10b981' },
  { name: 'sky', label: 'Sky', swatch: '#0ea5e9' },
];

const DEFAULTS: Settings = { sound: true, notifications: false, accent: 'indigo' };

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Settings>;
      const accent = ACCENTS.some((a) => a.name === parsed.accent) ? parsed.accent! : DEFAULTS.accent;
      return {
        sound: typeof parsed.sound === 'boolean' ? parsed.sound : DEFAULTS.sound,
        notifications: typeof parsed.notifications === 'boolean' ? parsed.notifications : DEFAULTS.notifications,
        accent,
      };
    }
  } catch {
    /* fall through to defaults */
  }
  return DEFAULTS;
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(load);

  useEffect(() => {
    document.documentElement.dataset.accent = settings.accent;
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  }, [settings]);

  const update = useCallback((patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })), []);
  return [settings, update] as const;
}
