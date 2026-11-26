import { useEffect } from 'react';
import { CalendarDays, Hash, MessageCircle, X } from 'lucide-react';
import Avatar from './Avatar';
import type { Profile } from '../types/chat';

interface Props {
  profile: Profile;
  online?: boolean;
  onClose: () => void;
}

export default function ProfileSheet({ profile, online, onClose }: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const joined = new Date(profile.created_at).toLocaleDateString([], { month: 'long', year: 'numeric' });
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={onClose} role="presentation">
      <section role="dialog" aria-modal="true" aria-label={`${profile.username}'s profile`} onClick={(event) => event.stopPropagation()} className="w-full sm:max-w-sm overflow-hidden rounded-t-[1.5rem] sm:rounded-[1.5rem] border border-slate-700 bg-slate-900 shadow-2xl animate-sheet">
        <div className="h-24 bg-slate-800 border-b border-slate-700/70" />
        <div className="relative px-5 pb-5">
          <div className="absolute -top-7 left-5"><Avatar name={profile.username} url={profile.avatar_url} size="lg" online={online} /></div>
          <button type="button" onClick={onClose} aria-label="Close profile" className="absolute right-3 top-3 rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100"><X className="h-4 w-4" /></button>
          <div className="pt-8">
            <h2 className="text-lg font-semibold tracking-tight">@{profile.username}</h2>
            <p className={`mt-1 text-xs font-medium ${online ? 'text-emerald-400' : 'text-slate-500'}`}>{online ? 'Online now' : 'Offline'}</p>
          </div>
          <div className="mt-5 divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/35">
            <div className="flex items-center gap-3 px-3.5 py-3 text-sm"><Hash className="h-4 w-4 text-slate-500" /><div><p className="text-[11px] text-slate-500">Friend code</p><p className="font-mono text-slate-200">{profile.friend_code}</p></div></div>
            <div className="flex items-center gap-3 px-3.5 py-3 text-sm"><CalendarDays className="h-4 w-4 text-slate-500" /><div><p className="text-[11px] text-slate-500">On DuoChat since</p><p className="text-slate-200">{joined}</p></div></div>
          </div>
          <p className="mt-4 flex items-center gap-2 text-xs leading-relaxed text-slate-500"><MessageCircle className="h-3.5 w-3.5" /> This is a private DuoChat profile.</p>
        </div>
      </section>
    </div>
  );
}
