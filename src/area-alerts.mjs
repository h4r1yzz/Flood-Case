import { bestHotspot } from '../public/hotspot-data.mjs';
import { newsMessage, reportMessage } from './telegram-channel.mjs';

const uuid = /^[a-f0-9-]{36}$/i;
const slugPattern = /^[a-z0-9-]{1,57}$/;

function hotspotLabels(hotspot) {
  return [hotspot?.name, hotspot?.landmark, ...(Array.isArray(hotspot?.aliases) ? hotspot.aliases : [])]
    .map((value) => String(value || '').toLowerCase())
    .filter((value) => value.length > 3);
}

function newsMatches(item, hotspot) {
  const text = `${item.title || ''} ${item.summary || ''} ${item.places || ''}`.toLowerCase();
  const labels = hotspotLabels(hotspot);
  if (labels.some((label) => text.includes(label))) return true;
  return labels.some((label) => label.split(/[^a-z0-9]+/).some((part) => part.length > 3 && text.includes(part)));
}

function siteUrl() {
  const configured = String(process.env.BANJIR_MAP_URL || process.env.BANJIR_SITE_URL || '').replace(/\/$/, '');
  if (!configured || /localhost|127\.0\.0\.1/.test(configured)) return 'https://flood-case.vercel.app';
  return configured;
}

export function validAreaSlug(value) {
  return slugPattern.test(String(value || ''));
}

export function slugsForReport(report, hotspots = []) {
  const slugs = new Set();
  if (uuid.test(report?.incident_id || '')) slugs.add(String(report.incident_id).toLowerCase());
  const hotspot = bestHotspot({ place: report?.place, lat: report?.lat, lng: report?.lng }, hotspots);
  if (hotspot?.slug) slugs.add(hotspot.slug);
  return [...slugs];
}

export function slugsForNews(item, hotspots = []) {
  return hotspots.filter((hotspot) => newsMatches(item, hotspot)).map((hotspot) => hotspot.slug);
}

export async function loadAlertArea(db, slug) {
  if (!validAreaSlug(slug) || !db) return null;
  const hotspot = await db.prepare('SELECT slug, name FROM hotspots WHERE slug=? AND active = true').bind(slug).first();
  if (hotspot) return { slug: hotspot.slug, name: hotspot.name };
  if (!uuid.test(slug)) return null;
  const incident = await db.prepare("SELECT id, place FROM incidents WHERE id=? AND status!='hidden'").bind(slug).first();
  return incident ? { slug: String(incident.id).toLowerCase(), name: incident.place } : null;
}

async function telegram(token, method, body) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.ok) {
    const error = new Error(payload.description || 'Telegram alert failed');
    error.status = response.status;
    throw error;
  }
  return payload.result;
}

async function loadHotspots(db) {
  const { results } = await db.prepare('SELECT slug, name, landmark, lat, lng, aliases FROM hotspots WHERE active = true').all();
  return results.map((hotspot) => ({
    ...hotspot,
    aliases: Array.isArray(hotspot.aliases) ? hotspot.aliases : [],
  }));
}

async function sendToSubscribers(db, token, slugs, textFor) {
  if (!slugs.length) return;
  const placeholders = slugs.map(() => '?').join(',');
  const { results } = await db.prepare(`SELECT chat_id, area_slug, area_name, language
    FROM telegram_alerts WHERE area_slug IN (${placeholders})`).bind(...slugs).all();
  const seen = new Set();
  for (const row of results) {
    const chatId = String(row.chat_id);
    if (seen.has(chatId)) continue;
    seen.add(chatId);
    try {
      await telegram(token, 'sendMessage', {
        chat_id: chatId,
        text: textFor(row),
        link_preview_options: { is_disabled: false },
      });
    } catch (error) {
      if (error.status === 403) {
        await db.prepare('DELETE FROM telegram_alerts WHERE chat_id=?').bind(row.chat_id).run();
      } else {
        console.error('Telegram area alert failed', error?.message || error?.name);
      }
    }
  }
}

function reportAlert(report, row) {
  const heading = row.language === 'ms' ? `Makluman kawasan · ${row.area_name}` : `Area alert · ${row.area_name}`;
  return `${heading}\n\n${reportMessage(report, siteUrl())}`;
}

function newsAlert(item, row) {
  const heading = row.language === 'ms' ? `Makluman kawasan · ${row.area_name}` : `Area alert · ${row.area_name}`;
  return `${heading}\n\n${newsMessage(item)}`;
}

export async function publishAlerts(env) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !env?.DB) return;
  const db = env.DB;
  try {
    const hotspots = await loadHotspots(db);
    const { results } = await db.prepare(`SELECT id, incident_id, kind, place, lat, lng, depth, note, source, observed_at
      FROM observations
      WHERE status='accepted' AND alert_sent_at IS NULL
      ORDER BY observed_at, received_at LIMIT 4`).all();
    for (const report of results) {
      const claimed = await db.prepare('UPDATE observations SET alert_sent_at=? WHERE id=? AND alert_sent_at IS NULL').bind(Date.now(), report.id).run();
      if (!claimed.meta.changes) continue;
      try {
        await sendToSubscribers(db, token, slugsForReport(report, hotspots), (row) => reportAlert(report, row));
      } catch (error) {
        await db.prepare('UPDATE observations SET alert_sent_at=NULL WHERE id=?').bind(report.id).run();
        console.error('Telegram area report alert failed', error?.message || error?.name);
      }
    }
  } catch (error) {
    console.error('Telegram area report alerts unavailable', error?.name);
  }

  try {
    const hotspots = await loadHotspots(db);
    const { results } = await db.prepare(`SELECT id, source, source_url, title, summary, places, published_at
      FROM news_items WHERE alert_sent_at IS NULL ORDER BY published_at LIMIT 2`).all();
    for (const item of results) {
      const claimed = await db.prepare('UPDATE news_items SET alert_sent_at=? WHERE id=? AND alert_sent_at IS NULL').bind(Date.now(), item.id).run();
      if (!claimed.meta.changes) continue;
      try {
        await sendToSubscribers(db, token, slugsForNews(item, hotspots), (row) => newsAlert(item, row));
      } catch (error) {
        await db.prepare('UPDATE news_items SET alert_sent_at=NULL WHERE id=?').bind(item.id).run();
        console.error('Telegram area news alert failed', error?.message || error?.name);
      }
    }
  } catch (error) {
    console.error('Telegram area news alerts unavailable', error?.name);
  }
}
