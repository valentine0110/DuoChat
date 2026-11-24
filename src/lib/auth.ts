/**
 * Supabase Auth's password provider requires an email internally. DuoChat always maps a username
 * to this deterministic address; it is never displayed, collected, or emailed by the interface.
 * gmail.com is used because Supabase validates the domain during signup.
 */
export const usernameEmail = (username: string) => `duochat.${username.trim().toLowerCase()}@gmail.com`;

/** Addresses used by an earlier build. Kept only so those users can still sign in. */
export const legacyUsernameEmail = (username: string) => `${username.trim().toLowerCase()}@users.duochat.app`;
