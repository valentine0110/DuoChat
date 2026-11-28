// Deploy: supabase functions deploy send-push --no-verify-jwt
// Optional secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (JSON Web Key or base64url raw PKCS8/scalar), VAPID_SUBJECT
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function toBase64Url(bytes: Uint8Array): string {
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createVapidJwt(endpoint: string, subject: string, publicKeyB64: string, privateKeyRawB64: string) {
  const origin = new URL(endpoint).origin;
  const header = toBase64Url(new TextEncoder().encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify({ aud: origin, exp, sub: subject })));
  const signingInput = `${header}.${payload}`;

  // Build EC P-256 JWK from raw 65-byte uncompressed public key + 32-byte private scalar
  const pubRaw = Uint8Array.from(atob(publicKeyB64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const x = toBase64Url(pubRaw.slice(1, 33));
  const y = toBase64Url(pubRaw.slice(33, 65));

  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x, y, d: privateKeyRawB64, ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(signingInput))
  );
  return `${signingInput}.${toBase64Url(sig)}`;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:noreply@duochat.app';
  if (!vapidPublic || !vapidPrivate) {
    return Response.json({ skipped: true, reason: 'VAPID keys not configured' }, { headers: corsHeaders });
  }

  const auth = request.headers.get('Authorization') ?? '';
  const jwt = auth.replace(/^Bearer\s+/i, '').trim();
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: { user } } = await userClient.auth.getUser(jwt || undefined);
  if (!user) return new Response('Unauthorized', { status: 401, headers: corsHeaders });

  const { conversationId, preview } = (await request.json().catch(() => ({}))) as {
    conversationId?: string;
    preview?: string;
  };
  if (!conversationId) return new Response('Missing conversationId', { status: 400, headers: corsHeaders });

  const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: convo } = await service
    .from('conversations')
    .select('id,user1_id,user2_id')
    .eq('id', conversationId)
    .maybeSingle();
  if (!convo || (convo.user1_id !== user.id && convo.user2_id !== user.id)) {
    return new Response('Forbidden', { status: 403, headers: corsHeaders });
  }

  const recipientId = convo.user1_id === user.id ? convo.user2_id : convo.user1_id;
  const { data: pref } = await service
    .from('conversation_prefs')
    .select('muted')
    .eq('conversation_id', conversationId)
    .eq('user_id', recipientId)
    .maybeSingle();
  if (pref?.muted) return Response.json({ sent: 0, muted: true }, { headers: corsHeaders });

  const { data: subs } = await service
    .from('push_subscriptions')
    .select('id,endpoint')
    .eq('user_id', recipientId);

  if (!subs?.length) return Response.json({ sent: 0 }, { headers: corsHeaders });

  let sent = 0;
  for (const sub of subs) {
    try {
      const token = await createVapidJwt(sub.endpoint, vapidSubject, vapidPublic, vapidPrivate);
      // Sends a silent/wake Web Push signal so the service worker wakes even without encrypted payload libs.
      const res = await fetch(sub.endpoint, {
        method: 'POST',
        headers: {
          TTL: '120',
          Urgency: 'high',
          Authorization: `vapid t=${token}, k=${vapidPublic}`,
        },
      });
      if (res.status === 404 || res.status === 410) {
        await service.from('push_subscriptions').delete().eq('id', sub.id);
      } else if (res.ok || res.status === 201) {
        sent += 1;
      }
    } catch {
      /* ignore individual endpoint failure */
    }
  }

  return Response.json({ sent, preview: Boolean(preview) }, { headers: corsHeaders });
});
