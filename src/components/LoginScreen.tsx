import { useState } from 'react';
import { AlertCircle, Eye, EyeOff, Loader2, MessageSquare } from 'lucide-react';

interface Props {
  loading: boolean;
  error: string | null;
  onSubmit: (username: string, password: string, create: boolean) => void;
}

export default function LoginScreen({ loading, error, onSubmit }: Props) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [create, setCreate] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="min-h-[100dvh] text-slate-100 flex items-center justify-center p-4 sm:p-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && password && !loading) onSubmit(name.trim(), password, create);
        }}
        className="w-full max-w-md bg-slate-900/90 backdrop-blur-xl border border-slate-700/70 rounded-[1.75rem] p-6 sm:p-8 shadow-2xl space-y-5 animate-pop"
      >
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-accent-400 to-accent-700 shadow-lg shadow-accent-950/70 flex items-center justify-center ring-1 ring-white/20">
            <MessageSquare className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-xl tracking-tight font-bold">DuoChat</h1>
            <p className="text-xs text-slate-400 mt-0.5">A quiet place for your favourite people.</p>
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
            className="w-full px-3.5 py-3 rounded-xl bg-slate-950/55 border border-slate-700 text-base sm:text-sm placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent transition"
          />
        </div>

        <div>
          <label htmlFor="password" className="block text-xs font-medium text-slate-300 mb-1.5">Password</label>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete={create ? 'new-password' : 'current-password'}
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={create ? 'At least 6 characters' : 'Your password'}
              className="w-full px-3.5 py-3 pr-11 rounded-xl bg-slate-950/55 border border-slate-700 text-base sm:text-sm placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent transition"
            />
            <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute inset-y-0 right-0 px-3 text-slate-400 hover:text-slate-200">
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {create && <p className="mt-1.5 text-[11px] text-slate-500">Use anything you’ll remember. Your site admin can reset it if needed.</p>}
        </div>

        <button type="button" onClick={() => setCreate((v) => !v)} className="text-xs font-medium text-accent-300 hover:text-accent-200 transition-colors">
          {create ? 'Already have an account? Sign in' : 'New here? Create an account'}
        </button>

        <button
          type="submit"
          disabled={loading || !name.trim() || !password}
          className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-gradient-to-r from-accent-600 to-accent-500 hover:brightness-110 disabled:opacity-50 text-white text-sm font-semibold shadow-lg shadow-accent-950/50 transition"
        >
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          {loading ? 'Connecting…' : create ? 'Create account' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
