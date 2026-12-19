import { isMalaysiaLocation } from '../public/malaysia.mjs';

const sixHours = 6 * 60 * 60 * 1000;
const month = 30 * 24 * 60 * 60 * 1000;
const depths = ['shallow', 'medium', 'deep', 'unknown'];
const uuid = /^[a-f0-9-]{36}$/i;
const photoLimit = 3 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

function moderator(request, env) {
  if (env.LOCAL_DEV === '1') return 'local-moderator';
  const id = request.headers.get('oai-authenticated-user-id');
  const email = request.headers.get('oai-authenticated-user-email')?.toLowerCase();
  const allowlist = (env.MODERATOR_EMAILS ?? '').toLowerCase().split(',').map((entry) => entry.trim());
  const ids = (env.MODERATOR_IDS ?? '').split(',').map((entry) => entry.trim());
  return id && (ids.includes(id) || (email && allowlist.includes(email))) ? id : null;
}

async function readBytes(request, limit) {
  const length = Number(request.headers.get('Content-Length'));
  if (length > limit) throw new HttpError(413, 'This upload is too large.');
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw new HttpError(413, 'This upload is too large.'); }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length; }
  return body;
}

async function readJson(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new HttpError(415, 'Expected JSON.');
  const bytes = await readBytes(request, 12 * 1024);
  try { return JSON.parse(new TextDecoder().decode(bytes)) ?? {}; }
  catch { throw new HttpError(400, 'Invalid request.'); }
}

async function sha(value) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function string(value, size) { return typeof value === 'string' ? value.trim().slice(0, size) : ''; }

function publicCoordinates(lat, lng) {
  if (!isMalaysiaLocation(lat, lng)) throw new HttpError(422, 'Place the pin within Malaysia.');
  return [Number(lat.toFixed(3)), Number(lng.toFixed(3))];
}

const projection = `id, place, lat, lng, depth, status, first_at, observed_at, cleared_at, version,
  (SELECT COUNT(*) FROM observations o WHERE o.incident_id=i.id AND o.status='accepted' AND o.kind='flood') AS report_count,
  (SELECT o.id FROM observations o WHERE o.incident_id=i.id AND o.status='accepted'
    AND o.kind='flood' AND o.photo=2 ORDER BY o.observed_at DESC, o.id LIMIT 1) AS photo_id`;

async function list(url, db) {
  const id = url.searchParams.get('id');
  if (id) {
    const incident = await db.prepare(`SELECT ${projection} FROM incidents i WHERE id=? AND status!='hidden'`).bind(id).first();
    return incident ? json(incident) : json({ error: 'Report unavailable.' }, 404);
  }
  const now = Date.now();
  const history = url.searchParams.get('view') === 'history';
  const cutoff = history ? now - month : now - sixHours;
  const { results } = await db.prepare(`SELECT ${projection} FROM incidents i WHERE status!='hidden'
    AND (observed_at >= ? OR cleared_at >= ?) ORDER BY max(observed_at, coalesce(cleared_at, 0)) DESC LIMIT 200`).bind(cutoff, cutoff).all();
  return json({ incidents: results });
}

async function submit(request, db) {
  const input = await readJson(request);
  if (!uuid.test(input.submissionId) || !/^[a-f0-9]{64}$/i.test(input.attachmentKey)) throw new HttpError(422, 'Refresh the form and try again.');
  if (!isMalaysiaLocation(input.lat, input.lng)) throw new HttpError(422, 'Place the pin within Malaysia.');
  const now = Date.now();
  const observedAt = Number(input.observedAt);
  if (!Number.isSafeInteger(observedAt) || observedAt < now - month || observedAt > now + 2 * 60_000) throw new HttpError(422, 'Pick a time in the past 30 days.');
  const kind = input.kind === 'clear' ? 'clear' : 'flood';
  const target = uuid.test(input.incidentId) ? input.incidentId : null;
  if (kind === 'clear' && !target) throw new HttpError(422, 'Open an existing incident to report receded water.');
  const depth = kind === 'clear' ? 'unknown' : input.depth;
  if (!depths.includes(depth)) throw new HttpError(422, 'Choose a depth range or Unsure.');
  const place = string(input.place, 100);
  const note = string(input.note, 300);
  const method = input.method === 'gps' ? 'gps' : 'pin';
  const accuracy = method === 'gps' && Number.isFinite(input.accuracy) && input.accuracy >= 0 ? Math.round(input.accuracy) : null;
  const source = ['whatsapp', 'telegram', 'threads', 'partner'].includes(input.source) ? input.source : 'web';
  const payloadHash = await sha(JSON.stringify([target, kind, input.lat, input.lng, place, depth, note, method, accuracy, source, observedAt]));
  const attachmentHash = await sha(input.attachmentKey);
  if (target && !await db.prepare("SELECT id FROM incidents WHERE id=? AND status!='hidden'").bind(target).first()) throw new HttpError(404, 'This incident is unavailable.');
  await db.prepare(`INSERT INTO observations (id,submission_id,payload_hash,attachment_hash,incident_id,kind,lat,lng,place,depth,note,method,accuracy,source,observed_at,received_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(submission_id) DO NOTHING`)
    .bind(crypto.randomUUID(), input.submissionId, payloadHash, attachmentHash, target, kind, input.lat, input.lng, place, depth, note, method, accuracy, source, observedAt, now).run();
  const record = await db.prepare('SELECT id,payload_hash,attachment_hash FROM observations WHERE submission_id=?').bind(input.submissionId).first();
  if (record.payload_hash !== payloadHash || record.attachment_hash !== attachmentHash) throw new HttpError(409, 'A different report already used this receipt.');
  return json({ receipt: record.id }, 201);
}

function cleanPhoto(bytes) {
  // Copy the JPEG frame and omit application metadata and comments preceding the scan.
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) throw new HttpError(415, 'Choose a JPEG photo.');
  const clean = new Uint8Array(bytes.length);
  clean.set(bytes.subarray(0, 2));
  let out = 2;
  for (let start = 2; start + 4 <= bytes.length;) {
    const marker = bytes[start + 1];
    const end = start + 2 + bytes[start + 2] * 256 + bytes[start + 3];
    if (bytes[start] !== 255 || end <= start + 3 || end > bytes.length) break;
    if (marker === 218) {
      clean.set(bytes.subarray(start), out);
      return clean.subarray(0, out + bytes.length - start);
    }
    if ((marker < 224 || marker > 239) && marker !== 254) {
      clean.set(bytes.subarray(start, end), out);
      out += end - start;
    }
    start = end;
  }
  throw new HttpError(415, 'The photo could not be read.');
}

async function attach(request, env, id) {
  const key = request.headers.get('x-attachment-key');
  if (!key || !env.BUCKET) throw new HttpError(env.BUCKET ? 403 : 503, 'Photo upload is unavailable.');
  const entry = await env.DB.prepare('SELECT attachment_hash,received_at,status FROM observations WHERE id=?').bind(id).first();
  if (!entry || entry.status !== 'pending' || entry.attachment_hash !== await sha(key) || entry.received_at < Date.now() - sixHours) throw new HttpError(403, 'Photo upload link has expired.');
  const image = cleanPhoto(await readBytes(request, photoLimit));
  // 1 is review-only. 2 is eligible for publication after approval.
  const visibility = request.headers.get('x-photo-publication') === 'approved' ? 2 : 1;
  const objectKey = visibility === 2 ? `publishable-${id}` : id;
  await env.BUCKET.put(objectKey, image, { httpMetadata: { contentType: 'image/jpeg' } });
  await env.DB.prepare("UPDATE observations SET photo=? WHERE id=? AND status='pending'").bind(visibility, id).run();
  return json({ uploaded: true });
}

async function queue(db) {
  const pending = await db.prepare("SELECT id,incident_id,kind,lat,lng,place,depth,note,method,accuracy,source,observed_at,received_at,photo FROM observations WHERE status='pending' ORDER BY received_at LIMIT 150").all();
  const incidents = await db.prepare(`SELECT ${projection} FROM incidents i WHERE status!='hidden' AND observed_at>=? ORDER BY observed_at DESC LIMIT 200`).bind(Date.now() - month).all();
  return json({ pending: pending.results, incidents: incidents.results });
}

async function moderate(request, db, actor) {
  const { action, observationId, incidentId, version, place, lat, lng } = await readJson(request);
  const target = uuid.test(incidentId) ? incidentId : null;
  const existing = target ? await db.prepare("SELECT * FROM incidents WHERE id=? AND status!='hidden'").bind(target).first() : null;
  const observation = uuid.test(observationId) ? await db.prepare("SELECT * FROM observations WHERE id=? AND status='pending'").bind(observationId).first() : null;
  if (!['publish', 'merge', 'reject', 'clear', 'hide'].includes(action)) throw new HttpError(422, 'Invalid review action.');
  if (target && (!existing || existing.version !== version)) throw new HttpError(409, 'This incident changed. Reload the queue.');
  if (['merge', 'clear', 'hide'].includes(action) && !existing) throw new HttpError(422, 'Select an existing incident.');
  if (['publish', 'merge', 'reject'].includes(action) && !observation) throw new HttpError(409, 'This report has already been reviewed.');
  if (observationId && !observation) throw new HttpError(409, 'This report has already been reviewed.');
  if (['publish', 'merge'].includes(action) && observation.kind !== 'flood') throw new HttpError(422, 'Review this as a clearance.');
  if (action === 'clear' && observation && (observation.kind !== 'clear' || observation.incident_id !== target)) throw new HttpError(422, 'Select the matching clearance observation.');
  if (action === 'clear' && observation && observation.observed_at < existing.observed_at) throw new HttpError(422, 'A newer flood observation is on record.');
  const incident = action === 'publish' ? crypto.randomUUID() : target;
  const audit = crypto.randomUUID();
  const now = Date.now();
  const statements = [db.prepare(`INSERT INTO moderation_actions (id,actor,observation_id,incident_id,action,detail,created_at)
    SELECT ?,?,?,?,?,?,? WHERE (? IS NULL OR EXISTS (SELECT 1 FROM observations WHERE id=? AND status='pending'))
    AND (? IS NULL OR EXISTS (SELECT 1 FROM incidents WHERE id=? AND version=? AND status!='hidden'))`)
    .bind(audit, actor, observation?.id ?? null, incident, action, null, now, observation?.id ?? null, observation?.id ?? null, target, target, version ?? null)];
  const guard = db.moderationBatch ? '1=1' : 'EXISTS (SELECT 1 FROM moderation_actions WHERE id=?)';
  const guardValues = db.moderationBatch ? [] : [audit];
  if (action === 'publish') {
    if (!string(place, 100)) throw new HttpError(422, 'Enter a public street or landmark.');
    const [publicLat, publicLng] = publicCoordinates(lat, lng);
    statements.push(db.prepare(`INSERT INTO incidents (id,place,lat,lng,depth,first_at,observed_at) SELECT ?,?,?,?,?,?,? WHERE ${guard}`)
      .bind(incident, string(place, 100), publicLat, publicLng, observation.depth, observation.observed_at, observation.observed_at, ...guardValues));
  }
  if (action === 'merge') {
    const when = observation.observed_at;
    const reopen = existing.status === 'cleared' && when > existing.cleared_at;
    const depth = observation.depth === 'unknown' ? existing.depth : existing.depth === 'unknown' || reopen ? observation.depth : observation.depth === existing.depth ? existing.depth : 'mixed';
    statements.push(db.prepare(`UPDATE incidents SET first_at=min(first_at,?),observed_at=max(observed_at,?),depth=?,status=?,cleared_at=?,version=version+1 WHERE id=? AND ${guard}`)
      .bind(when, when, depth, reopen ? 'active' : existing.status, reopen ? null : existing.cleared_at, incident, ...guardValues));
  }
  if (action === 'clear' || action === 'hide') {
    statements.push(db.prepare(`UPDATE incidents SET status=?,cleared_at=?,version=version+1 WHERE id=? AND ${guard}`)
      .bind(action === 'clear' ? 'cleared' : 'hidden', action === 'clear' ? observation?.observed_at ?? now : existing.cleared_at, incident, ...guardValues));
  }
  if (observation) statements.push(db.prepare(`UPDATE observations SET status=?,incident_id=coalesce(?,incident_id) WHERE id=? AND ${guard}`)
    .bind(action === 'reject' ? 'rejected' : 'accepted', incident, observation.id, ...guardValues));
  const changed = db.moderationBatch
    ? await db.moderationBatch(statements.slice(1), observation?.id ?? null, target, version ?? null)
    : (await db.batch(statements))[0].meta.changes;
  if (!changed) throw new HttpError(409, 'This report changed. Reload the queue.');
  return json({ incident });
}

let officialCache = null;
async function official() {
  if (officialCache?.until > Date.now()) return json(officialCache.data);
  const now = Date.now();
  try {
    const response = await fetch('https://api.data.gov.my/weather/warning?limit=20', { signal: AbortSignal.timeout(4500) });
    if (!response.ok) throw new Error('Source unavailable');
    const rows = await response.json();
    const localTime = (value) => Date.parse(typeof value === 'string' && value.length === 19 ? `${value}+08:00` : value);
    const warnings = rows.filter((row) => localTime(row.valid_from) <= now && localTime(row.valid_to) > now &&
      /thunderstorm|continuous rain|heavy rain/i.test(`${row.heading_en} ${row.warning_issue?.title_en}`) &&
      !/rough seas|strong wind/i.test(`${row.heading_en} ${row.warning_issue?.title_en}`))
      .slice(0, 3).map((row) => ({ title: string(row.heading_en, 120), titleMs: string(row.heading_bm, 120), until: localTime(row.valid_to) }));
    const data = { available: true, warnings };
    officialCache = { until: now + 5 * 60_000, data };
    return json(data);
  } catch {
    const data = { available: false, warnings: [] };
    officialCache = { until: now + 60_000, data };
    return json(data);
  }
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const { pathname } = url;
      const { method } = request;
      if (method === 'POST' && request.headers.has('origin') && request.headers.get('origin') !== url.origin) throw new HttpError(403, 'Open the app to submit.');
      if (pathname === '/api/session' && method === 'GET') return json({ photos: Boolean(env.BUCKET), moderatorSignIn: Boolean(env.MODERATOR_SIGN_IN), moderator: Boolean(moderator(request, env)), signedIn: Boolean(request.headers.get('oai-authenticated-user-id')) });
      if (pathname === '/api/simulated-incidents' && method === 'GET') {
        const { results } = await env.DB.prepare(`SELECT id, place, lat, lng, depth, 'active' AS status,
          observed_at, 0 AS report_count FROM incidents WHERE status = 'hidden'
          AND id IN ('e0935fbd-2eef-47c1-8a66-096122b99dc3', '1d1fef72-b1a5-424b-802e-3f5e7d0898f4', '90e5312f-c774-4558-9cc3-2a30838af229', 'cb4e841a-eb6e-40ec-8846-0c30d9549d78', '0f798f0a-2a72-440f-b999-b5019b39efca') ORDER BY id`).all();
        return json({ locations: results });
      }
      if (pathname === '/api/incidents' && method === 'GET') return await list(url, env.DB);
      if (pathname === '/api/official-context' && method === 'GET') return await official();
      if (pathname === '/api/reports' && method === 'POST') return await submit(request, env.DB);
      const upload = pathname.match(/^\/api\/reports\/([a-f0-9-]{36})\/attachment$/);
      if (upload && method === 'POST') return await attach(request, env, upload[1]);
      const publicPhoto = pathname.match(/^\/api\/incident-photos\/([a-f0-9-]{36})$/);
      if (publicPhoto && method === 'GET' && env.BUCKET) {
        const observation = await env.DB.prepare(`SELECT o.id FROM observations o JOIN incidents i ON i.id=o.incident_id
          WHERE o.id=? AND o.status='accepted' AND o.kind='flood' AND o.photo=2 AND i.status!='hidden'`).bind(publicPhoto[1]).first();
        if (observation) {
          const image = await env.BUCKET.get(`publishable-${observation.id}`);
          if (image) return new Response(image.body, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
        }
      }
      if (pathname.startsWith('/api/moderation/')) {
        const actor = moderator(request, env);
        if (!actor) throw new HttpError(403, 'Moderator access is required.');
        if (pathname === '/api/moderation/queue' && method === 'GET') return await queue(env.DB);
        if (pathname === '/api/moderation/actions' && method === 'POST') return await moderate(request, env.DB, actor);
        const photo = pathname.match(/^\/api\/moderation\/photos\/([a-f0-9-]{36})$/);
        if (photo && method === 'GET') {
          const entry = await env.DB.prepare('SELECT photo FROM observations WHERE id=?').bind(photo[1]).first();
          const image = entry?.photo ? await env.BUCKET?.get(entry.photo === 2 ? `publishable-${photo[1]}` : photo[1]) : null;
          if (image) return new Response(image.body, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
        }
      }
      return json({ error: 'Page unavailable.' }, 404);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error('Flood site request failed', error?.name);
      return json({ error: 'The service is temporarily unavailable. Try again.' }, 503);
    }
  },
};
