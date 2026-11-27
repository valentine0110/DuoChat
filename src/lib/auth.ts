import { normalizeUsernameInput } from './query';

/**
 * Supabase Auth's password provider requires an email internally. DuoChat always maps a username
 * to this deterministic address; it is never displayed, collected, or emailed by the interface.
 * gmail.com is used because Supabase validates the domain during signup.
 */
export const usernameEmail = (username: string) =>
  `duochat.${normalizeUsernameInput(username).toLowerCase()}@gmail.com`;

/** Addresses used by an earlier build. Kept only so those users can still sign in. */
export const legacyUsernameEmail = (username: string) =>
  `${normalizeUsernameInput(username).toLowerCase()}@users.duochat.app`;

/** Turns raw Supabase Auth / Postgres error strings into friendly user-facing messages. */
export function friendlyAuthError(raw: string, creating: boolean): string {
  const msg = raw || 'Authentication failed';
  if (/already registered|already been registered|already exists/i.test(msg)) {
    return 'That username is already taken. Try signing in instead.';
  }
  if (/invalid login credentials/i.test(msg)) {
    return 'Incorrect username or password.';
  }
  if (/email not confirmed|not activated/i.test(msg)) {
    return 'This account needs one-time activation in Supabase. Run supabase/01_setup.sql, then sign in.';
  }
  if (/rate limit|too many requests/i.test(msg)) {
    return 'Too many attempts right now. Wait a minute and try again.';
  }
  if (/database error saving new user/i.test(msg)) {
    return creating
      ? 'Could not create that account. Try a different username (or run supabase/01_setup.sql).'
      : msg;
  }
  return msg;
}

/** Extracts the server-provided error body from a Supabase FunctionsHttpError response. */
export async function readFunctionError(error: { message: string; context?: unknown }): Promise<string> {
  const ctx = error.context;
  if (ctx instanceof Response) {
    try {
      const text = (await ctx.clone().text()).trim();
      if (text) {
        try {
          const json = JSON.parse(text) as { error?: string; message?: string };
          if (json.error || json.message) return json.error || json.message!;
        } catch {
          return text;
        }
      }
    } catch {
      /* fall through to generic message */
    }
  }
  return error.message;
}

