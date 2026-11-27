// Deploy: supabase functions deploy admin-reset-password --no-verify-jwt
// Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the function environment (Supabase provides both).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  const auth = request.headers.get('Authorization') ?? '';
  const jwt = auth.replace(/^Bearer\s+/i, '').trim();
  const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: { user } } = await client.auth.getUser(jwt || undefined);
  if (!user) return new Response('Unauthorized', { status: 401, headers: corsHeaders });

  const { data: admin } = await client.from('profiles').select('is_admin').eq('id', user.id).single();
  if (!admin?.is_admin) return new Response('Forbidden', { status: 403, headers: corsHeaders });

  const { username, password } = await request.json();
  const cleanName = typeof username === 'string' ? username.trim().replace(/^@+/, '') : '';
  if (!cleanName || typeof password !== 'string' || password.length < 6) {
    return new Response('Invalid username or password', { status: 400, headers: corsHeaders });
  }

  const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: profile } = await service.from('profiles').select('id').ilike('username', cleanName).maybeSingle();
  if (!profile) return new Response('Account not found', { status: 404, headers: corsHeaders });

  const { error } = await service.auth.admin.updateUserById(profile.id, { password, email_confirm: true });
  return error
    ? new Response(error.message, { status: 400, headers: corsHeaders })
    : Response.json({ ok: true }, { headers: corsHeaders });
});
