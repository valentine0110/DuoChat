import { useEffect, useRef, useState } from 'react';
import { Bell, BellOff, Camera, Loader2, LogOut, ShieldOff, Volume2, VolumeX, X } from 'lucide-react';
import { usernameEmail } from '../lib/auth';
import { ACCENTS } from '../hooks/useSettings';
import { askNotificationPermission, notificationsSupported, playPing } from '../lib/notify';
import { supabase } from '../lib/supabase';
import type { Profile, Settings } from '../types/chat';

interface Props {
  me: Profile;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onProfileUpdated: (profile: Profile) => void;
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
      className="w-full flex items-center gap-3 p-3 rounded-xl bg-slate-800/60 hover:bg-slate-800 border border-slate-700/70 text-left"
    >
      <span className={on ? 'text-accent-400' : 'text-slate-500'}>{on ? iconOn : iconOff}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-slate-400">{hint}</span>
      </span>
      <span
        className={`relative w-10 h-6 rounded-full transition-colors ${on ? 'bg-accent-600' : 'bg-slate-600'}`}
        aria-hidden="true"
      >
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
            on ? 'translate-x-4' : ''
          }`}
        />
      </span>
    </button>
  );
}

export default function SettingsSheet({ me, settings, onChange, onProfileUpdated, onSignOut, onClose, showToast }: Props) {
  const [resetUsername, setResetUsername] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetting, setResetting] = useState(false);
  const [newUsername, setNewUsername] = useState(me.username);
  const [updatingProfile, setUpdatingProfile] = useState(false);
  const [blocked, setBlocked] = useState<Profile[]>([]);
  const [loadingBlocked, setLoadingBlocked] = useState(true);
  const avatarRef = useRef<HTMLInputElement | null>(null);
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
    const { error } = await supabase.functions.invoke('admin-reset-password', { body: { username: resetUsername.trim(), password: resetPassword } });
    setResetting(false);
    if (error) showToast(error.message || 'Could not reset password');
    else { setResetUsername(''); setResetPassword(''); showToast('Password reset'); }
  };

  const updateUsername = async () => {
    if (!supabase || !newUsername.trim() || newUsername.trim() === me.username) return;
    setUpdatingProfile(true);
    const { data, error } = await supabase.functions.invoke('update-username', { body: { username: newUsername.trim(), email: usernameEmail(newUsername) } });
    setUpdatingProfile(false);
    if (error) {
      const detail = /FunctionsFetchError|Failed to fetch|not found/i.test(error.message)
        ? 'Username service is not deployed yet. Ask the site admin to deploy update-username.'
        : error.message || 'Could not update username';
      return showToast(detail);
    }
    onProfileUpdated({ ...me, username: data.username });
    showToast('Username updated');
  };

  const unblock = async (profile: Profile) => {
    if (!supabase) return;
    const { error } = await supabase.rpc('unblock_user', { target: profile.id });
    if (error) showToast(error.message);
    else { setBlocked((items) => items.filter((item) => item.id !== profile.id)); showToast(`Unblocked @${profile.username}`); }
  };

  const uploadAvatar = async (file: File) => {
    if (!supabase || !['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) return showToast('Choose a JPG, PNG, or WebP under 5 MB');
    setUpdatingProfile(true);
    const path = `${me.id}/${crypto.randomUUID()}.${file.type.split('/')[1]}`;
    const { error } = await supabase.storage.from('profile-avatars').upload(path, file, { contentType: file.type, upsert: false });
    if (error) { setUpdatingProfile(false); return showToast(error.message); }
    const { data } = await supabase.storage.from('profile-avatars').createSignedUrl(path, 60 * 60 * 24 * 30);
    const { error: profileErr } = await supabase.rpc('set_my_avatar', { new_path: path, new_url: data?.signedUrl ?? null });
    setUpdatingProfile(false);
    if (profileErr) return showToast(profileErr.message);
    onProfileUpdated({ ...me, avatar_path: path, avatar_url: data?.signedUrl ?? null });
    showToast('Profile photo updated');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm bg-slate-900 border border-slate-700/80 rounded-t-[1.75rem] sm:rounded-[1.75rem] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-5 shadow-2xl animate-sheet"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Settings</h2>
            <p className="text-xs text-slate-400">Signed in as @{me.username}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 rounded-lg hover:bg-slate-800 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <section className="space-y-2">
          <p className="text-xs font-medium text-slate-400 uppercase tracking-wider">Profile</p>
          <div className="flex gap-2"><input value={newUsername} maxLength={24} onChange={(e) => setNewUsername(e.target.value)} className="min-w-0 flex-1 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm" /><button type="button" disabled={updatingProfile || newUsername.trim() === me.username} onClick={() => void updateUsername()} className="px-3 rounded-lg bg-accent-600 disabled:opacity-40 text-xs font-medium">Save</button></div>
          <input ref={avatarRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file=e.target.files?.[0]; if(file) void uploadAvatar(file); e.target.value=''; }} className="hidden" />
          <button type="button" disabled={updatingProfile} onClick={() => avatarRef.current?.click()} className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm"><Camera className="w-4 h-4" /> Change profile photo</button>
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between"><p className="text-xs font-medium text-slate-400 uppercase tracking-wider">Blocked contacts</p>{loadingBlocked && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500" />}</div>
          {blocked.length === 0 && !loadingBlocked ? <p className="rounded-xl bg-slate-800/50 border border-slate-700/70 px-3 py-2.5 text-xs text-slate-500">No blocked contacts.</p> : (
            <div className="space-y-1.5">{blocked.map((profile) => <div key={profile.id} className="flex items-center gap-2 rounded-xl bg-slate-800/60 border border-slate-700/70 p-2.5"><span className="min-w-0 flex-1 text-sm font-medium truncate">@{profile.username}</span><button type="button" onClick={() => void unblock(profile)} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold bg-slate-700 hover:bg-slate-600 text-slate-100"><ShieldOff className="w-3.5 h-3.5" /> Unblock</button></div>)}</div>
          )}
        </section>

        <div>
          <p className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-2">Accent colour</p>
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
                    ? 'ring-2 ring-offset-2 ring-offset-slate-900 ring-white scale-110'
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

        <p className="text-xs text-slate-500 leading-relaxed">
          Tip: choose “Install app” or “Add to Home Screen” in your browser menu to use DuoChat like a normal app.
          Notifications only arrive while the app is open or running in the background.
        </p>

        {me.is_admin && (
          <section className="space-y-2 rounded-xl border border-amber-800/60 bg-amber-950/20 p-3">
            <div>
              <h3 className="text-sm font-medium text-amber-100">Admin password reset</h3>
              <p className="text-xs text-amber-200/70">Set a new password for any DuoChat username.</p>
            </div>
            <input value={resetUsername} onChange={(e) => setResetUsername(e.target.value)} placeholder="Username" className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm focus:outline-none focus:ring-1 focus:ring-accent-400" />
            <input value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} type="password" minLength={6} placeholder="New password (6+ characters)" className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm focus:outline-none focus:ring-1 focus:ring-accent-400" />
            <button type="button" disabled={resetting || !resetUsername.trim() || resetPassword.length < 6} onClick={() => void performReset()} className="w-full py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-sm font-medium text-white">{resetting ? 'Resetting…' : 'Reset password'}</button>
          </section>
        )}

        <button
          type="button"
          onClick={onSignOut}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-slate-800 hover:bg-rose-950/70 border border-slate-700 text-sm text-slate-200"
        >
          <LogOut className="w-4 h-4" />
          Switch account
        </button>
      </div>
    </div>
  );
}
