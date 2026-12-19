import { createPhotoStorage } from '../../../src/photo-storage.mjs';
import { downloadTelegramPhoto } from '../../../src/telegram-photo.mjs';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { postgresDatabase } from '../../../scripts/postgres.mjs';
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
    await processTelegram(await request.json(), { telegram, store, submit, photo, website, photos: Boolean(bucket) });
    return Response.json({ ok: true });
  } catch {
    console.error('Telegram webhook could not process update');
    return new Response(null, { status: 500 });
  }
}
