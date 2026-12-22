/**
 * media.pawelbudnik.com: photos and videos of the Adventures blog, stored in R2.
 *
 *   GET/HEAD /<key>   public, cached, supports Range (video seeking)
 *   PUT      /<key>   upload; needs "Authorization: Bearer <Supabase access token>"
 *   DELETE   /<key>   delete; same auth
 *
 * Resumable uploads for big files on bad connections (R2 multipart, 5 MiB parts):
 *   POST   /<key>?uploads                        → { uploadId }
 *   PUT    /<key>?uploadId=…&partNumber=N        → { partNumber, etag }
 *   POST   /<key>?uploadId=…   { parts: [...] }  → completes the file
 *   DELETE /<key>?uploadId=…                     → abandons it
 *
 * Bloggers may only write inside "<their user id>/…"; admins may also manage
 * the older keys of the original blog.
 */
const ALLOWED_ORIGINS = new Set([
  'https://pawelbudnik.com',
  'https://www.pawelbudnik.com',
  'http://localhost:3000',
  'http://localhost:3124',
  'http://localhost:3125',
]);
const MAX_UPLOAD_BYTES = 60 * 1024 * 1024;
const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._\/-]{0,250}$/;
const IMMUTABLE = 'public, max-age=31536000, immutable';

const cors = (req) => {
  const origin = req.headers.get('origin');
  const h = { Vary: 'Origin' };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'GET, HEAD, PUT, POST, DELETE, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Authorization, Content-Type, Range';
    h['Access-Control-Expose-Headers'] = 'Content-Length, Content-Range, Accept-Ranges, ETag';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
};

const json = (body, status, req) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(req) },
});

const text = (body, status, req) => new Response(body, {
  status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...cors(req) },
});

/** Who is uploading? Asks Supabase about the bearer token. */
const whoIs = async (req, env) => {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const headers = { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY };
  const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers });
  if (!userRes.ok) return null;
  const user = await userRes.json();
  if (!user?.id) return null;
  const [blogger, admin] = await Promise.all([
    fetch(`${env.SUPABASE_URL}/rest/v1/bloggers?select=user_id&user_id=eq.${user.id}`, { headers }).then((r) => (r.ok ? r.json() : [])),
    fetch(`${env.SUPABASE_URL}/rest/v1/admins?select=user_id&user_id=eq.${user.id}`, { headers }).then((r) => (r.ok ? r.json() : [])),
  ]);
  return { id: user.id, blogger: blogger.length > 0, admin: admin.length > 0 };
};

const mayWrite = (who, key) => who && (who.admin || (who.blogger && key.startsWith(`${who.id}/`)));

const serve = async (req, env, key, ctx) => {
  const range = req.headers.get('range');
  const cache = caches.default;
  const cacheKey = new Request(new URL(req.url).toString(), { method: 'GET' });
  if (!range && req.method === 'GET') {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const r = new Response(hit.body, hit);
      Object.entries(cors(req)).forEach(([k, v]) => r.headers.set(k, v));
      return r;
    }
  }
  const obj = req.method === 'HEAD'
    ? await env.MEDIA.head(key)
    : await env.MEDIA.get(key, range ? { range: req.headers } : {});
  if (!obj) return text('Not found', 404, req);

  const headers = new Headers(cors(req));
  obj.writeHttpMetadata(headers);
  headers.set('ETag', obj.httpEtag);
  headers.set('Cache-Control', IMMUTABLE);
  headers.set('Accept-Ranges', 'bytes');
  if (req.method === 'HEAD') {
    headers.set('Content-Length', String(obj.size));
    return new Response(null, { headers });
  }
  if (range && obj.range) {
    const offset = obj.range.offset ?? (obj.range.suffix !== undefined ? obj.size - obj.range.suffix : 0);
    const length = obj.range.length ?? (obj.size - offset);
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    headers.set('Content-Length', String(length));
    return new Response(obj.body, { status: 206, headers });
  }
  headers.set('Content-Length', String(obj.size));
  const res = new Response(obj.body, { headers });
  if (req.method === 'GET') {
    const toCache = res.clone();
    toCache.headers.delete('Access-Control-Allow-Origin');
    ctx.waitUntil(cache.put(cacheKey, toCache));
  }
  return res;
};

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const key = decodeURIComponent(url.pathname.slice(1));
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
    if (!key) return text('Adventures media', 200, req);
    if (!KEY_RE.test(key) || key.includes('..') || key.includes('//')) return text('Bad key', 400, req);

    try {
      if (req.method === 'GET' || req.method === 'HEAD') return await serve(req, env, key, ctx);

      if (req.method === 'PUT' || req.method === 'DELETE' || req.method === 'POST') {
        const who = await whoIs(req, env);
        if (!who) return text('Sign in again', 401, req);
        if (!mayWrite(who, key)) return text('Not allowed', 403, req);

        // ---- resumable (multipart) uploads ----
        const uploadId = url.searchParams.get('uploadId');
        if (req.method === 'POST' && url.searchParams.has('uploads')) {
          if (await env.MEDIA.head(key)) return text('Already exists', 409, req);
          const mpu = await env.MEDIA.createMultipartUpload(key, {
            httpMetadata: { contentType: req.headers.get('content-type') || 'application/octet-stream', cacheControl: IMMUTABLE },
          });
          return json({ uploadId: mpu.uploadId }, 200, req);
        }
        if (uploadId) {
          const mpu = env.MEDIA.resumeMultipartUpload(key, uploadId);
          try {
            if (req.method === 'PUT') {
              const partNumber = Number(url.searchParams.get('partNumber'));
              if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 1000) return text('Bad part', 400, req);
              const size = Number(req.headers.get('content-length') || 0);
              if (!size || size > 10 * 1024 * 1024) return text('Bad part size', 400, req);
              const part = await mpu.uploadPart(partNumber, req.body);
              return json({ partNumber: part.partNumber, etag: part.etag }, 200, req);
            }
            if (req.method === 'POST') {
              const { parts } = await req.json();
              if (!Array.isArray(parts) || !parts.length) return text('No parts', 400, req);
              await mpu.complete(parts);
              return text('Stored', 201, req);
            }
            await mpu.abort();
            return text('Aborted', 200, req);
          } catch (e) {
            // Unknown or expired upload id: the client starts over
            return text(`Upload session lost: ${e.message || e}`, 410, req);
          }
        }
        if (req.method === 'POST') return text('Method not allowed', 405, req);

        if (req.method === 'DELETE') {
          await env.MEDIA.delete(key);
          await caches.default.delete(new Request(url.toString(), { method: 'GET' }));
          return text('Deleted', 200, req);
        }
        const size = Number(req.headers.get('content-length') || 0);
        if (!size) return text('Empty upload', 400, req);
        if (size > MAX_UPLOAD_BYTES) return text('File too large', 413, req);
        if (await env.MEDIA.head(key)) return text('Already exists', 409, req);
        await env.MEDIA.put(key, req.body, {
          httpMetadata: { contentType: req.headers.get('content-type') || 'application/octet-stream', cacheControl: IMMUTABLE },
        });
        return text('Stored', 201, req);
      }
      return text('Method not allowed', 405, req);
    } catch (e) {
      return text('Media service error', 500, req);
    }
  },
};
