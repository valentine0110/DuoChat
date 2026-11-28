// Deploy: supabase functions deploy gif-search --no-verify-jwt
// Optional secrets: TENOR_API_KEY or GIPHY_API_KEY
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const ALLOWED_CDN_RE = /^https:\/\/([a-z0-9-]+\.)?(tenor\.com|giphy\.com)\//i;

interface GifItem {
  id: string;
  title: string;
  previewUrl: string;
  gifUrl: string;
  width: number;
  height: number;
}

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

  const body = (await request.json().catch(() => ({}))) as { query?: string; downloadUrl?: string };

  // Safe proxy download for verified Tenor/Giphy GIF URLs to avoid browser CORS blocks
  if (typeof body.downloadUrl === 'string') {
    if (!ALLOWED_CDN_RE.test(body.downloadUrl)) {
      return new Response('Unsupported GIF source URL', { status: 400, headers: corsHeaders });
    }
    const upstream = await fetch(body.downloadUrl);
    if (!upstream.ok) return new Response('Could not download GIF', { status: 502, headers: corsHeaders });
    const bytes = await upstream.arrayBuffer();
    return new Response(bytes, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': upstream.headers.get('content-type') || 'image/gif',
      },
    });
  }

  const query = typeof body.query === 'string' ? body.query.trim() : '';
  const tenorKey = Deno.env.get('TENOR_API_KEY') ?? '';
  const giphyKey = Deno.env.get('GIPHY_API_KEY') ?? '';

  if (tenorKey) {
    const endpoint = query
      ? `https://tenor.googleapis.com/v2/search?q=${encodeURIComponent(query)}&key=${encodeURIComponent(tenorKey)}&limit=24&media_filter=gif,tinygif`
      : `https://tenor.googleapis.com/v2/featured?key=${encodeURIComponent(tenorKey)}&limit=24&media_filter=gif,tinygif`;
    const res = await fetch(endpoint);
    if (!res.ok) return new Response('GIF search provider error', { status: 502, headers: corsHeaders });
    const payload = (await res.json()) as {
      results?: Array<{
        id: string;
        content_description?: string;
        media_formats?: {
          tinygif?: { url: string; dims?: [number, number] };
          gif?: { url: string; dims?: [number, number] };
        };
      }>;
    };
    const results: GifItem[] = (payload.results ?? [])
      .map((item) => {
        const preview = item.media_formats?.tinygif ?? item.media_formats?.gif;
        const full = item.media_formats?.gif ?? item.media_formats?.tinygif;
        if (!full?.url || !preview?.url) return null;
        return {
          id: item.id,
          title: item.content_description || 'GIF',
          previewUrl: preview.url,
          gifUrl: full.url,
          width: full.dims?.[0] ?? 240,
          height: full.dims?.[1] ?? 180,
        };
      })
      .filter((x): x is GifItem => Boolean(x));
    return Response.json({ configured: true, results }, { headers: corsHeaders });
  }

  if (giphyKey) {
    const endpoint = query
      ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(giphyKey)}&q=${encodeURIComponent(query)}&limit=24&rating=pg-13`
      : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(giphyKey)}&limit=24&rating=pg-13`;
    const res = await fetch(endpoint);
    if (!res.ok) return new Response('GIF search provider error', { status: 502, headers: corsHeaders });
    const payload = (await res.json()) as {
      data?: Array<{
        id: string;
        title?: string;
        images?: {
          fixed_width?: { url: string; width?: string; height?: string };
          downsized?: { url: string; width?: string; height?: string };
        };
      }>;
    };
    const results: GifItem[] = (payload.data ?? [])
      .map((item) => {
        const preview = item.images?.fixed_width;
        const full = item.images?.downsized ?? preview;
        if (!full?.url || !preview?.url) return null;
        return {
          id: item.id,
          title: item.title || 'GIF',
          previewUrl: preview.url,
          gifUrl: full.url,
          width: Number(full.width) || 240,
          height: Number(full.height) || 180,
        };
      })
      .filter((x): x is GifItem => Boolean(x));
    return Response.json({ configured: true, results }, { headers: corsHeaders });
  }

  return Response.json(
    {
      configured: false,
      results: [],
      error: 'Add TENOR_API_KEY or GIPHY_API_KEY in Supabase Edge Function secrets to enable GIF search.',
    },
    { status: 200, headers: corsHeaders }
  );
});
