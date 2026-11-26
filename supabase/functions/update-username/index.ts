// Deploy: supabase functions deploy update-username --no-verify-jwt
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const auth = request.headers.get('Authorization') ?? '';
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return new Response('Unauthorized', { status: 401 });
  const { username, email } = await request.json();
  if (typeof username !== 'string' || !/^[A-Za-z0-9_]{3,24}$/.test(username) || typeof email !== 'string') return new Response('Invalid username', { status: 400 });
  const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: taken } = await service.from('profiles').select('id').ilike('username', username).neq('id', user.id).maybeSingle();
  if (taken) return new Response('That username is already taken', { status: 409 });
  const { error: authErr } = await service.auth.admin.updateUserById(user.id, { email, email_confirm: true, user_metadata: { username } });
  if (authErr) return new Response(authErr.message, { status: 400 });
  const { error } = await service.from('profiles').update({ username }).eq('id', user.id);
  return error ? new Response(error.message, { status: 400 }) : Response.json({ username });
});
