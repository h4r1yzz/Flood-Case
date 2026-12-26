import { randomBytes, randomUUID } from 'node:crypto';
import { isMalaysiaLocation } from '../public/malaysia.mjs';
import { searchGazetteer } from './gazetteer.mjs';
import { placeName } from './place-name.mjs';
import { sendHotspotDetail, sendHotspotList } from './telegram-hotspots.mjs';

const depthChoices = { 1: 'shallow', 2: 'medium', 3: 'deep', shallow: 'shallow', medium: 'medium', deep: 'deep', unknown: 'unknown' };
const removeKeyboard = { remove_keyboard: true };

function typedLocation(text) {
  const match = text?.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  return match ? { latitude: Number(match[1]), longitude: Number(match[2]) } : null;
}

function button(draft, action, text) {
  return { text, callback_data: `${draft.submissionId}:${action}` };
}

function messageTime(message, now) {
  const sent = Number(message?.date) * 1000;
  return Number.isSafeInteger(sent) && sent > 0 ? Math.min(sent, now) : now;
}

function depthFromText(text) {
  const value = String(text || '').toLowerCase();
  if (/paras\s*pinggang|waist|≥\s*50|>=\s*50/.test(value)) return 'deep';
  if (/paras\s*lutut|knee|15\s*[–-]\s*49/.test(value)) return 'medium';
  if (/paras\s*buku\s*lali|buku lali|ankle|<\s*15/.test(value)) return 'shallow';
  return '';
}

function placeQuery(text) {
  return String(text || '')
    .replace(/paras\s*(buku\s*lali|lutut|pinggang)/gi, ' ')
    .replace(/\b(ankle|knee|waist)(-|\s)?deep\b/gi, ' ')
    .replace(/[<>≥=]?\s*\d+\s*(cm|–|-)\s*\d*\s*cm?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function photoId(message) {
  const images = message?.photo ?? [];
  return images.filter((image) => !image.file_size || image.file_size <= 3 * 1024 * 1024).at(-1)?.file_id || '';
}

export async function processTelegram(update, deps) {
  const { telegram, sendPhoto, store, submit, photo, website, now = Date.now, loadHotspots, loadHotspot, loadPhoto, loadDepthGuide, loadAlertArea } = deps;
  const message = update.message;
  const callback = update.callback_query;
  const chat = (message ?? callback?.message)?.chat;
  if (chat?.type !== 'private' || !Number.isSafeInteger(chat.id)) return;
  const draft = await store.get(chat.id, now());
  const save = (value) => store.save(chat.id, value, now());
  const send = (text, reply_markup) => telegram('sendMessage', { chat_id: chat.id, text, reply_markup });
  const inline = (rows) => ({ inline_keyboard: rows });
  const command = message?.text?.match(/^\/(start|report|cancel|map|language|hotspots|alerts|stop)(?:@\w+)?(?:\s|$)/)?.[1];
  const startPayload = command === 'start' ? message.text.trim().split(/\s+/)[1] : '';
  const notifySlug = startPayload?.match(/^notify_([a-z0-9-]{1,57})$/)?.[1] || '';
  const showHotspots = async (page = 0) => {
    if (!loadHotspots) return send(copy('Malaysia flood map', 'Peta banjir Malaysia'), mapLink);
    return sendHotspotList({ telegram, sendPhoto, chatId: chat.id, copy, language, website, now: now(), loadHotspots, loadPhoto, page });
  };
  const languageChoice = callback?.data?.match(/^language:(en|ms)$/)?.[1];
  const preferred = await store.getLanguage(chat.id);
  const language = languageChoice ?? preferred ?? 'en';
  const copy = (english, malay) => language === 'ms' ? malay : english;
  const locationKeyboard = { keyboard: [[{ text: copy('Share my location', 'Kongsi lokasi saya'), request_location: true }]], resize_keyboard: true, one_time_keyboard: true };
  const mapLink = inline([[{ text: copy('Open map', 'Buka peta'), url: website }]]);
  const chooseLanguage = () => send('Choose a language.\nPilih bahasa.', inline([[{ text: 'English', callback_data: 'language:en' }, { text: 'Bahasa Melayu (Malaysia)', callback_data: 'language:ms' }]]));
  const placePrompt = copy(
    'Send your location, or type the place name. A photo and a short caption are optional.',
    'Hantar lokasi anda, atau taip nama tempat. Gambar dan kapsyen ringkas adalah pilihan.',
  );

  const askPlace = async (next) => {
    await send(placePrompt, locationKeyboard);
    await save({ ...next, step: 'location', matches: [] });
  };

  const startReport = async () => {
    await askPlace({
      submissionId: randomUUID(),
      attachmentKey: randomBytes(32).toString('hex'),
      observedAt: 0,
      fileId: '',
      note: '',
      depth: '',
    });
  };

  const askDepth = async (next) => {
    const question = copy(
      'Which picture looks like the water?\n1 · Ankle-deep · under 15 cm\n2 · Knee-deep · 15 to 49 cm\n3 · Waist-deep · 50 cm or more',
      'Air macam gambar mana?\n1 · Paras buku lali · bawah 15 cm\n2 · Paras lutut · 15 hingga 49 cm\n3 · Paras pinggang · 50 cm atau lebih',
    );
    const markup = inline([
      [button(next, '1', '1'), button(next, '2', '2'), button(next, '3', '3')],
      [button(next, 'padam', copy('Delete', 'Padam'))],
    ]);
    let guide = null;
    try { guide = loadDepthGuide ? await loadDepthGuide() : null; } catch { guide = null; }
    if (guide && sendPhoto) {
      await sendPhoto({ chat_id: chat.id, photo: guide, caption: question, reply_markup: markup, filename: 'depth-guide.png', type: 'image/png' });
    } else {
      await send(question, markup);
    }
    await save({ ...next, step: 'depth' });
  };

  const publish = async (next) => {
    const observedAt = next.observedAt || now();
    const receipt = next.receipt ?? await submit({
      lat: next.lat, lng: next.lng, place: next.place, depth: next.depth || 'unknown', observedAt,
      submissionId: next.submissionId, attachmentKey: next.attachmentKey, note: next.note || '',
      kind: 'flood', method: 'pin', source: 'telegram', photoExpected: Boolean(next.fileId),
    });
    await save({ ...next, receipt, step: 'done' });
    let photoFailed = false;
    if (next.fileId) {
      try { await photo(next.fileId, receipt, next.attachmentKey, true); }
      catch { photoFailed = true; }
    }
    await send(`${copy('Report published. It is now on the map.', 'Laporan sudah masuk peta. Terima kasih.')}${photoFailed ? `\n\n${copy('The report was saved. The photo could not be attached.', 'Laporan sudah disimpan. Gambar tidak dapat dilampirkan.')}` : ''}`, { inline_keyboard: mapLink.inline_keyboard });
  };

  const acceptLocation = async (next, lat, lng, place) => {
    const ready = { ...next, lat, lng, place, observedAt: next.observedAt || messageTime(message, now()) };
    await send(`${copy('Location received', 'Lokasi diterima')}: ${place}`, removeKeyboard);
    if (ready.depth) return publish(ready);
    return askDepth(ready);
  };

  const stopButton = (slug, name) => inline([[{
    text: copy(`Stop alerts for ${name}`, `Henti makluman untuk ${name}`),
    callback_data: `as:${slug}`,
  }]]);

  const confirmNotify = async (area) => {
    if (!store.subscribe) return send(copy('Area alerts are unavailable right now.', 'Makluman kawasan tidak tersedia sekarang.'));
    await store.subscribe(chat.id, area.slug, area.name, language);
    await store.delete(chat.id);
    return send(copy(
      `Alerts are on for ${area.name}. You will get a private Telegram message when a new report or official news appears for this area.\n\nSend /alerts to see your areas, or /stop to turn them all off.`,
      `Makluman dihidupkan untuk ${area.name}. Anda akan menerima mesej Telegram peribadi apabila laporan baharu atau berita rasmi muncul untuk kawasan ini.\n\nTaip /alerts untuk lihat kawasan anda, atau /stop untuk hentikan semua.`,
    ), stopButton(area.slug, area.name));
  };

  const beginNotify = async (slug) => {
    if (!loadAlertArea) return send(copy('Area alerts are unavailable right now.', 'Makluman kawasan tidak tersedia sekarang.'));
    const area = await loadAlertArea(slug);
    if (!area) return send(copy('That area is unavailable. Open Notify me from a hotspot page.', 'Kawasan itu tidak tersedia. Buka Maklumkan saya dari halaman kawasan tumpuan.'));
    if (!preferred) {
      await save({ step: 'notify', slug: area.slug, name: area.name });
      return chooseLanguage();
    }
    return confirmNotify(area);
  };

  const listAlerts = async () => {
    if (!store.listAlerts) return send(copy('Area alerts are unavailable right now.', 'Makluman kawasan tidak tersedia sekarang.'));
    const rows = await store.listAlerts(chat.id);
    if (!rows.length) return send(copy('You have no area alerts. Open Notify me on a hotspot page.', 'Anda tiada makluman kawasan. Buka Maklumkan saya pada halaman kawasan tumpuan.'));
    const lines = [copy('Your area alerts:', 'Makluman kawasan anda:'), ...rows.map((row) => `• ${row.area_name}`)];
    return send(lines.join('\n'), inline(rows.map((row) => [{
      text: copy(`Stop ${row.area_name}`, `Henti ${row.area_name}`),
      callback_data: `as:${row.area_slug}`,
    }])));
  };

  const rememberReport = (current) => {
    const text = String(message?.caption || message?.text || '').trim();
    const fileId = photoId(message) || current.fileId || '';
    const depth = depthFromText(text) || current.depth || '';
    const note = text && !typedLocation(text) ? text.slice(0, 300) : (current.note || '');
    return { ...current, fileId, depth, note, observedAt: messageTime(message, now()) };
  };

  if (languageChoice) {
    await telegram('answerCallbackQuery', { callback_query_id: callback.id });
    await store.setLanguage(chat.id, languageChoice);
    if (draft?.step === 'notify') return confirmNotify({ slug: draft.slug, name: draft.name });
    if (!draft || draft.step === 'done') return showHotspots();
    if (draft.step === 'location') return askPlace(draft);
    if (draft.step === 'depth') return askDepth(draft);
    return send(copy('Language set to English. You can continue your report.', 'Bahasa Melayu dipilih. Anda boleh teruskan laporan.'));
  }
  if (command === 'language') return chooseLanguage();
  if (command === 'map') return send(copy('Malaysia flood map', 'Peta banjir Malaysia'), mapLink);
  if (command === 'hotspots') return preferred || languageChoice ? showHotspots() : chooseLanguage();
  if (command === 'alerts') return preferred ? listAlerts() : chooseLanguage();
  if (command === 'stop') {
    if (!store.clearAlerts) return send(copy('Area alerts are unavailable right now.', 'Makluman kawasan tidak tersedia sekarang.'));
    await store.clearAlerts(chat.id);
    return send(copy('Area alerts are off. Open Notify me on a hotspot page to turn one back on.', 'Makluman kawasan dimatikan. Buka Maklumkan saya pada halaman kawasan tumpuan untuk hidupkan semula.'));
  }
  const alertAction = callback?.data?.match(/^as:([a-z0-9-]{1,57})$/);
  if (alertAction) {
    await telegram('answerCallbackQuery', { callback_query_id: callback.id });
    if (store.unsubscribe) await store.unsubscribe(chat.id, alertAction[1]);
    return send(copy('Alerts stopped for that area.', 'Makluman untuk kawasan itu dihentikan.'));
  }
  const hotspotAction = callback?.data?.match(/^hs:(list|detail|report)(?::(.+))?$/);
  if (hotspotAction) {
    await telegram('answerCallbackQuery', { callback_query_id: callback.id });
    if (hotspotAction[1] === 'report') return startReport();
    if (hotspotAction[1] === 'list') return showHotspots(Number(hotspotAction[2]) || 0);
    if (!loadHotspot) return showHotspots();
    return sendHotspotDetail({ telegram, sendPhoto, chatId: chat.id, copy, language, website, now: now(), loadHotspot, loadPhoto, id: hotspotAction[2] });
  }
  if (command === 'cancel') {
    await store.delete(chat.id);
    return send(copy('Draft cancelled. Send /report to start again.', 'Draf dibatalkan. Taip /report untuk mula semula.'), removeKeyboard);
  }
  if (command === 'report' || (command === 'start' && startPayload === 'report')) {
    return preferred ? startReport() : chooseLanguage();
  }
  if (command === 'start' && notifySlug) return beginNotify(notifySlug);
  if (command === 'start') {
    return preferred ? showHotspots() : chooseLanguage();
  }
  if (draft?.step === 'notify') return preferred ? confirmNotify({ slug: draft.slug, name: draft.name }) : chooseLanguage();

  let action = '';
  if (callback) {
    const [id, value] = String(callback.data ?? '').split(':');
    const matches = draft?.submissionId === id;
    await telegram('answerCallbackQuery', { callback_query_id: callback.id, ...(matches ? {} : { text: copy('This draft has expired. Send /report.', 'Draf ini sudah luput. Taip /report.') }) });
    if (!matches) return;
    action = value;
  }
  if (!draft) return preferred ? send(copy('Send /report to start a flood report.', 'Taip /report untuk melaporkan banjir.')) : chooseLanguage();

  if (action === 'padam' || action === 'cancel') {
    await store.delete(chat.id);
    return send(copy('Report cancelled. Send /report to start again.', 'Laporan dibatalkan. Taip /report untuk mula semula.'), removeKeyboard);
  }

  if (draft.step === 'location' || draft.step === 'depth' || ['time', 'photo', 'note', 'review'].includes(draft.step)) {
    const next = message ? rememberReport(draft) : draft;
    if (draft.step === 'depth' || (draft.depth && draft.lat != null)) {
      const chosen = depthChoices[action] || next.depth;
      if (chosen && next.lat != null && next.lng != null) return publish({ ...next, depth: chosen });
      if (draft.step === 'depth') {
        if (message?.photo?.length && !photoId(message)) return send(copy('The photo is too large. Send a smaller photo, or tap 1, 2 or 3.', 'Saiz gambar terlalu besar. Hantar gambar yang lebih kecil, atau tekan 1, 2 atau 3.'));
        if (message) await save(next);
        return askDepth(next);
      }
    }

    const resultMatch = action?.match(/^r(\d+)$/);
    const match = resultMatch ? draft.matches?.[Number(resultMatch[1])] : null;
    if (match) return acceptLocation(next, match.lat, match.lng, match.name);

    const location = message?.location ?? message?.venue?.location ?? typedLocation(message?.text);
    if (location) {
      const { latitude: lat, longitude: lng } = location;
      if (!isMalaysiaLocation(lat, lng)) {
        return send(copy('This pin is outside Malaysia. Send a different pin.', 'Pin ini di luar Malaysia. Sila hantar pin lain.'), locationKeyboard);
      }
      const venue = String(message.venue?.title ?? '').trim().slice(0, 100);
      return acceptLocation(next, lat, lng, venue || await placeName(lat, lng, language));
    }

    if (message?.photo?.length && !photoId(message)) {
      return send(copy('The photo is too large. Send a smaller photo, or continue with the place.', 'Saiz gambar terlalu besar. Hantar gambar yang lebih kecil, atau teruskan dengan tempat itu.'), locationKeyboard);
    }

    const query = placeQuery(message?.text || '');
    if (query && !message?.photo?.length) {
      const matches = await searchGazetteer(query, { limit: 8 });
      if (!matches.length) return send(copy('No matching place. Type another name, or share your location.', 'Tiada tempat sepadan. Taip nama lain, atau kongsi lokasi anda.'), locationKeyboard);
      if (matches.length === 1) return acceptLocation(next, matches[0].lat, matches[0].lng, matches[0].name);
      await save({ ...next, matches, step: 'location' });
      await send(copy('Choose a place', 'Pilih tempat'), inline(matches.map((item, index) => [button(next, `r${index}`, item.name)])));
      return;
    }

    if (message?.photo?.length || message?.caption) {
      await save({ ...next, step: 'location' });
      return send(copy('Photo saved. Now send your location, or type the place name.', 'Gambar disimpan. Sekarang hantar lokasi anda, atau taip nama tempat.'), locationKeyboard);
    }
  }

  return send(copy('Send your location, type the place name, or send /cancel.', 'Hantar lokasi anda, taip nama tempat, atau taip /cancel.'), locationKeyboard);
}
