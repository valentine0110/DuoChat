/** Escape characters that are wildcards in SQL LIKE/ILIKE so user input is matched literally. */
export const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

/** Strip characters that have special meaning inside a PostgREST .or(...) filter string. */
export const sanitizeForOrFilter = (value: string) =>
  value.replace(/[,()*\\]/g, ' ').replace(/\s+/g, ' ').trim();

export const USERNAME_RULE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,22}[A-Za-z0-9_]$/;
export const USERNAME_HELP =
  'Usernames must be 2–24 characters using letters, numbers, dots, dashes, or underscores (no spaces, "..", or leading/trailing dots).';

export const normalizeUsernameInput = (raw: string) => raw.trim().replace(/^@+/, '');

export const isValidUsername = (raw: string) => {
  const clean = normalizeUsernameInput(raw);
  return USERNAME_RULE.test(clean) && !clean.includes('..');
};
