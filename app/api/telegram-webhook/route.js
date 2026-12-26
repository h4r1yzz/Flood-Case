import { createPhotoStorage } from '../../../src/photo-storage.mjs';
import { downloadTelegramPhoto } from '../../../src/telegram-photo.mjs';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { postgresDatabase } from '../../../scripts/postgres.mjs';
import { loadAlertArea } from '../../../src/area-alerts.mjs';
import { processTelegram } from '../../../src/telegram.mjs';
import service from '../../../src/worker.js';

export const runtime = 'nodejs';

let db;
let bucket;
const website = 'https://flood-case.vercel.app';

export async function POST(request) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const databaseUrl = process.env.SUPABASE_DATABASE_URL;
  if (!token || !secret || !databaseUrl) return new Response(null, { status: 503 });
  const expected = Buffer.from(secret);
  const supplied = Buffer.from(request.headers.get('x-telegram-bot-api-secret-token') ?? '');
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return new Response(null, { status: 403 });
  }

  db ??= postgresDatabase(databaseUrl);
  bucket ??= createPhotoStorage();
  const key = chat => createHmac('sha256', token).update(String(chat)).digest('hex');
  const query = (sql, ...args) => db.prepare(sql).bind(...args);
  const store = {
    async get(chat, now) {
      const row = await query('SELECT draft FROM telegram_state WHERE chat_key=? AND updated_at>=?', key(chat), now - 7200000).first();
      return row?.draft ? JSON.parse(row.draft) : null;
    },
    async getLanguage(chat) {
      return (await query('SELECT language FROM telegram_state WHERE chat_key=?', key(chat)).first())?.language;
    },
    setLanguage(chat, language) {
      return query('INSERT INTO telegram_state (chat_key,language) VALUES (?,?) ON CONFLICT (chat_key) DO UPDATE SET language=excluded.language', key(chat), language).run();
    },
    save(chat, draft, now) {
      return query('INSERT INTO telegram_state (chat_key,draft,updated_at) VALUES (?,?,?) ON CONFLICT (chat_key) DO UPDATE SET draft=excluded.draft,updated_at=excluded.updated_at', key(chat), JSON.stringify(draft), now).run();
    },
    delete(chat) {
      return query('UPDATE telegram_state SET draft=NULL,updated_at=NULL WHERE chat_key=?', key(chat)).run();
    },
    subscribe(chat, slug, name, language) {
      return query(`INSERT INTO telegram_alerts (chat_id,area_slug,area_name,language,created_at)
        VALUES (?,?,?,?,?) ON CONFLICT (chat_id, area_slug) DO UPDATE SET area_name=excluded.area_name, language=excluded.language`,
      chat, slug, name, language, Date.now()).run();
    },
    async listAlerts(chat) {
      return (await query('SELECT area_slug, area_name FROM telegram_alerts WHERE chat_id=? ORDER BY area_name', chat).all()).results;
    },
    unsubscribe(chat, slug) {
      return query('DELETE FROM telegram_alerts WHERE chat_id=? AND area_slug=?', chat, slug).run();
    },
    clearAlerts(chat) {
      return query('DELETE FROM telegram_alerts WHERE chat_id=?', chat).run();
    },
  };

  async function telegram(method, body) {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(7000),
    });
    if (method === 'answerCallbackQuery' && response.status === 400) return;
    if (!response.ok) throw new Error('Telegram request failed');
    return (await response.json()).result;
  }

  async function sendPhoto(body) {
    const form = new FormData();
    form.set('chat_id', String(body.chat_id));
    form.set('photo', new Blob([body.photo], { type: body.type || 'image/jpeg' }), body.filename || 'flood-report.jpg');
    if (body.caption) form.set('caption', body.caption);
    if (body.parse_mode) form.set('parse_mode', body.parse_mode);
    if (body.reply_markup) form.set('reply_markup', JSON.stringify(body.reply_markup));
    const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error('Telegram photo request failed');
    return (await response.json()).result;
  }

  const month = 30 * 24 * 60 * 60_000;
  async function incidentList() {
    const response = await service.fetch(new Request(`${website}/api/incidents?view=history`), { DB: db });
    if (!response.ok) throw new Error('Flood information unavailable');
    return (await response.json()).incidents.filter((incident) => Number(incident.observed_at) >= Date.now() - month || Number(incident.cleared_at || 0) >= Date.now() - month);
  }

  async function loadHotspot(id) {
    const response = await service.fetch(new Request(`${website}/api/incidents?id=${encodeURIComponent(id)}`), { DB: db });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Hotspot unavailable');
    return response.json();
  }

  async function loadPhoto(id) {
    if (!bucket || !/^[a-f0-9-]{36}$/i.test(id)) return null;
    const observation = await db.prepare(`SELECT o.id FROM observations o JOIN incidents i ON i.id=o.incident_id
      WHERE o.id=? AND o.status='accepted' AND o.kind='flood' AND o.photo=2 AND i.status!='hidden'`).bind(id).first();
    if (!observation) return null;
    const image = await bucket.get(`publishable-${id}`);
    if (!image) return null;
    return new Uint8Array(await new Response(image.body).arrayBuffer());
  }

  async function submit(report) {
    const response = await service.fetch(new Request(`${website}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report),
    }), { DB: db });
    if (!response.ok) throw new Error('Report submission failed');
    return (await response.json()).receipt;
  }

  async function photo(fileId, receipt, attachmentKey, publishPhoto) {
    const download = (url) => fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000) });
    const image = await downloadTelegramPhoto(fileId, telegram, download, token);
    const response = await service.fetch(new Request(`${website}/api/reports/${receipt}/attachment`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg', 'x-attachment-key': attachmentKey, ...(publishPhoto ? { 'x-photo-publication': 'approved' } : {}) },
      body: image,
    }), { DB: db, BUCKET: bucket });
    if (!response.ok) throw new Error('Photo attachment failed');
  }

  try {
    await processTelegram(await request.json(), {
      telegram, sendPhoto, store, submit, photo, website, photos: Boolean(bucket),
      loadHotspots: incidentList, loadHotspot, loadPhoto, loadAlertArea: (slug) => loadAlertArea(db, slug),
      loadDepthGuide: async () => {
        try {
          const response = await fetch(`${website}/depth-guide.png`, { signal: AbortSignal.timeout(8000) });
          if (response.ok && response.headers.get('content-type')?.startsWith('image/')) {
            return new Uint8Array(await response.arrayBuffer());
          }
        } catch {}
        return new Uint8Array(await readFile('public/depth-guide.png'));
      },
    });
    return Response.json({ ok: true });
  } catch {
    console.error('Telegram webhook could not process update');
    return new Response(null, { status: 500 });
  }
}
