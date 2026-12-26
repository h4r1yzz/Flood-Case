import { isMalaysiaLocation } from '../public/malaysia.mjs';
import { searchGazetteer } from './gazetteer.mjs';
import { placeName } from './place-name.mjs';
import { publishAlerts } from './area-alerts.mjs';
import { publishChannel } from './telegram-channel.mjs';

async function publishTelegram(env) {
  await publishChannel(env);
  await publishAlerts(env);
}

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

function metres(a, b) {
  return 111_000 * Math.hypot(a.lat - b.lat, (a.lng - b.lng) * 0.9985);
}

async function publishPending(db) {
  const { results } = await db.prepare("SELECT * FROM observations WHERE status='pending' ORDER BY received_at").all();
  for (const observation of results) await publishObservation(db, observation);
}

async function publishObservation(db, observation) {
  const claimed = await db.prepare("UPDATE observations SET status='accepted' WHERE id=? AND status='pending'").bind(observation.id).run();
  if (!claimed.meta.changes) return;

  if (observation.kind === 'clear') {
    const existing = observation.incident_id
      ? await db.prepare("SELECT * FROM incidents WHERE id=? AND status!='hidden'").bind(observation.incident_id).first()
      : null;
    if (existing && existing.status !== 'cleared' && observation.observed_at >= existing.observed_at) {
      await db.prepare("UPDATE incidents SET status='cleared', cleared_at=?, version=version+1 WHERE id=?").bind(observation.observed_at, existing.id).run();
    }
    return;
  }

  const [publicLat, publicLng] = publicCoordinates(observation.lat, observation.lng);
  let existing = observation.incident_id
    ? await db.prepare("SELECT * FROM incidents WHERE id=? AND status!='hidden'").bind(observation.incident_id).first()
    : null;
  if (!existing) {
    const { results } = await db.prepare("SELECT * FROM incidents WHERE status!='hidden'").all();
    existing = results
      .filter((row) => metres(row, { lat: publicLat, lng: publicLng }) <= 100 && Math.abs(row.observed_at - observation.observed_at) <= 2 * 3600_000)
      .sort((a, b) => metres(a, { lat: publicLat, lng: publicLng }) - metres(b, { lat: publicLat, lng: publicLng }))[0] ?? null;
  }

  if (existing) {
    const when = observation.observed_at;
    const reopen = existing.status === 'cleared' && when > (existing.cleared_at ?? 0);
    const depth = observation.depth === 'unknown' ? existing.depth : existing.depth === 'unknown' || reopen ? observation.depth : observation.depth === existing.depth ? existing.depth : 'mixed';
    await db.prepare(`UPDATE incidents SET first_at=min(first_at,?),observed_at=max(observed_at,?),depth=?,status=?,cleared_at=?,version=version+1 WHERE id=?`)
      .bind(when, when, depth, reopen ? 'active' : existing.status, reopen ? null : existing.cleared_at, existing.id).run();
    await db.prepare('UPDATE observations SET incident_id=? WHERE id=?').bind(existing.id, observation.id).run();
    return;
  }

  const incident = crypto.randomUUID();
  const place = string(observation.place, 100) || await placeName(publicLat, publicLng);
  await db.prepare('INSERT INTO incidents (id,place,lat,lng,depth,first_at,observed_at) VALUES (?,?,?,?,?,?,?)')
    .bind(incident, place, publicLat, publicLng, observation.depth, observation.observed_at, observation.observed_at).run();
  await db.prepare('UPDATE observations SET incident_id=? WHERE id=?').bind(incident, observation.id).run();
}

const projection = `id, place, lat, lng, depth, status, first_at, observed_at, cleared_at, version,
  (SELECT COUNT(*) FROM observations o WHERE o.incident_id=i.id AND o.status='accepted' AND o.kind='flood') AS report_count,
  (SELECT o.id FROM observations o WHERE o.incident_id=i.id AND o.status='accepted'
    AND o.kind='flood' AND o.photo=2 ORDER BY o.observed_at DESC, o.id LIMIT 1) AS photo_id,
  (SELECT o.note FROM observations o WHERE o.incident_id=i.id AND o.status='accepted'
    AND o.note <> '' ORDER BY o.observed_at DESC, o.id DESC LIMIT 1) AS note,
  (SELECT o.source FROM observations o WHERE o.incident_id=i.id AND o.status='accepted'
    ORDER BY o.observed_at DESC, o.id DESC LIMIT 1) AS source,
  (SELECT o.method FROM observations o WHERE o.incident_id=i.id AND o.status='accepted'
    ORDER BY o.observed_at DESC, o.id DESC LIMIT 1) AS method,
  (SELECT o.accuracy FROM observations o WHERE o.incident_id=i.id AND o.status='accepted'
    ORDER BY o.observed_at DESC, o.id DESC LIMIT 1) AS accuracy,
  (SELECT o.received_at FROM observations o WHERE o.incident_id=i.id AND o.status='accepted'
    ORDER BY o.received_at DESC, o.id DESC LIMIT 1) AS received_at`;

function publicObservation(row) {
  return {
    id: row.id,
    kind: row.kind,
    depth: row.depth,
    note: row.note,
    method: row.method,
    accuracy: row.accuracy,
    source: row.source,
    observed_at: row.observed_at,
    received_at: row.received_at,
    photo_id: row.photo === 2 ? row.id : null,
  };
}

async function list(url, db) {
  await publishPending(db);
  const id = url.searchParams.get('id');
  if (id) {
    const incident = await db.prepare(`SELECT ${projection} FROM incidents i WHERE id=? AND status!='hidden'`).bind(id).first();
    if (!incident) return json({ error: 'Report unavailable.' }, 404);
    const { results } = await db.prepare(`SELECT id, kind, depth, note, method, accuracy, source, observed_at, received_at, photo
      FROM observations WHERE incident_id=? AND status='accepted' ORDER BY observed_at DESC, received_at DESC, id DESC`).bind(id).all();
    return json({ ...incident, observations: results.map(publicObservation) });
  }
  const now = Date.now();
  const history = url.searchParams.get('view') === 'history';
  const cutoff = history ? now - month : now - sixHours;
  const { results } = await db.prepare(`SELECT ${projection} FROM incidents i WHERE status!='hidden'
    AND (observed_at >= ? OR cleared_at >= ?) ORDER BY max(observed_at, coalesce(cleared_at, 0)) DESC LIMIT 200`).bind(cutoff, cutoff).all();
  return json({ incidents: results });
}

async function submit(request, env) {
  const db = env.DB;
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
  const photoExpected = input.photoExpected === true ? 1 : 0;
  const payloadHash = await sha(JSON.stringify([target, kind, input.lat, input.lng, place, depth, note, method, accuracy, source, observedAt]));
  const attachmentHash = await sha(input.attachmentKey);
  if (target && !await db.prepare("SELECT id FROM incidents WHERE id=? AND status!='hidden'").bind(target).first()) throw new HttpError(404, 'This incident is unavailable.');
  await db.prepare(`INSERT INTO observations (id,submission_id,payload_hash,attachment_hash,incident_id,kind,lat,lng,place,depth,note,method,accuracy,source,observed_at,received_at,photo_expected)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(submission_id) DO NOTHING`)
    .bind(crypto.randomUUID(), input.submissionId, payloadHash, attachmentHash, target, kind, input.lat, input.lng, place, depth, note, method, accuracy, source, observedAt, now, photoExpected).run();
  const record = await db.prepare('SELECT * FROM observations WHERE submission_id=?').bind(input.submissionId).first();
  if (record.payload_hash !== payloadHash || record.attachment_hash !== attachmentHash) throw new HttpError(409, 'A different report already used this receipt.');
  await publishObservation(db, record);
  const published = await db.prepare('SELECT incident_id FROM observations WHERE id=?').bind(record.id).first();
  await publishTelegram(env);
  return json({ receipt: record.id, incidentId: published?.incident_id || target }, 201);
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
  if (!entry || !['pending', 'accepted'].includes(entry.status) || entry.attachment_hash !== await sha(key) || entry.received_at < Date.now() - sixHours) throw new HttpError(403, 'Photo upload link has expired.');
  const image = cleanPhoto(await readBytes(request, photoLimit));
  await env.BUCKET.put(`publishable-${id}`, image, { httpMetadata: { contentType: 'image/jpeg' } });
  await env.DB.prepare("UPDATE observations SET photo=2 WHERE id=? AND status IN ('pending','accepted')").bind(id).run();
  await publishTelegram(env);
  return json({ uploaded: true });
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
      if (method === 'POST' && request.headers.has('origin')) {
        const origin = new URL(request.headers.get('origin'));
        const host = request.headers.get('host');
        if (origin.origin !== url.origin && origin.host !== host) throw new HttpError(403, 'Open the app to submit.');
      }
      if (pathname === '/api/session' && method === 'GET') return json({ photos: Boolean(env.BUCKET) });
      if (pathname === '/api/simulated-incidents' && method === 'GET') {
        const { results } = await env.DB.prepare(`SELECT id, place, lat, lng, depth, 'active' AS status,
          observed_at, 0 AS report_count FROM incidents WHERE status = 'hidden'
          AND id IN ('e0935fbd-2eef-47c1-8a66-096122b99dc3', '1d1fef72-b1a5-424b-802e-3f5e7d0898f4', '90e5312f-c774-4558-9cc3-2a30838af229', 'cb4e841a-eb6e-40ec-8846-0c30d9549d78', '0f798f0a-2a72-440f-b999-b5019b39efca') ORDER BY id`).all();
        return json({ locations: results });
      }
      if (pathname === '/api/places' && method === 'GET') {
        const query = string(url.searchParams.get('q'), 80);
        return json({ places: await searchGazetteer(query, { limit: 12 }) });
      }
      if (pathname === '/api/place' && method === 'GET') {
        const lat = Number(url.searchParams.get('lat'));
        const lng = Number(url.searchParams.get('lng'));
        if (!isMalaysiaLocation(lat, lng)) throw new HttpError(422, 'Place the pin within Malaysia.');
        return json({ place: await placeName(lat, lng, url.searchParams.get('lang') === 'ms' ? 'ms' : 'en') });
      }
      if (pathname === '/api/hotspots' && method === 'GET') {
        const areas = await env.DB.prepare('SELECT id, name, west, south, east, north FROM service_areas ORDER BY name').all();
        const hotspots = await env.DB.prepare('SELECT slug, name, landmark, area_id, lat, lng, aliases, sort_order FROM hotspots WHERE active = true ORDER BY sort_order, name').all();
        return json({ areas: areas.results, hotspots: hotspots.results });
      }
      if (pathname === '/api/incidents' && method === 'GET') {
        await publishTelegram(env);
        return await list(url, env.DB);
      }
      if (pathname === '/api/official-context' && method === 'GET') return await official();
      if (pathname === '/api/news' && method === 'GET') {
        try {
          await publishTelegram(env);
          const { results } = await env.DB.prepare('SELECT id, source, source_url, title, summary, places, published_at, image_url, kind FROM news_items ORDER BY published_at DESC LIMIT 8').all();
          return json({ items: results });
        } catch {
          return json({ items: [] });
        }
      }
      if (pathname === '/api/reports' && method === 'POST') return await submit(request, env);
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
      return json({ error: 'Page unavailable.' }, 404);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error('Flood site request failed', error?.name);
      return json({ error: 'The service is temporarily unavailable. Try again.' }, 503);
    }
  },
};
