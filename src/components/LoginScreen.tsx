import { useState } from 'react';
import { AlertCircle, Loader2, MessageSquare } from 'lucide-react';

interface Props {
  loading: boolean;
  error: string | null;
  onSubmit: (username: string) => void;
}

export default function LoginScreen({ loading, error, onSubmit }: Props) {
  const [name, setName] = useState('');

  return (
    <div className="min-h-[100dvh] bg-slate-950 text-slate-100 flex items-center justify-center p-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && !loading) onSubmit(name.trim());
        }}
        className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5"
      >
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-accent-600 flex items-center justify-center">
            <MessageSquare className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-semibold">DuoChat</h1>
            <p className="text-xs text-slate-400">Pick a username to start. New names are created automatically.</p>
          </div>
        </div>

        {error && (
          <div role="alert" className="flex gap-2 p-2.5 rounded-lg bg-rose-950/70 border border-rose-800 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label htmlFor="username" className="block text-xs font-medium text-slate-300 mb-1.5">
            Username
          </label>
          <input
            id="username"
            type="text"
            required
            autoFocus
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={24}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. alex"
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-accent-500"
          />
        </div>

        <button
          type="submit"
          disabled={loading || !name.trim()}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-accent-600 hover:bg-accent-500 disabled:opacity-50 text-white text-sm font-medium transition-colors"
        >
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          {loading ? 'Connecting…' : 'Continue'}
        </button>
      </form>
    </div>
  );
}
