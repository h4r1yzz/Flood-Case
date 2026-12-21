const sixHours = 6 * 60 * 60_000;
const pageSize = 3;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function formatTime(value, language) {
  return new Intl.DateTimeFormat(language === 'ms' ? 'ms-MY' : 'en-MY', {
    timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'medium', timeStyle: 'short',
  }).format(Number(value));
}

function depthName(depth, copy) {
  return {
    shallow: copy('Ankle-deep', 'Paras buku lali'),
    medium: copy('Knee-deep', 'Paras lutut'),
    deep: copy('Waist-deep', 'Paras pinggang'),
    unknown: copy('Depth unsure', 'Kedalaman tidak pasti'),
    mixed: copy('Depth varies', 'Kedalaman berbeza'),
  }[depth] || copy('Depth unsure', 'Kedalaman tidak pasti');
}

function sourceLabel(source, copy) {
  return {
    telegram: 'Telegram',
    web: copy('Website', 'Laman web'),
    whatsapp: 'WhatsApp',
    threads: 'Threads',
    partner: copy('Partner', 'Rakan kongsi'),
  }[source] || copy('Community', 'Komuniti');
}

function statusLabel(incident, copy, language, now) {
  const when = Number(incident.cleared_at ?? incident.observed_at);
  const recent = now - when <= sixHours;
  if (incident.status === 'cleared') return `${copy('Water receded', 'Air surut')} · ${formatTime(when, language)}`;
  if (recent) return `${copy('Flooded now', 'Banjir sekarang')} · ${formatTime(incident.observed_at, language)}`;
  return `${copy('Past report', 'Laporan lepas')} · ${formatTime(incident.observed_at, language)}`;
}

function summary(incident, copy) {
  const note = String(incident.note || '').trim();
  if (note) return note;
  const count = Number(incident.report_count || 0);
  const countText = copy(`${count} ${count === 1 ? 'report' : 'reports'}`, `${count} laporan`);
  const depth = incident.status === 'cleared' ? copy('Water receded', 'Air surut') : depthName(incident.depth, copy);
  const source = incident.source ? sourceLabel(incident.source, copy) : '';
  return [countText, depth, source].filter(Boolean).join(' · ');
}

function siteUrl(website, path) {
  return new URL(path, website).href;
}

function cardButtons(incident, copy, website, details = true) {
  return {
    inline_keyboard: [
      [
        ...(details ? [{ text: copy('Details', 'Butiran'), callback_data: `hs:detail:${incident.id}` }] : []),
        { text: copy('See on map', 'Lihat pada peta'), url: siteUrl(website, `/?incident=${encodeURIComponent(incident.id)}`) },
      ],
    ],
  };
}

function navigation(copy, website, extra = []) {
  return {
    inline_keyboard: [
      ...extra,
      [
        { text: copy('Hotspots', 'Kawasan tumpuan'), callback_data: 'hs:list:0' },
        { text: copy('Live map', 'Peta langsung'), url: siteUrl(website, '/map?view=history') },
      ],
      [{ text: copy('+ Report flood', '+ Lapor banjir'), callback_data: 'hs:report' }],
    ],
  };
}

async function sendCard({ telegram, sendPhoto, chatId, incident, copy, language, website, now, loadPhoto, text, details = true }) {
  const caption = text ?? [
    `<b>${escapeHtml(statusLabel(incident, copy, language, now))}</b>`,
    `<b>${escapeHtml(incident.place)}</b>`,
    `${Number(incident.report_count || 0)} ${copy(Number(incident.report_count) === 1 ? 'report' : 'reports', 'laporan')}`,
    escapeHtml(summary(incident, copy)),
  ].join('\n');
  const reply_markup = cardButtons(incident, copy, website, details);
  if (incident.photo_id && loadPhoto && sendPhoto) {
    try {
      const image = await loadPhoto(incident.photo_id);
      if (image) {
        await sendPhoto({ chat_id: chatId, photo: image, caption, parse_mode: 'HTML', reply_markup });
        return;
      }
    } catch {
      // Fall back to a text card when the photo cannot be loaded or sent.
    }
  }
  await telegram('sendMessage', { chat_id: chatId, text: caption, parse_mode: 'HTML', reply_markup });
}

export async function sendHotspotList({ telegram, sendPhoto, chatId, copy, language, website, now, loadHotspots, loadPhoto, page = 0 }) {
  let incidents = [];
  try {
    incidents = (await loadHotspots()).filter((incident) => Number(incident.report_count || 0) > 0)
      .sort((a, b) => Number(b.cleared_at ?? b.observed_at) - Number(a.cleared_at ?? a.observed_at));
  } catch {
    await telegram('sendMessage', {
      chat_id: chatId,
      text: copy('Flood information is temporarily unavailable. You can still report a flood.', 'Maklumat banjir tidak tersedia buat sementara waktu. Anda masih boleh melaporkan banjir.'),
      reply_markup: navigation(copy, website),
    });
    return;
  }

  const pages = Math.max(1, Math.ceil(incidents.length / pageSize));
  const current = Math.min(Math.max(0, page), pages - 1);
  const visible = incidents.slice(current * pageSize, current * pageSize + pageSize);

  await telegram('sendMessage', {
    chat_id: chatId,
    text: incidents.length
      ? `<b>${copy('Latest flood reports', 'Laporan banjir terkini')}</b>\n${copy(`${incidents.length} locations with community reports.`, `${incidents.length} lokasi dengan laporan komuniti.`)}`
      : copy('No community reports are stored yet.', 'Belum ada laporan komuniti disimpan.'),
    parse_mode: 'HTML',
  });

  for (const incident of visible) {
    await sendCard({ telegram, sendPhoto, chatId, incident, copy, language, website, now, loadPhoto });
  }

  const paging = [];
  if (current > 0) paging.push({ text: copy('Previous', 'Sebelumnya'), callback_data: `hs:list:${current - 1}` });
  if (current + 1 < pages) paging.push({ text: copy('More hotspots', 'Lagi kawasan tumpuan'), callback_data: `hs:list:${current + 1}` });
  await telegram('sendMessage', {
    chat_id: chatId,
    text: incidents.length
      ? copy(`Showing ${current * pageSize + 1}–${current * pageSize + visible.length} of ${incidents.length}.`, `Memaparkan ${current * pageSize + 1}–${current * pageSize + visible.length} daripada ${incidents.length}.`)
      : copy('Share a flood report if you see flooding.', 'Kongsi laporan banjir jika anda melihat banjir.'),
    reply_markup: navigation(copy, website, paging.length ? [paging] : []),
  });
}

export async function sendHotspotDetail({ telegram, sendPhoto, chatId, copy, language, website, now, loadHotspot, loadPhoto, id }) {
  let incident = null;
  try {
    incident = await loadHotspot(id);
  } catch {
    incident = null;
  }
  if (!incident || Number(incident.report_count || 0) <= 0) {
    await telegram('sendMessage', {
      chat_id: chatId,
      text: copy('Hotspot unavailable.', 'Kawasan tumpuan tidak tersedia.'),
      reply_markup: navigation(copy, website),
    });
    return;
  }

  const observations = [...(incident.observations || [])].sort((a, b) => Number(b.observed_at) - Number(a.observed_at));
  const lines = [
    `<b>${escapeHtml(statusLabel(incident, copy, language, now))}</b>`,
    `<b>${escapeHtml(incident.place)}</b>`,
    `${observations.length} ${copy(observations.length === 1 ? 'report' : 'reports', 'laporan')}`,
    '',
    `<b>${copy('Reports · newest first', 'Laporan · terbaharu dahulu')}</b>`,
  ];
  for (const item of observations.slice(0, 8)) {
    const depth = item.kind === 'clear' ? copy('Water receded', 'Air surut') : depthName(item.depth, copy);
    const note = String(item.note || '').trim();
    lines.push('', `${escapeHtml(formatTime(item.observed_at, language))} · ${copy('via', 'melalui')} ${escapeHtml(sourceLabel(item.source, copy))}`);
    lines.push(escapeHtml(depth));
    if (note) lines.push(escapeHtml(note));
    if (!item.photo_id) lines.push(copy('No photo was attached to this report.', 'Tiada foto dilampirkan pada laporan ini.'));
  }

  await sendCard({
    telegram, sendPhoto, chatId, incident, copy, language, website, now, loadPhoto,
    text: lines.join('\n').slice(0, 1000),
    details: false,
  });

  for (const item of observations.slice(0, 8)) {
    if (!item.photo_id || item.photo_id === incident.photo_id || !loadPhoto || !sendPhoto) continue;
    try {
      const image = await loadPhoto(item.photo_id);
      if (image) {
        await sendPhoto({
          chat_id: chatId,
          photo: image,
          caption: `${escapeHtml(formatTime(item.observed_at, language))} · ${escapeHtml(item.kind === 'clear' ? copy('Water receded', 'Air surut') : depthName(item.depth, copy))}`,
          parse_mode: 'HTML',
        });
      }
    } catch {
      // Keep the detail text even if an additional photo cannot be sent.
    }
  }

  await telegram('sendMessage', {
    chat_id: chatId,
    text: copy('Choose what to do next.', 'Pilih tindakan seterusnya.'),
    reply_markup: navigation(copy, website),
  });
}
