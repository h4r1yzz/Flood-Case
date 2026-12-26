import { downloadTelegramPhoto } from '../src/telegram-photo.mjs';
import { createHmac } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';
import { processTelegram } from '../src/telegram.mjs';

const token = process.env.TELEGRAM_BOT_TOKEN;
const site = new URL(process.env.BANJIR_SITE_URL || 'http://127.0.0.1:4317');
const map = new URL(process.env.BANJIR_MAP_URL || 'https://flood-case.vercel.app');
const access = process.env.BANJIR_SITE_ACCESS_TOKEN;
const local = site.protocol === 'http:' && site.hostname === '127.0.0.1';
if (!token || !/^\d+:[\w-]+$/.test(token)) { console.error('Set TELEGRAM_BOT_TOKEN in .env.local.'); process.exit(1); }
if ((!local && site.protocol !== 'https:') || map.protocol !== 'https:' || (local && access)) {
  console.error('Use HTTPS for hosted Site and map links. Site access tokens are for hosted HTTPS only.');
  process.exit(1);
}
const headers = access ? { 'OAI-Sites-Authorization': `Bearer ${access}` } : {};
const directory = resolve(process.env.BANJIR_TELEGRAM_DATA_DIR || '.local');
const draftLifetime = 2 * 60 * 60_000;
const stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop.abort());

async function request(url, options = {}, timeout = 12_000) {
  return fetch(url, { ...options, redirect: 'error', signal: AbortSignal.any([stop.signal, AbortSignal.timeout(timeout)]) });
}

async function telegram(method, body) {
  const response = await request(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}),
  }, method === 'getUpdates' ? 40_000 : 12_000);
  const payload = await response.json();
  if (method === 'answerCallbackQuery' && payload.error_code === 400) return;
  if (!response.ok || !payload.ok) throw Object.assign(new Error(`Telegram ${method} returned ${response.status}`), { status: response.status, retryAfter: payload.parameters?.retry_after });
  return payload.result;
}

async function sendPhoto(body) {
  const form = new FormData();
  form.set('chat_id', String(body.chat_id));
  form.set('photo', new Blob([body.photo], { type: body.type || 'image/jpeg' }), body.filename || 'flood-report.jpg');
  if (body.caption) form.set('caption', body.caption);
  if (body.parse_mode) form.set('parse_mode', body.parse_mode);
  if (body.reply_markup) form.set('reply_markup', JSON.stringify(body.reply_markup));
  const response = await request(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body: form });
  const payload = await response.json();
  if (!response.ok || !payload.ok) throw new Error(`Telegram sendPhoto returned ${response.status}`);
  return payload.result;
}

async function loadHotspots() {
  const response = await request(new URL('/api/incidents?view=history', site), { headers });
  if (!response.ok) throw new Error('Flood information unavailable');
  return (await response.json()).incidents;
}

async function loadHotspot(id) {
  const response = await request(new URL(`/api/incidents?id=${encodeURIComponent(id)}`, site), { headers });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Hotspot unavailable');
  return response.json();
}

async function loadPhoto(id) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) return null;
  const response = await request(new URL(`/api/incident-photos/${id}`, site), { headers });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) return null;
  return new Uint8Array(await response.arrayBuffer());
}

async function submit(report) {
  const response = await request(new URL('/api/reports', site), {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(report),
  });
  if (!response.ok) throw new Error(`Flood report returned ${response.status}`);
  const { receipt } = await response.json();
  if (!/^[a-f0-9-]{36}$/i.test(receipt)) throw new Error('Invalid flood report receipt');
  return receipt;
}

async function photo(fileId, receipt, key, publishPhoto) {
  const image = await downloadTelegramPhoto(fileId, telegram, request, token);
  const response = await request(new URL(`/api/reports/${receipt}/attachment`, site), {
    method: 'POST', headers: { ...headers, 'Content-Type': 'image/jpeg', 'x-attachment-key': key, ...(publishPhoto ? { 'x-photo-publication': 'approved' } : {}) }, body: image,
  });
  if (!response.ok) throw new Error('Photo attachment unavailable');
}

async function main() {
  const bot = await telegram('getMe');
  const webhook = await telegram('getWebhookInfo');
  if (webhook.url) { console.error('This bot already has a webhook. Use a dedicated pilot bot or remove its webhook before polling.'); process.exitCode = 1; return; }
  const health = await request(new URL('/api/incidents', site), { headers });
  if (!health.ok || !health.headers.get('content-type')?.startsWith('application/json')) throw new Error('Site connection unavailable');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(directory, `telegram-${bot.id}.sqlite`));
  db.exec(`CREATE TABLE IF NOT EXISTS drafts (chat TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS language_preferences (chat TEXT PRIMARY KEY, language TEXT NOT NULL CHECK(language IN ('en','ms')));
    CREATE TABLE IF NOT EXISTS position (id INTEGER PRIMARY KEY CHECK(id=1), offset INTEGER NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS alerts (chat INTEGER NOT NULL, slug TEXT NOT NULL, name TEXT NOT NULL, language TEXT NOT NULL, PRIMARY KEY (chat, slug));`);
  const chatKey = (id) => createHmac('sha256', token).update(String(id)).digest('hex');
  const store = {
    get: (id, now) => {
      const row = db.prepare('SELECT data FROM drafts WHERE chat=? AND updated>=?').get(chatKey(id), now - draftLifetime);
      return row ? JSON.parse(row.data) : null;
    },
    save: (id, draft, now) => db.prepare('INSERT OR REPLACE INTO drafts VALUES(?,?,?)').run(chatKey(id), JSON.stringify(draft), now),
    delete: (id) => db.prepare('DELETE FROM drafts WHERE chat=?').run(chatKey(id)),
    getLanguage: (id) => db.prepare('SELECT language FROM language_preferences WHERE chat=?').get(chatKey(id))?.language,
    setLanguage: (id, language) => db.prepare('INSERT OR REPLACE INTO language_preferences VALUES(?,?)').run(chatKey(id), language),
    subscribe: (id, slug, name, language) => db.prepare('INSERT OR REPLACE INTO alerts VALUES(?,?,?,?)').run(id, slug, name, language),
    listAlerts: (id) => db.prepare('SELECT slug AS area_slug, name AS area_name FROM alerts WHERE chat=? ORDER BY name').all(id),
    unsubscribe: (id, slug) => db.prepare('DELETE FROM alerts WHERE chat=? AND slug=?').run(id, slug),
    clearAlerts: (id) => db.prepare('DELETE FROM alerts WHERE chat=?').run(id),
  };
  const loadAlertArea = async (slug) => {
    const coverage = await request(new URL('/api/hotspots', site), { headers });
    if (coverage.ok) {
      const hotspot = ((await coverage.json()).hotspots || []).find((item) => item.slug === slug);
      if (hotspot) return { slug: hotspot.slug, name: hotspot.name };
    }
    const incident = await loadHotspot(slug);
    return incident ? { slug, name: incident.place } : null;
  };
  const loadDepthGuide = async () => new Uint8Array(await readFile(new URL('../public/depth-guide.png', import.meta.url)));
  const deps = { telegram, sendPhoto, store, submit, photo, website: map.href, loadHotspots, loadHotspot, loadPhoto, loadDepthGuide, loadAlertArea };
  console.log(`Telegram reporting active at https://t.me/${bot.username}?start=report`);
  let offset = db.prepare('SELECT offset FROM position WHERE id=1 AND updated>=?').get(Date.now() - 6 * 86400_000)?.offset;
  try {
    while (!stop.signal.aborted) {
      try {
        db.prepare('DELETE FROM drafts WHERE updated<?').run(Date.now() - draftLifetime);
        const updates = await telegram('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] });
        for (const update of updates) {
          await processTelegram(update, deps);
          offset = update.update_id + 1;
          db.prepare('INSERT OR REPLACE INTO position VALUES(1,?,?)').run(offset, Date.now());
        }
      } catch (error) {
        if (stop.signal.aborted) break;
        if (error.status === 401 || error.status === 409) throw error;
        console.error('Telegram relay will retry. Check the Site and Telegram connection if errors persist.');
        await pause(Math.min(error.retryAfter ?? 3, 60) * 1000, undefined, { signal: stop.signal }).catch(() => {});
      }
    }
  } finally { db.close(); }
}

main().catch((error) => {
  if (stop.signal.aborted) return;
  console.error(error.status === 409 ? 'Telegram is already delivering updates to another poller.' : 'Could not connect to Telegram or the Site. Check the bot token, Site URL and Site access credentials.');
  process.exitCode = 1;
});
