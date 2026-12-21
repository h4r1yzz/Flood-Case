import { randomBytes, randomUUID } from 'node:crypto';
import { isMalaysiaLocation } from '../public/malaysia.mjs';
import { districtsIn, searchGazetteer, states } from './gazetteer.mjs';
import { placeName } from './place-name.mjs';
import { sendHotspotDetail, sendHotspotList } from './telegram-hotspots.mjs';

const depthLabels = { shallow: '< 15 cm', medium: '15–49 cm', deep: '≥ 50 cm' };
const timeOptions = { now: 0, fifteen: 15, hour: 60 };
const pageSize = 8;
const removeKeyboard = { remove_keyboard: true };
const own = (obj, key) => Object.hasOwn(obj, key);

function typedLocation(text) {
  const match = text?.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  return match ? { latitude: Number(match[1]), longitude: Number(match[2]) } : null;
}

function button(draft, action, text) {
  return { text, callback_data: `${draft.submissionId}:${action}` };
}

export async function processTelegram(update, deps) {
  const { telegram, sendPhoto, store, submit, photo, website, photos = true, now = Date.now, loadHotspots, loadHotspot, loadPhoto } = deps;
  const message = update.message;
  const callback = update.callback_query;
  const chat = (message ?? callback?.message)?.chat;
  if (chat?.type !== 'private' || !Number.isSafeInteger(chat.id)) return;
  const draft = await store.get(chat.id, now());
  const save = (value) => store.save(chat.id, value, now());
  const send = (text, reply_markup) => telegram('sendMessage', { chat_id: chat.id, text, reply_markup });
  const inline = (rows) => ({ inline_keyboard: rows });
  const command = message?.text?.match(/^\/(start|report|cancel|map|language|hotspots)(?:@\w+)?(?:\s|$)/)?.[1];
  const startPayload = command === 'start' ? message.text.trim().split(/\s+/)[1] : '';
  const showHotspots = async (page = 0) => {
    if (!loadHotspots) return send(copy('Malaysia flood map', 'Peta banjir Malaysia'), mapLink);
    return sendHotspotList({ telegram, sendPhoto, chatId: chat.id, copy, language, website, now: now(), loadHotspots, loadPhoto, page });
  };
  const languageChoice = callback?.data?.match(/^language:(en|ms)$/)?.[1];
  const preferred = await store.getLanguage(chat.id);
  const language = languageChoice ?? preferred ?? 'en';
  const copy = (english, malay) => language === 'ms' ? malay : english;
  const depths = { ...depthLabels, unknown: copy('Unsure', 'Tak pasti') };
  const originPrompt = copy('Choose a state, then a district, then type a place name. You can also send a pin, share your location, or enter latitude and longitude.', 'Pilih negeri, kemudian daerah, kemudian taip nama tempat. Anda juga boleh hantar pin, kongsi lokasi, atau masukkan latitud dan longitud.');
  const locationKeyboard = { keyboard: [[{ text: copy('Share my location', 'Kongsi lokasi saya'), request_location: true }]], resize_keyboard: true, one_time_keyboard: true };
  const mapLink = inline([[{ text: copy('Open map', 'Buka peta'), url: website }]]);
  const chooseLanguage = () => send('Choose a language.\nPilih bahasa.', inline([[{ text: 'English', callback_data: 'language:en' }, { text: 'Bahasa Melayu (Malaysia)', callback_data: 'language:ms' }]]));
  const pagedButtons = (draft, items, prefix, page = 0) => {
    const start = page * pageSize;
    const rows = [];
    for (let index = start; index < Math.min(start + pageSize, items.length); index += 2) {
      rows.push(items.slice(index, index + 2).map((item, offset) => button(draft, `${prefix}${index + offset}`, item.name)));
    }
    const nav = [];
    if (page > 0) nav.push(button(draft, `g${page - 1}`, copy('Previous', 'Sebelumnya')));
    if (start + pageSize < items.length) nav.push(button(draft, `g${page + 1}`, copy('More', 'Lagi')));
    if (draft.pick !== 'state') nav.push(button(draft, 'back', copy('Back', 'Kembali')));
    if (nav.length) rows.push(nav);
    return inline(rows);
  };
  const askStates = async (draft, page = 0) => {
    await send(originPrompt, locationKeyboard);
    await send(copy('Choose a state', 'Pilih negeri'), pagedButtons({ ...draft, pick: 'state' }, states, 's', page));
    await save({ ...draft, step: 'location', pick: 'state', page, state: '', district: '', matches: [] });
  };
  const askDistricts = async (draft, page = 0) => {
    const items = districtsIn(draft.state);
    if (!items.length) return askSearch({ ...draft, district: '' });
    await send(`${copy('Choose a district in', 'Pilih daerah di')} ${draft.state}`, pagedButtons({ ...draft, pick: 'district' }, items, 'd', page));
    await save({ ...draft, step: 'location', pick: 'district', page, district: '', matches: [] });
  };
  const askSearch = async (draft) => {
    const area = draft.district || draft.state;
    await send(copy(`Type a place name in ${area}, or use ${area}.`, `Taip nama tempat di ${area}, atau guna ${area}.`), inline([[button(draft, 'use', copy(`Use ${area}`, `Guna ${area}`))], [button(draft, 'back', copy('Back', 'Kembali'))]]));
    await save({ ...draft, step: 'location', pick: 'search', matches: [] });
  };
  const startReport = async () => {
    await askStates({ submissionId: randomUUID(), attachmentKey: randomBytes(32).toString('hex') });
  };
  const acceptLocation = async (draft, lat, lng, place) => {
    await send(`${copy('Location received', 'Lokasi diterima')}: ${place}`, removeKeyboard);
    await send(copy('How deep was the floodwater?', 'Berapa dalam air banjir ketika itu?'), inline(Object.entries(depths).map(([key, label]) => [button(draft, key, label)])));
    await save({ ...draft, lat, lng, place, step: 'depth' });
  };

  async function reviewReport(draft, fileId) {
    const time = new Intl.DateTimeFormat(copy('en-MY', 'ms-MY'), { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'short', timeStyle: 'short' }).format(draft.observedAt);
    await send(`${copy('Review your report', 'Semak laporan anda')}\n${copy('Location', 'Lokasi')} ${draft.place || `${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)}`}\n${copy('Depth', 'Kedalaman')} ${depths[draft.depth]}\n${copy('Observation time', 'Masa kejadian')} ${time} MYT${draft.note ? `\n${copy('Note', 'Nota')} ${draft.note}` : ''}${fileId ? `\n${copy('Photo attached', 'Gambar dilampirkan')}` : ''}`, inline([[button(draft, 'submit', copy('Submit report', 'Hantar laporan'))]]));
    await save({ ...draft, fileId, step: 'review' });
  }

  async function askNote(draft, fileId) {
    await send(copy('Add a short note if you can, such as the nearest junction or whether cars can pass. Or continue without a note.', 'Jika boleh, tambah nota ringkas seperti persimpangan terdekat atau sama ada kereta boleh lalu. Atau teruskan tanpa nota.'), inline([[button(draft, 'skipnote', copy('Continue without a note', 'Teruskan tanpa nota'))]]));
    await save({ ...draft, fileId, step: 'note' });
  }

  if (languageChoice) {
    await telegram('answerCallbackQuery', { callback_query_id: callback.id });
    await store.setLanguage(chat.id, languageChoice);
    if (!draft || draft.step === 'done') return showHotspots();
    if (draft.step === 'location') {
      if (draft.pick === 'district') return askDistricts(draft, draft.page ?? 0);
      if (draft.pick === 'search') return askSearch(draft);
      return askStates(draft, draft.page ?? 0);
    }
    return send(copy('Language set to English. You can continue your report.', 'Bahasa Melayu dipilih. Anda boleh teruskan laporan.'));
  }
  if (command === 'language') return chooseLanguage();
  if (command === 'map') return send(copy('Malaysia flood map', 'Peta banjir Malaysia'), mapLink);
  if (command === 'hotspots') return preferred || languageChoice ? showHotspots() : chooseLanguage();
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
  if (command === 'start') {
    return preferred ? showHotspots() : chooseLanguage();
  }

  let action = message?.text?.match(/^\/(shallow|medium|deep|unknown|now|fifteen|hour|skip|submit)(?:@\w+)?$/)?.[1];
  if (callback) {
    const [id, value] = String(callback.data ?? '').split(':');
    const matches = draft?.submissionId === id;
    await telegram('answerCallbackQuery', { callback_query_id: callback.id, ...(matches ? {} : { text: copy('This draft has expired. Send /report.', 'Draf ini sudah luput. Taip /report.') }) });
    if (!matches) return;
    action = value;
  }
  if (!draft) return preferred ? send(copy('Send /report to start a flood report.', 'Taip /report untuk melaporkan banjir.')) : chooseLanguage();

  if (draft.step === 'location') {
    const pageMatch = action?.match(/^g(\d+)$/);
    if (pageMatch && draft.pick === 'district') return askDistricts(draft, Number(pageMatch[1]));
    if (pageMatch) return askStates(draft, Number(pageMatch[1]));
    if (action === 'back') return draft.pick === 'search' && districtsIn(draft.state).length ? askDistricts(draft) : askStates(draft);
    const stateMatch = action?.match(/^s(\d+)$/);
    if (stateMatch && states[Number(stateMatch[1])]) return askDistricts({ ...draft, state: states[Number(stateMatch[1])].name });
    const districtMatch = action?.match(/^d(\d+)$/);
    const district = districtMatch ? districtsIn(draft.state)[Number(districtMatch[1])] : null;
    if (district) return askSearch({ ...draft, district: district.name });
    if (action === 'use') {
      const area = districtsIn(draft.state).find((item) => item.name === draft.district) ?? states.find((item) => item.name === draft.state);
      if (area) return acceptLocation(draft, area.lat, area.lng, draft.district ? `${draft.district}, ${draft.state}` : draft.state);
    }
    const resultMatch = action?.match(/^r(\d+)$/);
    const match = resultMatch ? draft.matches?.[Number(resultMatch[1])] : null;
    if (match) return acceptLocation(draft, match.lat, match.lng, match.name);
    const location = message?.location ?? message?.venue?.location ?? typedLocation(message?.text);
    if (location) {
      const { latitude: lat, longitude: lng } = location;
      if (!isMalaysiaLocation(lat, lng)) {
        return send(copy('This pin is outside Malaysia. Send a different pin.', 'Pin ini di luar Malaysia. Sila hantar pin lain.'), locationKeyboard);
      }
      const venue = String(message.venue?.title ?? '').trim().slice(0, 100);
      return acceptLocation(draft, lat, lng, venue || await placeName(lat, lng, language));
    }
    if (draft.pick === 'search' && message?.text?.trim()) {
      let matches = await searchGazetteer(message.text, { state: draft.state, district: draft.district, limit: 8 });
      if (!matches.length && draft.district) matches = await searchGazetteer(message.text, { state: draft.state, limit: 8 });
      if (!matches.length) return send(copy('No matching place. Try another name, or use the district.', 'Tiada tempat sepadan. Cuba nama lain, atau guna daerah itu.'));
      await save({ ...draft, matches });
      await send(copy('Choose a place', 'Pilih tempat'), inline(matches.map((item, index) => [button(draft, `r${index}`, item.name)])));
      return;
    }
    if (draft.pick === 'district') return askDistricts(draft, draft.page ?? 0);
    if (draft.pick === 'search') return askSearch(draft);
    return askStates(draft, draft.page ?? 0);
  }
  if (draft.step === 'depth' && own(depths, action)) {
    await send(copy('When did you see the flooding?', 'Bila anda nampak banjir itu?'), inline([[button(draft, 'now', copy('Now', 'Sekarang'))], [button(draft, 'fifteen', copy('15 min ago', '15 minit yang lalu')), button(draft, 'hour', copy('1 h ago', '1 jam yang lalu'))]]));
    await save({ ...draft, depth: action, step: 'time' });
    return;
  }
  if (draft.step === 'time' && own(timeOptions, action)) {
    const observedAt = now() - timeOptions[action] * 60_000;
    if (!photos) return askNote({ ...draft, observedAt });
    await send(copy('Send a photo if you have one. It may appear publicly with your report.', 'Jika ada, hantar sekeping gambar. Gambar boleh dipaparkan bersama laporan anda.'), inline([[button(draft, 'skip', copy('Continue without a photo', 'Teruskan tanpa gambar'))]]));
    await save({ ...draft, observedAt, publishPhoto: true, step: 'photo' });
    return;
  }
  if (draft.step === 'photo' && (action === 'skip' || message?.photo?.length)) {
    const images = message?.photo ?? [];
    const acceptable = images.filter((image) => !image.file_size || image.file_size <= 3 * 1024 * 1024);
    const fileId = acceptable.at(-1)?.file_id;
    if (images.length && !fileId) return send(copy('The photo is too large. Send a smaller photo or continue without it.', 'Saiz gambar terlalu besar. Hantar gambar yang lebih kecil atau teruskan tanpa gambar.'), inline([[button(draft, 'skip', copy('Continue without a photo', 'Teruskan tanpa gambar'))]]));
    return askNote(draft, fileId);
  }
  if (draft.step === 'note' && (action === 'skipnote' || message?.text?.trim())) {
    const note = action === 'skipnote' ? '' : message.text.trim().slice(0, 300);
    return reviewReport({ ...draft, note }, draft.fileId);
  }
  if (draft.step === 'review' && action === 'submit') {
    const { lat, lng, place, depth, observedAt, submissionId, attachmentKey, fileId, note } = draft;
    const receipt = draft.receipt ?? await submit({ lat, lng, place, depth, observedAt, submissionId, attachmentKey, note: note || '', kind: 'flood', method: 'pin', source: 'telegram' });
    await save({ ...draft, receipt });
    let photoFailed = false;
    if (fileId) {
      try { await photo(fileId, receipt, attachmentKey, draft.publishPhoto === true); }
      catch { photoFailed = true; }
    }
    await send(`${copy('Report published. It is now on the map.', 'Laporan diterbitkan. Ia kini ada pada peta.')}\n\n${copy('Reference number', 'Nombor rujukan')} ${receipt}${photoFailed ? `\n\n${copy('The report was saved. The photo could not be attached.', 'Laporan sudah disimpan. Gambar tidak dapat dilampirkan.')}` : ''}`, mapLink);
    // Keep a receipt-only draft briefly so a repeated button cannot create another observation.
    await save({ submissionId, receipt, step: 'done' });
    return;
  }
  if (!action) return send(copy('Use the buttons in the previous message, or send /cancel.', 'Gunakan butang dalam mesej sebelum ini, atau taip /cancel.'));
}
