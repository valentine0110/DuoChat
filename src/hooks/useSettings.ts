import { useCallback, useEffect, useState } from 'react';
import type { AccentName, Settings, ThemeMode } from '../types/chat';

const KEY = 'duochat_settings';

export const ACCENTS: { name: AccentName; label: string; swatch: string }[] = [
  { name: 'indigo', label: 'Indigo', swatch: '#4f46e5' },
  { name: 'violet', label: 'Violet', swatch: '#6d28d9' },
  { name: 'rose', label: 'Rose', swatch: '#e11d48' },
  { name: 'emerald', label: 'Emerald', swatch: '#047857' },
  { name: 'sky', label: 'Sky', swatch: '#0369a1' },
];

export const THEMES: { value: ThemeMode; label: string }[] = [
  { value: 'system', label: 'Device' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const DEFAULTS: Settings = {
  sound: true,
  notifications: false,
  accent: 'indigo',
  theme: 'system',
  showOnlineStatus: true,
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Settings>;
      const accent = ACCENTS.some((a) => a.name === parsed.accent) ? parsed.accent! : DEFAULTS.accent;
      const theme: ThemeMode =
        parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system'
          ? parsed.theme
          : DEFAULTS.theme;
      return {
        sound: typeof parsed.sound === 'boolean' ? parsed.sound : DEFAULTS.sound,
        notifications: typeof parsed.notifications === 'boolean' ? parsed.notifications : DEFAULTS.notifications,
        accent,
        theme,
        showOnlineStatus:
          typeof parsed.showOnlineStatus === 'boolean' ? parsed.showOnlineStatus : DEFAULTS.showOnlineStatus,
      };
    }
  } catch {
    /* fall through to defaults */
  }
  return DEFAULTS;
}

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyThemeToDocument(mode: ThemeMode) {
  const effective = resolveTheme(mode);
  const root = document.documentElement;
  root.classList.toggle('dark', effective === 'dark');
  root.classList.toggle('light', effective === 'light');
  root.style.colorScheme = effective;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', effective === 'dark' ? '#0f172a' : '#ffffff');
}

export function applyStoredAppearance() {
  const initial = load();
  document.documentElement.dataset.accent = initial.accent;
  applyThemeToDocument(initial.theme);
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(load);

  useEffect(() => {
    document.documentElement.dataset.accent = settings.accent;
    applyThemeToDocument(settings.theme);
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  }, [settings]);

  // Follow device light/dark mode transitions live when set to 'system'
  useEffect(() => {
    if (settings.theme !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyThemeToDocument('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [settings.theme]);

  const update = useCallback((patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })), []);
  return [settings, update] as const;
}
