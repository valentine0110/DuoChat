import { useState } from 'react';
import { AlertCircle, Eye, EyeOff, Loader2, MessageSquare } from 'lucide-react';
import { USERNAME_HELP, isValidUsername } from '../lib/query';

interface Props {
  loading: boolean;
  error: string | null;
  onClearError: () => void;
  onSubmit: (username: string, password: string, create: boolean) => void;
}

export default function LoginScreen({ loading, error, onClearError, onSubmit }: Props) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [create, setCreate] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  const cleanName = name.trim().replace(/^@+/, '');
  const usernameInvalid = create && cleanName.length > 0 && !isValidUsername(cleanName);

  return (
    <div className="min-h-[100dvh] bg-backdrop text-ink flex items-center justify-center p-4 sm:p-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (cleanName && password && !loading) onSubmit(cleanName, password, create);
        }}
        className="w-full max-w-md bg-surface border border-line-strong rounded-[1.75rem] p-6 sm:p-8 shadow-2xl space-y-5 animate-pop"
      >
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-accent-600 shadow-md flex items-center justify-center ring-1 ring-black/5 dark:ring-white/15">
            <MessageSquare className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-xl tracking-tight font-bold text-ink">DuoChat</h1>
            <p className="text-xs text-muted mt-0.5">A quiet place for your favourite people.</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-xl bg-elevated p-1 border border-line">
          <button
            type="button"
            onClick={() => {
              setCreate(false);
              onClearError();
            }}
            className={`py-2 rounded-lg text-xs font-semibold transition ${
              !create ? 'bg-surface text-ink shadow-sm border border-line' : 'text-muted hover:text-ink'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setCreate(true);
              setShowHelp(false);
              onClearError();
            }}
            className={`py-2 rounded-lg text-xs font-semibold transition ${
              create ? 'bg-surface text-ink shadow-sm border border-line' : 'text-muted hover:text-ink'
            }`}
          >
            Create account
          </button>
        </div>

        {error && (
          <div role="alert" className="flex gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/70 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label htmlFor="username" className="block text-xs font-semibold text-secondary mb-1.5">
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
            onChange={(e) => {
              setName(e.target.value);
              if (error) onClearError();
            }}
            placeholder="e.g. alex"
            className="w-full px-3.5 py-3 rounded-xl bg-input text-ink border border-line-strong text-base sm:text-sm placeholder:text-muted/75 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent transition"
          />
          {usernameInvalid && (
            <p className="mt-1.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">{USERNAME_HELP}</p>
          )}
        </div>

        <div>
          <label htmlFor="password" className="block text-xs font-semibold text-secondary mb-1.5">
            Password
          </label>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete={create ? 'new-password' : 'current-password'}
              minLength={6}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) onClearError();
              }}
              placeholder={create ? 'At least 6 characters' : 'Your password'}
              className="w-full px-3.5 py-3 pr-11 rounded-xl bg-input text-ink border border-line-strong text-base sm:text-sm placeholder:text-muted/75 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent transition"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-0 px-3 text-muted hover:text-ink transition"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {create && (
            <p className="mt-1.5 text-[11px] text-muted">
              No email needed — pick a username and a password of 6+ characters.
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={loading || !cleanName || !password || usernameInvalid}
          className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-accent-600 hover:bg-accent-700 disabled:opacity-50 text-white text-sm font-semibold shadow-sm transition"
        >
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          {loading ? 'Connecting…' : create ? 'Create account' : 'Sign in'}
        </button>

        {!create && (
          <div className="pt-1 text-center">
            <button
              type="button"
              onClick={() => setShowHelp((v) => !v)}
              className="text-xs font-medium text-muted hover:text-ink transition"
            >
              {showHelp ? 'Hide password help' : 'Forgot your password?'}
            </button>
            {showHelp && (
              <p className="mt-2 rounded-xl bg-elevated border border-line p-3 text-left text-xs text-secondary leading-relaxed">
                DuoChat accounts do not collect real email addresses. If you are locked out, ask a workspace admin to
                reset your password under <strong className="text-ink">Settings → Admin password reset</strong>. Once
                signed in, you can change your password anytime under <strong className="text-ink">Settings → Change password</strong>.
              </p>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
