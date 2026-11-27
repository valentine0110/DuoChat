import { useEffect, useState } from 'react';
import { Bell, BellOff, Loader2, LogOut, Monitor, Moon, ShieldOff, Sun, User, Volume2, VolumeX, X } from 'lucide-react';
import { ACCENTS, THEMES } from '../hooks/useSettings';
import { readFunctionError } from '../lib/auth';
import { askNotificationPermission, notificationsSupported, playPing } from '../lib/notify';
import { supabase } from '../lib/supabase';
import type { Profile, Settings, ThemeMode } from '../types/chat';

interface Props {
  me: Profile;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onOpenMyProfile: () => void;
  onSignOut: () => void;
  onClose: () => void;
  showToast: (message: string) => void;
}

function Row({
  title,
  hint,
  on,
  onToggle,
  iconOn,
  iconOff,
}: {
  title: string;
  hint: string;
  on: boolean;
  onToggle: () => void;
  iconOn: React.ReactNode;
  iconOff: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      role="switch"
      aria-checked={on}
      className="w-full flex items-center gap-3 p-3 rounded-xl bg-elevated hover:bg-elevated-hover border border-line text-left transition"
    >
      <span className={on ? 'text-accent-fg' : 'text-muted'}>{on ? iconOn : iconOff}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
      <span
        className={`relative w-10 h-6 rounded-full transition-colors ${on ? 'bg-accent-600' : 'bg-line-strong'}`}
        aria-hidden="true"
      >
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
            on ? 'translate-x-4' : ''
          }`}
        />
      </span>
    </button>
  );
}

const THEME_ICONS: Record<ThemeMode, React.ReactNode> = {
  system: <Monitor className="w-3.5 h-3.5" />,
  light: <Sun className="w-3.5 h-3.5" />,
  dark: <Moon className="w-3.5 h-3.5" />,
};

export default function SettingsSheet({
  me,
  settings,
  onChange,
  onOpenMyProfile,
  onSignOut,
  onClose,
  showToast,
}: Props) {
  const [resetUsername, setResetUsername] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetting, setResetting] = useState(false);
  const [blocked, setBlocked] = useState<Profile[]>([]);
  const [loadingBlocked, setLoadingBlocked] = useState(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc('my_blocked_profiles').then(({ data, error }) => {
      if (!error) setBlocked((data ?? []) as Profile[]);
      setLoadingBlocked(false);
    });
  }, []);

  const toggleNotifications = async () => {
    if (settings.notifications) {
      onChange({ notifications: false });
      return;
    }
    const result = await askNotificationPermission();
    if (result === 'granted') {
      onChange({ notifications: true });
      showToast('Notifications on');
    } else if (result === 'unsupported') {
      showToast('This browser does not support notifications');
    } else {
      showToast('Notifications are blocked in your browser settings');
    }
  };

  const performReset = async () => {
    if (!supabase || !resetUsername.trim() || resetPassword.length < 6) return;
    setResetting(true);
    const { error } = await supabase.functions.invoke('admin-reset-password', {
      body: { username: resetUsername.trim(), password: resetPassword },
    });
    setResetting(false);
    if (error) {
      const msg = await readFunctionError(error);
      showToast(msg || 'Could not reset password');
    } else {
      setResetUsername('');
      setResetPassword('');
      showToast('Password reset');
    }
  };

  const unblock = async (profile: Profile) => {
    if (!supabase) return;
    const { error } = await supabase.rpc('unblock_user', { target: profile.id });
    if (error) showToast(error.message);
    else {
      setBlocked((items) => items.filter((item) => item.id !== profile.id));
      showToast(`Unblocked @${profile.username}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-surface text-ink border border-line-strong rounded-t-[1.75rem] sm:rounded-[1.75rem] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-5 shadow-2xl animate-sheet"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-ink">Settings</h2>
            <p className="text-xs text-muted">Signed in as @{me.username}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 rounded-xl bg-elevated hover:bg-elevated-hover text-secondary border border-line transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenMyProfile();
          }}
          className="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl bg-elevated hover:bg-elevated-hover border border-line text-left transition"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent-600 text-white shrink-0">
              <User className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink truncate">
                {me.display_name || `@${me.username}`}
              </span>
              <span className="block text-xs text-muted">Edit name, photo, status, bio & banner</span>
            </span>
          </span>
          <span className="text-xs font-semibold text-accent-fg shrink-0">Edit profile →</span>
        </button>

        <div>
          <p className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">Appearance</p>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-elevated p-1 border border-line" role="radiogroup" aria-label="Theme">
            {THEMES.map((t) => {
              const active = settings.theme === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onChange({ theme: t.value })}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition ${
                    active
                      ? 'bg-surface text-ink shadow-sm border border-line'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {THEME_ICONS[t.value]}
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">Accent colour</p>
          <div className="flex gap-3">
            {ACCENTS.map((a) => (
              <button
                key={a.name}
                type="button"
                onClick={() => onChange({ accent: a.name })}
                aria-label={a.label}
                aria-pressed={settings.accent === a.name}
                style={{ backgroundColor: a.swatch }}
                className={`w-9 h-9 rounded-full transition-transform ${
                  settings.accent === a.name
                    ? 'ring-2 ring-offset-2 ring-offset-surface ring-ink scale-110'
                    : 'hover:scale-105'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <Row
            title="Message sound"
            hint="A soft ping for new messages"
            on={settings.sound}
            onToggle={() => {
              if (!settings.sound) playPing();
              onChange({ sound: !settings.sound });
            }}
            iconOn={<Volume2 className="w-5 h-5" />}
            iconOff={<VolumeX className="w-5 h-5" />}
          />
          {notificationsSupported() && (
            <Row
              title="Notifications"
              hint="When DuoChat is in the background"
              on={settings.notifications}
              onToggle={() => void toggleNotifications()}
              iconOn={<Bell className="w-5 h-5" />}
              iconOff={<BellOff className="w-5 h-5" />}
            />
          )}
        </div>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-muted uppercase tracking-wider">Blocked contacts</p>
            {loadingBlocked && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted" />}
          </div>
          {blocked.length === 0 && !loadingBlocked ? (
            <p className="rounded-xl bg-elevated border border-line px-3 py-2.5 text-xs text-muted">
              No blocked contacts.
            </p>
          ) : (
            <div className="space-y-1.5">
              {blocked.map((profile) => (
                <div
                  key={profile.id}
                  className="flex items-center gap-2 rounded-xl bg-elevated border border-line p-2.5"
                >
                  <span className="min-w-0 flex-1 text-sm font-medium text-ink truncate">@{profile.username}</span>
                  <button
                    type="button"
                    onClick={() => void unblock(profile)}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold bg-surface hover:bg-elevated-hover text-ink border border-line-strong"
                  >
                    <ShieldOff className="w-3.5 h-3.5" /> Unblock
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <p className="text-xs text-muted leading-relaxed">
          Tip: choose “Install app” or “Add to Home Screen” in your browser menu to use DuoChat like a normal app.
        </p>

        {me.is_admin && (
          <section className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5">
            <div>
              <h3 className="text-sm font-semibold text-ink">Admin password reset</h3>
              <p className="text-xs text-muted">Set a new password for any DuoChat username.</p>
            </div>
            <input
              value={resetUsername}
              onChange={(e) => setResetUsername(e.target.value)}
              placeholder="Username"
              className="w-full px-3 py-2 rounded-lg bg-input text-ink border border-line-strong text-sm placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
            <input
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              type="password"
              minLength={6}
              placeholder="New password (6+ characters)"
              className="w-full px-3 py-2 rounded-lg bg-input text-ink border border-line-strong text-sm placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
            <button
              type="button"
              disabled={resetting || !resetUsername.trim() || resetPassword.length < 6}
              onClick={() => void performReset()}
              className="w-full py-2 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-sm font-semibold text-white transition"
            >
              {resetting ? 'Resetting…' : 'Reset password'}
            </button>
          </section>
        )}

        <button
          type="button"
          onClick={onSignOut}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-elevated hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-line-strong text-sm font-semibold text-ink hover:text-rose-700 dark:hover:text-rose-200 transition"
        >
          <LogOut className="w-4 h-4" />
          Switch account
        </button>
      </div>
    </div>
  );
}
