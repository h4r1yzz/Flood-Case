const depths = {
  shallow: 'Ankle-deep · under 15 cm',
  medium: 'Knee-deep · 15 to 49 cm',
  deep: 'Waist-deep · 50 cm or more',
  unknown: 'Depth unsure',
};
const sources = {
  telegram: 'Telegram',
  web: 'Website',
  whatsapp: 'WhatsApp',
  threads: 'Threads',
  partner: 'Partner',
};
const photoWait = 90_000;

function channelName() {
  const value = String(process.env.TELEGRAM_CHANNEL || '@BanjirDiMalaysia').trim();
  return value.startsWith('@') || /^-?\d+$/.test(value) ? value : `@${value}`;
}

function siteUrl() {
  const configured = String(process.env.BANJIR_MAP_URL || process.env.BANJIR_SITE_URL || '').replace(/\/$/, '');
  if (!configured || /localhost|127\.0\.0\.1/.test(configured)) return 'https://flood-case.vercel.app';
  return configured;
}

function when(value) {
  return new Intl.DateTimeFormat('en-MY', {
    timeZone: 'Asia/Kuala_Lumpur',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(Number(value)));
}

function clip(text, limit) {
  const value = String(text || '').trim();
  return value.length <= limit ? value : `${value.slice(0, limit - 1)}…`;
}

export function reportMessage(report, website = siteUrl()) {
  const place = String(report.place || 'Malaysia').trim() || 'Malaysia';
  const lines = report.kind === 'clear'
    ? ['Water receded', place]
    : ['Flood report', place, depths[report.depth] || depths.unknown];
  if (report.note) lines.push(clip(report.note, 280));
  lines.push(`${when(report.observed_at)} · via ${sources[report.source] || 'Community'}`);
  if (report.incident_id) lines.push(`${website}/hotspots/${report.incident_id}`);
  return lines.join('\n');
}

export function newsMessage(item) {
  const lines = ['Official news', item.title];
  if (item.places) lines.push(item.places);
  if (item.summary) lines.push(clip(item.summary, 420));
  lines.push(`${item.source} · ${when(item.published_at)}`);
  if (item.source_url) lines.push(item.source_url);
  return lines.join('\n');
}

async function telegram(token, method, body) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.ok) throw new Error(payload.description || 'Telegram channel post failed');
  return payload.result;
}

async function sendPhoto(token, chatId, photo, caption) {
  const form = new FormData();
  form.set('chat_id', chatId);
  form.set('photo', photo instanceof Uint8Array || Buffer.isBuffer(photo)
    ? new Blob([photo], { type: 'image/jpeg' })
    : photo, 'flood-report.jpg');
  form.set('caption', clip(caption, 1024));
  const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(12000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.ok) throw new Error(payload.description || 'Telegram channel photo failed');
  return payload.result;
}

async function loadPhoto(bucket, id) {
  if (!bucket || !id) return null;
  const image = await bucket.get(`publishable-${id}`);
  if (!image) return null;
  return new Uint8Array(await new Response(image.body).arrayBuffer());
}

async function postReport(env, report) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = channelName();
  const text = reportMessage(report);
  const photo = report.photo === 2 ? await loadPhoto(env.BUCKET, report.id) : null;
  if (photo) return sendPhoto(token, chatId, photo, text);
  return telegram(token, 'sendMessage', { chat_id: chatId, text, link_preview_options: { is_disabled: false } });
}

async function postNews(item) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = channelName();
  const text = newsMessage(item);
  if (item.image_url) {
    try {
      return await telegram(token, 'sendPhoto', { chat_id: chatId, photo: item.image_url, caption: clip(text, 1024) });
    } catch { /* Fall back to the article text if Telegram cannot fetch the image. */ }
  }
  return telegram(token, 'sendMessage', { chat_id: chatId, text });
}

export async function publishChannel(env) {
  if (!process.env.TELEGRAM_BOT_TOKEN || !env?.DB) return;
  const now = Date.now();
  try {
    const { results } = await env.DB.prepare(`SELECT id, incident_id, kind, place, depth, note, source, observed_at, received_at, photo, photo_expected
      FROM observations
      WHERE status='accepted' AND channel_posted_at IS NULL
        AND (photo_expected=0 OR photo=2 OR received_at<=?)
      ORDER BY observed_at, received_at LIMIT 4`).bind(now - photoWait).all();
    for (const report of results) {
      const claimed = await env.DB.prepare('UPDATE observations SET channel_posted_at=? WHERE id=? AND channel_posted_at IS NULL').bind(now, report.id).run();
      if (!claimed.meta.changes) continue;
      try {
        await postReport(env, report);
        await new Promise((resolve) => setTimeout(resolve, 1200));
      } catch (error) {
        await env.DB.prepare('UPDATE observations SET channel_posted_at=NULL WHERE id=?').bind(report.id).run();
        console.error('Telegram channel report failed', error?.message || error?.name);
      }
    }
  } catch (error) {
    console.error('Telegram channel reports unavailable', error?.name);
  }

  try {
    const { results } = await env.DB.prepare(`SELECT id, source, source_url, title, summary, places, published_at, image_url
      FROM news_items WHERE channel_posted_at IS NULL ORDER BY published_at LIMIT 2`).all();
    for (const item of results) {
      const claimed = await env.DB.prepare('UPDATE news_items SET channel_posted_at=? WHERE id=? AND channel_posted_at IS NULL').bind(now, item.id).run();
      if (!claimed.meta.changes) continue;
      try { await postNews(item); }
      catch (error) {
        await env.DB.prepare('UPDATE news_items SET channel_posted_at=NULL WHERE id=?').bind(item.id).run();
        console.error('Telegram channel news failed', error?.message || error?.name);
      }
    }
  } catch (error) {
    console.error('Telegram channel news unavailable', error?.name);
  }
}
