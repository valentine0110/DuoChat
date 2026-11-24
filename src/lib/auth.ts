/** Supabase Auth requires an email internally. This valid, private-looking alias is never shown or emailed. */
export const usernameEmail = (username: string) => `${username.trim().toLowerCase()}@users.duochat.app`;
