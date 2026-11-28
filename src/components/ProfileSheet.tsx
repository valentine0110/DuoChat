import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Camera,
  Check,
  Copy,
  Eraser,
  FileText,
  Hash,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  MessageCircle,
  Mic,
  Pencil,
  Search,
  ShieldBan,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import Avatar from './Avatar';
import { readFunctionError, usernameEmail } from '../lib/auth';
import { formatDuration, formatLastSeen, formatTime } from '../lib/format';
import { isValidUsername, normalizeUsernameInput, USERNAME_HELP } from '../lib/query';
import { getSignedUrl, resolveProfileAvatar } from '../lib/storage';
import { supabase } from '../lib/supabase';
import type { BannerColor, Message, Profile } from '../types/chat';

interface Props {
  profile: Profile;
  isSelf?: boolean;
  online?: boolean;
  messages?: Message[];
  onClose: () => void;
  onProfileUpdated?: (profile: Profile) => void;
  onChangePassword?: () => void;
  onMessage?: () => void;
  onSearch?: () => void;
  onClearChat?: () => void;
  onDeleteChat?: () => void;
  onBlock?: () => void;
  onOpenMedia?: (msg: Message) => void;
  onLoadMediaHistory?: (kind: 'media' | 'files') => Promise<Message[]>;
  showToast?: (message: string) => void;
}

const BANNERS: { id: BannerColor; label: string; gradient: string; swatch: string }[] = [
  { id: 'indigo', label: 'Indigo', gradient: 'from-indigo-600 via-indigo-500 to-blue-600', swatch: '#4f46e5' },
  { id: 'violet', label: 'Violet', gradient: 'from-violet-600 via-purple-500 to-fuchsia-600', swatch: '#7c3aed' },
  { id: 'rose', label: 'Rose', gradient: 'from-rose-600 via-pink-500 to-orange-500', swatch: '#e11d48' },
  { id: 'emerald', label: 'Emerald', gradient: 'from-emerald-600 via-teal-500 to-cyan-600', swatch: '#059669' },
  { id: 'sky', label: 'Sky', gradient: 'from-sky-600 via-cyan-500 to-blue-500', swatch: '#0284c7' },
  { id: 'amber', label: 'Amber', gradient: 'from-amber-500 via-orange-500 to-rose-500', swatch: '#d97706' },
  { id: 'slate', label: 'Slate', gradient: 'from-slate-700 via-slate-600 to-slate-800', swatch: '#475569' },
];

const STATUS_PRESETS = ['Available', 'Busy', 'At work', 'In a meeting', 'Out and about'];

export default function ProfileSheet({
  profile,
  isSelf = false,
  online,
  messages = [],
  onClose,
  onProfileUpdated,
  onChangePassword,
  onMessage,
  onSearch,
  onClearChat,
  onDeleteChat,
  onBlock,
  onOpenMedia,
  onLoadMediaHistory,
  showToast,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<'about' | 'media' | 'files'>('about');
  const [copiedCode, setCopiedCode] = useState(false);

  const [displayName, setDisplayName] = useState(profile.display_name ?? '');
  const [statusText, setStatusText] = useState(profile.status_text ?? '');
  const [bio, setBio] = useState(profile.bio ?? '');
  const [bannerColor, setBannerColor] = useState<string>(profile.banner_color || 'indigo');
  const [newUsername, setNewUsername] = useState(profile.username);
  const [saving, setSaving] = useState(false);
  const [resolvedAvatar, setResolvedAvatar] = useState<string | null>(profile.avatar_url ?? null);
  const [remoteMedia, setRemoteMedia] = useState<Message[] | null>(null);
  const [remoteFiles, setRemoteFiles] = useState<Message[] | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDisplayName(profile.display_name ?? '');
    setStatusText(profile.status_text ?? '');
    setBio(profile.bio ?? '');
    setBannerColor(profile.banner_color || 'indigo');
    setNewUsername(profile.username);
    setResolvedAvatar(profile.avatar_url ?? null);
    setRemoteMedia(null);
    setRemoteFiles(null);
    let alive = true;
    if (profile.avatar_path) {
      void resolveProfileAvatar(profile).then((hydrated) => {
        if (alive && hydrated?.avatar_url) setResolvedAvatar(hydrated.avatar_url);
      });
    }
    return () => {
      alive = false;
    };
  }, [profile]);

  useEffect(() => {
    if (!onLoadMediaHistory || (tab !== 'media' && tab !== 'files')) return;
    if (tab === 'media' && remoteMedia !== null) return;
    if (tab === 'files' && remoteFiles !== null) return;
    let alive = true;
    setLoadingRemote(true);
    void onLoadMediaHistory(tab)
      .then((rows) => {
        if (!alive) return;
        if (tab === 'media') setRemoteMedia(rows);
        else setRemoteFiles(rows);
      })
      .finally(() => {
        if (alive) setLoadingRemote(false);
      });
    return () => {
      alive = false;
    };
  }, [tab, onLoadMediaHistory, remoteMedia, remoteFiles]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const activeBanner =
    BANNERS.find((b) => b.id === (editing ? bannerColor : profile.banner_color || 'indigo')) ?? BANNERS[0];

  const sharedMedia = useMemo(() => {
    const local = messages
      .filter((m) => !m.is_view_once && (Boolean(m.image_url) || (Boolean(m.file_url) && m.file_type === 'image/gif')))
      .slice()
      .reverse();
    if (!remoteMedia || remoteMedia.length === 0) return local;
    const seen = new Set(local.map((m) => m.id));
    return [...local, ...remoteMedia.filter((m) => !seen.has(m.id))].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [messages, remoteMedia]);

  const sharedFiles = useMemo(() => {
    const local = messages
      .filter((m) => (Boolean(m.file_url) && m.file_type !== 'image/gif') || Boolean(m.audio_url))
      .slice()
      .reverse();
    if (!remoteFiles || remoteFiles.length === 0) return local;
    const seen = new Set(local.map((m) => m.id));
    return [...local, ...remoteFiles.filter((m) => !seen.has(m.id))].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [messages, remoteFiles]);

  const copyFriendCode = () => {
    if (!navigator.clipboard) return showToast?.('Copy is not available in this browser');
    navigator.clipboard.writeText(profile.friend_code).then(
      () => {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 1600);
      },
      () => showToast?.('Could not copy friend code')
    );
  };

  const uploadAvatar = async (file: File) => {
    if (!supabase) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      showToast?.('Choose a JPG, PNG, or WebP under 5 MB');
      return;
    }
    setSaving(true);
    const path = `${profile.id}/${crypto.randomUUID()}.${file.type.split('/')[1]}`;
    const { error } = await supabase.storage.from('profile-avatars').upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (error) {
      setSaving(false);
      showToast?.(error.message);
      return;
    }
    const freshUrl = await getSignedUrl('profile-avatars', path);
    const { error: profileErr } = await supabase.rpc('set_my_avatar', {
      new_path: path,
      new_url: freshUrl,
    });
    setSaving(false);
    if (profileErr) {
      showToast?.(profileErr.message);
      return;
    }
    setResolvedAvatar(freshUrl);
    onProfileUpdated?.({ ...profile, avatar_path: path, avatar_url: freshUrl });
    showToast?.('Profile photo updated');
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    const cleanUser = normalizeUsernameInput(newUsername);
    const usernameChanged = cleanUser !== profile.username;
    if (usernameChanged && !isValidUsername(cleanUser)) {
      showToast?.(USERNAME_HELP);
      return;
    }

    setSaving(true);
    let updatedProfile: Profile = { ...profile };

    if (usernameChanged) {
      const { data: renamedRow, error: rpcErr } = await supabase.rpc('change_my_username', {
        new_username: cleanUser,
      });
      if (!rpcErr && renamedRow) {
        updatedProfile = { ...updatedProfile, username: (renamedRow as Profile).username };
        void supabase.auth.refreshSession().catch(() => {});
      } else if (rpcErr && !/change_my_username|PGRST202/i.test(rpcErr.message)) {
        setSaving(false);
        showToast?.(rpcErr.message || 'Could not update username');
        return;
      } else {
        const { data, error } = await supabase.functions.invoke('update-username', {
          body: { username: cleanUser, email: usernameEmail(cleanUser) },
        });
        if (error) {
          setSaving(false);
          const msg = await readFunctionError(error);
          const detail = /FunctionsFetchError|Failed to fetch|not found/i.test(msg)
            ? 'Run supabase/01_setup.sql in Supabase (or deploy update-username) to change usernames.'
            : msg || 'Could not update username';
          showToast?.(detail);
          return;
        }
        updatedProfile = { ...updatedProfile, username: data.username };
      }
    }

    const { data: savedRow, error: saveErr } = await supabase.rpc('update_my_profile', {
      new_display_name: displayName.trim(),
      new_bio: bio.trim(),
      new_status: statusText.trim(),
      new_banner: bannerColor,
    });

    setSaving(false);
    if (saveErr) {
      if (/update_my_profile|PGRST202/i.test(saveErr.message)) {
        showToast?.('Run supabase/01_setup.sql to save display name, bio, and banner.');
        if (usernameChanged) onProfileUpdated?.(updatedProfile);
        return;
      }
      showToast?.(saveErr.message);
      return;
    }

    if (savedRow) {
      updatedProfile = { ...(savedRow as Profile), username: updatedProfile.username };
    } else {
      updatedProfile = {
        ...updatedProfile,
        display_name: displayName.trim() || null,
        bio: bio.trim(),
        status_text: statusText.trim(),
        banner_color: bannerColor,
      };
    }

    onProfileUpdated?.(updatedProfile);
    setEditing(false);
    showToast?.('Profile updated');
  };

  const joined = new Date(profile.created_at).toLocaleDateString([], { month: 'long', year: 'numeric' });
  const heading = profile.display_name?.trim() || `@${profile.username}`;
  const effectiveOnline = online !== undefined ? online && profile.show_online_status !== false : undefined;
  const statusLabel = effectiveOnline
    ? 'Online'
    : profile.show_online_status === false
    ? 'Offline'
    : formatLastSeen(profile.last_seen_at) || 'Offline';
  const showMediaTabs =
    !isSelf && (sharedMedia.length > 0 || sharedFiles.length > 0 || Boolean(onSearch) || Boolean(onLoadMediaHistory));

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
      role="presentation"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`${profile.username}'s profile`}
        onClick={(event) => event.stopPropagation()}
        className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-[1.75rem] sm:rounded-[1.75rem] border border-line-strong bg-surface text-ink shadow-2xl animate-sheet"
      >
        <div className={`relative h-28 bg-gradient-to-br ${activeBanner.gradient}`}>
          <div className="absolute top-3 right-3 flex items-center gap-1.5">
            {isSelf && !editing && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-black/35 hover:bg-black/50 backdrop-blur px-3 py-1.5 text-xs font-semibold text-white transition"
              >
                <Pencil className="w-3.5 h-3.5" /> Edit
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close profile"
              className="rounded-full bg-black/35 hover:bg-black/50 backdrop-blur p-2 text-white transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="relative px-5 pb-6">
          <div className="-mt-11 flex items-end justify-between gap-3">
            <div className="relative">
              <Avatar name={profile.username} url={resolvedAvatar} size="xl" online={effectiveOnline} />
              {isSelf && (
                <>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadAvatar(f);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => avatarInputRef.current?.click()}
                    aria-label="Change profile photo"
                    title="Change photo"
                    className="absolute bottom-0 right-0 grid h-7 w-7 place-items-center rounded-full bg-accent-600 hover:bg-accent-700 text-white ring-2 ring-surface shadow transition"
                  >
                    <Camera className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>

            {!isSelf && (onMessage || onSearch || onClearChat || onDeleteChat || onBlock) && (
              <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2">
                {onMessage && (
                  <button
                    type="button"
                    onClick={onMessage}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent-600 hover:bg-accent-700 text-white text-xs font-semibold shadow-sm transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> Message
                  </button>
                )}
                {onSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onSearch();
                    }}
                    aria-label="Search messages"
                    title="Search chat"
                    className="p-2 rounded-xl bg-elevated hover:bg-elevated-hover border border-line text-secondary transition"
                  >
                    <Search className="w-4 h-4" />
                  </button>
                )}
                {onClearChat && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onClearChat();
                    }}
                    aria-label="Clear chat"
                    title="Clear chat"
                    className="p-2 rounded-xl bg-elevated hover:bg-elevated-hover border border-line text-secondary transition"
                  >
                    <Eraser className="w-4 h-4" />
                  </button>
                )}
                {onDeleteChat && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onDeleteChat();
                    }}
                    aria-label="Remove chat"
                    title="Remove chat"
                    className="p-2 rounded-xl bg-elevated hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-line text-rose-600 dark:text-rose-300 transition"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                {onBlock && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onBlock();
                    }}
                    aria-label={`Block @${profile.username}`}
                    title={`Block @${profile.username}`}
                    className="p-2 rounded-xl bg-elevated hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-line text-rose-600 dark:text-rose-300 transition"
                  >
                    <ShieldBan className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>

          {editing ? (
            <form onSubmit={(e) => void saveProfile(e)} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-secondary mb-1">Display name</label>
                <input
                  value={displayName}
                  maxLength={40}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="How friends see your name"
                  className="w-full px-3 py-2 rounded-xl bg-input text-ink border border-line-strong text-sm placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-secondary mb-1">Username</label>
                <input
                  value={newUsername}
                  maxLength={24}
                  onChange={(e) => setNewUsername(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-input text-ink border border-line-strong text-sm focus:outline-none focus:ring-2 focus:ring-accent-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-secondary mb-1">Status</label>
                <input
                  value={statusText}
                  maxLength={60}
                  onChange={(e) => setStatusText(e.target.value)}
                  placeholder="e.g. Available"
                  className="w-full px-3 py-2 rounded-xl bg-input text-ink border border-line-strong text-sm placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
                />
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {STATUS_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setStatusText(preset)}
                      className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-elevated hover:bg-elevated-hover text-secondary border border-line transition"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-secondary mb-1">About / Bio</label>
                <textarea
                  rows={3}
                  maxLength={240}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Write a short bio…"
                  className="w-full resize-none px-3 py-2 rounded-xl bg-input text-ink border border-line-strong text-sm placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-secondary mb-1.5">Banner style</label>
                <div className="flex flex-wrap gap-2.5">
                  {BANNERS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBannerColor(b.id)}
                      aria-label={b.label}
                      style={{ backgroundColor: b.swatch }}
                      className={`w-7 h-7 rounded-full transition-transform ${
                        bannerColor === b.id ? 'ring-2 ring-offset-2 ring-offset-surface ring-ink scale-110' : ''
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="flex-1 py-2.5 rounded-xl bg-elevated hover:bg-elevated-hover text-secondary border border-line text-sm font-semibold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-accent-600 hover:bg-accent-700 disabled:opacity-50 text-white text-sm font-semibold transition"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  Save profile
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="pt-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl font-bold tracking-tight text-ink">{heading}</h2>
                  {effectiveOnline !== undefined && (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        effectiveOnline
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-elevated text-muted'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${effectiveOnline ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                      {statusLabel}
                    </span>
                  )}
                </div>
                <p className="text-sm text-muted font-medium">@{profile.username}</p>
                {profile.status_text && (
                  <p className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-accent-soft text-accent-fg text-xs font-medium">
                    <Sparkles className="w-3.5 h-3.5" />
                    {profile.status_text}
                  </p>
                )}
              </div>

              {showMediaTabs && (
                <div className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-elevated p-1 border border-line">
                  <button
                    type="button"
                    onClick={() => setTab('about')}
                    className={`py-1.5 rounded-lg text-xs font-semibold transition ${
                      tab === 'about' ? 'bg-surface text-ink shadow-sm border border-line' : 'text-muted hover:text-ink'
                    }`}
                  >
                    About
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('media')}
                    className={`py-1.5 rounded-lg text-xs font-semibold transition ${
                      tab === 'media' ? 'bg-surface text-ink shadow-sm border border-line' : 'text-muted hover:text-ink'
                    }`}
                  >
                    Media ({sharedMedia.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('files')}
                    className={`py-1.5 rounded-lg text-xs font-semibold transition ${
                      tab === 'files' ? 'bg-surface text-ink shadow-sm border border-line' : 'text-muted hover:text-ink'
                    }`}
                  >
                    Files ({sharedFiles.length})
                  </button>
                </div>
              )}

              {tab === 'about' && (
                <div className="mt-4 space-y-3">
                  {(profile.bio || isSelf) && (
                    <div className="rounded-2xl border border-line bg-elevated/60 p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-1">About</p>
                      <p className="text-sm text-secondary whitespace-pre-wrap leading-relaxed">
                        {profile.bio || 'No bio yet — tap Edit to add one.'}
                      </p>
                    </div>
                  )}

                  <div className="divide-y divide-line rounded-2xl border border-line bg-elevated/60">
                    <div className="flex items-center justify-between gap-3 px-3.5 py-3 text-sm">
                      <div className="flex items-center gap-3 min-w-0">
                        <Hash className="h-4 w-4 text-muted shrink-0" />
                        <div>
                          <p className="text-[11px] font-medium text-muted">Friend code</p>
                          <p className="font-mono font-semibold text-ink">{profile.friend_code}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={copyFriendCode}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface hover:bg-elevated-hover border border-line text-xs font-semibold text-secondary transition"
                      >
                        {copiedCode ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" /> Copy
                          </>
                        )}
                      </button>
                    </div>
                    <div className="flex items-center gap-3 px-3.5 py-3 text-sm">
                      <CalendarDays className="h-4 w-4 text-muted shrink-0" />
                      <div>
                        <p className="text-[11px] font-medium text-muted">Member since</p>
                        <p className="font-medium text-ink">{joined}</p>
                      </div>
                    </div>
                  </div>

                  {isSelf && onChangePassword && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onChangePassword();
                      }}
                      className="w-full flex items-center justify-between gap-3 rounded-2xl border border-line bg-elevated/60 hover:bg-elevated px-3.5 py-3 text-left transition"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <KeyRound className="h-4 w-4 text-accent-fg shrink-0" />
                        <span className="text-sm font-semibold text-ink">Change password</span>
                      </span>
                      <span className="text-xs font-semibold text-accent-fg">Security →</span>
                    </button>
                  )}
                </div>
              )}

              {tab === 'media' && (
                <div className="mt-4">
                  {sharedMedia.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-line-strong p-6 text-center text-xs text-muted">
                      {loadingRemote ? (
                        <Loader2 className="w-5 h-5 mx-auto mb-2 animate-spin opacity-70" />
                      ) : (
                        <ImageIcon className="w-6 h-6 mx-auto mb-2 opacity-60" />
                      )}
                      {loadingRemote ? 'Loading shared media…' : 'No shared photos or GIFs yet.'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-1.5">
                      {sharedMedia.map((m) => {
                        const url = m.image_url || m.file_url;
                        if (!url) return null;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenMedia?.(m);
                            }}
                            className="aspect-square overflow-hidden rounded-xl border border-line bg-elevated hover:opacity-90 transition"
                          >
                            <img src={url} alt={m.text || 'Shared media'} className="h-full w-full object-cover" />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {tab === 'files' && (
                <div className="mt-4 space-y-2">
                  {sharedFiles.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-line-strong p-6 text-center text-xs text-muted">
                      {loadingRemote ? (
                        <Loader2 className="w-5 h-5 mx-auto mb-2 animate-spin opacity-70" />
                      ) : (
                        <FileText className="w-6 h-6 mx-auto mb-2 opacity-60" />
                      )}
                      {loadingRemote ? 'Loading shared files…' : 'No shared files or voice notes yet.'}
                    </div>
                  ) : (
                    sharedFiles.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center gap-3 rounded-xl border border-line bg-elevated/70 p-3"
                      >
                        {m.audio_url ? (
                          <>
                            <Mic className="w-4 h-4 text-accent-fg shrink-0" />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-ink">
                                Voice message {m.audio_duration_ms ? `· ${formatDuration(m.audio_duration_ms)}` : ''}
                              </p>
                              <p className="text-[11px] text-muted">
                                @{m.sender_name} · {formatTime(m.created_at)}
                              </p>
                            </div>
                            <a
                              href={m.audio_url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs font-semibold text-accent-fg hover:underline shrink-0"
                            >
                              Open
                            </a>
                          </>
                        ) : (
                          <>
                            <FileText className="w-4 h-4 text-accent-fg shrink-0" />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-ink truncate">{m.file_name || 'Attachment'}</p>
                              <p className="text-[11px] text-muted">
                                @{m.sender_name} · {formatTime(m.created_at)}
                              </p>
                            </div>
                            <a
                              href={m.file_url!}
                              download={m.file_name || true}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs font-semibold text-accent-fg hover:underline shrink-0"
                            >
                              Save
                            </a>
                          </>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
