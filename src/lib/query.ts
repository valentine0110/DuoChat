/** Escape characters that are wildcards in SQL LIKE/ILIKE so user input is matched literally. */
export const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

/** Strip characters that have special meaning inside a PostgREST .or(...) filter string. */
export const sanitizeForOrFilter = (value: string) =>
  value.replace(/[,()*\\]/g, ' ').replace(/\s+/g, ' ').trim();

export const USERNAME_RULE = /^[A-Za-z0-9_.-]{2,24}$/;
export const USERNAME_HELP =
  'Usernames can use letters, numbers, dots, dashes and underscores (2–24 characters).';
