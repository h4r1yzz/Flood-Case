import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const cookieName = 'banjir_moderator';
const maxAge = 8 * 60 * 60;

function secret() {
  const value = process.env.BANJIR_MODERATOR_ACCESS_HASH;
  return /^[a-f0-9]{64}$/.test(value ?? '') ? Buffer.from(value, 'hex') : null;
}

function signature(key, token) {
  return createHmac('sha256', key).update(`moderator-session:${token}`).digest();
}

function cookie(value, age, request) {
  const secure = process.env.VERCEL === '1' || new URL(request.url).protocol === 'https:';
  return `${cookieName}=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`;
}

export function moderatorEnabled() {
  return Boolean(secret());
}

export function hasModeratorSession(request) {
  const key = secret();
  const value = request.headers.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  const match = value?.match(/^(\d{10,13}\.[a-f0-9]{32})\.([a-f0-9]{64})$/);
  if (!key || !match) return false;
  const expires = Number(match[1].split('.')[0]);
  const now = Math.floor(Date.now() / 1000);
  return expires > now && expires <= now + maxAge && timingSafeEqual(signature(key, match[1]), Buffer.from(match[2], 'hex'));
}

export async function moderatorAuthentication(request, signingOut) {
  const headers = { 'Cache-Control': 'no-store' };
  if (request.method !== 'POST') return Response.json({ error: 'Use POST.' }, { status: 405, headers });
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return Response.json({ error: 'Open the site to sign in.' }, { status: 403, headers });
  }
  if (signingOut) {
    return Response.json({ moderator: false }, { headers: { ...headers, 'Set-Cookie': cookie('', 0, request) } });
  }
  const key = secret();
  if (!key) return Response.json({ error: 'Moderator sign-in is unavailable.' }, { status: 503, headers });
  const raw = request.body?.getReader();
  let bytes = 0;
  const chunks = [];
  if (raw) {
    for (;;) {
      const { value, done } = await raw.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 1024) {
        await raw.cancel();
        return Response.json({ error: 'Invalid sign-in request.' }, { status: 400, headers });
      }
      chunks.push(value);
    }
  }
  let accessKey;
  try { accessKey = JSON.parse(Buffer.concat(chunks).toString()).accessKey; } catch {}
  if (typeof accessKey !== 'string' || !timingSafeEqual(createHash('sha256').update(accessKey.trim()).digest(), key)) {
    return Response.json({ error: 'Invalid moderator access key.' }, { status: 403, headers });
  }
  const token = `${Math.floor(Date.now() / 1000) + maxAge}.${randomBytes(16).toString('hex')}`;
  const value = `${token}.${signature(key, token).toString('hex')}`;
  return Response.json({ moderator: true }, { headers: { ...headers, 'Set-Cookie': cookie(value, maxAge, request) } });
}
