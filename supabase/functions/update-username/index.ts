// Deploy: supabase functions deploy update-username --no-verify-jwt
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const USERNAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,22}[A-Za-z0-9_]$/;

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  const auth = request.headers.get('Authorization') ?? '';
  const jwt = auth.replace(/^Bearer\s+/i, '').trim();
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: { user } } = await userClient.auth.getUser(jwt || undefined);
  if (!user) return new Response('Unauthorized', { status: 401, headers: corsHeaders });

  const body = await request.json();
  const username = typeof body.username === 'string' ? body.username.trim().replace(/^@+/, '') : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!USERNAME_RE.test(username) || username.includes('..') || !email) {
    return new Response('Invalid username', { status: 400, headers: corsHeaders });
  }

  const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: taken } = await service
    .from('profiles')
    .select('id')
    .ilike('username', username)
    .neq('id', user.id)
    .maybeSingle();
  if (taken) return new Response('That username is already taken', { status: 409, headers: corsHeaders });

  const { error: authErr } = await service.auth.admin.updateUserById(user.id, {
    email,
    email_confirm: true,
    user_metadata: { username },
  });
  if (authErr) return new Response(authErr.message, { status: 400, headers: corsHeaders });

  const { error } = await service.from('profiles').update({ username }).eq('id', user.id);
  return error
    ? new Response(error.message, { status: 400, headers: corsHeaders })
    : Response.json({ username }, { headers: corsHeaders });
});
