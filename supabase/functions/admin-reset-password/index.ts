// Deploy with: supabase functions deploy admin-reset-password --no-verify-jwt
// Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the function environment (Supabase provides both).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const auth = request.headers.get('Authorization') ?? '';
  const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await client.auth.getUser();
  if (!user) return new Response('Unauthorized', { status: 401 });
  const { data: admin } = await client.from('profiles').select('is_admin').eq('id', user.id).single();
  if (!admin?.is_admin) return new Response('Forbidden', { status: 403 });
  const { username, password } = await request.json();
  if (typeof username !== 'string' || typeof password !== 'string' || password.length < 6) return new Response('Invalid username or password', { status: 400 });
  const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: profile } = await service.from('profiles').select('id').ilike('username', username.trim()).maybeSingle();
  if (!profile) return new Response('Account not found', { status: 404 });
  const { error } = await service.auth.admin.updateUserById(profile.id, { password });
  return error ? new Response(error.message, { status: 400 }) : Response.json({ ok: true });
});
