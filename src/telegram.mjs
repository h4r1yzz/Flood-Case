import { randomBytes, randomUUID } from 'node:crypto';
import { isMalaysiaLocation } from '../public/malaysia.mjs';

const depthLabels = { shallow: '< 15 cm', medium: '15–49 cm', deep: '≥ 50 cm' };
const timeOptions = { now: 0, fifteen: 15, hour: 60 };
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
  const { telegram, store, submit, photo, website, photos = true, now = Date.now } = deps;
  const message = update.message;
  const callback = update.callback_query;
  const chat = (message ?? callback?.message)?.chat;
  if (chat?.type !== 'private' || !Number.isSafeInteger(chat.id)) return;
  const draft = await store.get(chat.id, now());
  const save = (value) => store.save(chat.id, value, now());
  const send = (text, reply_markup) => telegram('sendMessage', { chat_id: chat.id, text, reply_markup });
  const inline = (rows) => ({ inline_keyboard: rows });
  const command = message?.text?.match(/^\/(start|report|cancel|map|language)(?:@\w+)?(?:\s|$)/)?.[1];
  const languageChoice = callback?.data?.match(/^language:(en|ms)$/)?.[1];
  const preferred = await store.getLanguage(chat.id);
  const language = languageChoice ?? preferred ?? 'en';
  const copy = (english, malay) => language === 'ms' ? malay : english;
  const depths = { ...depthLabels, unknown: copy('Unsure', 'Tak pasti') };
  const originPrompt = copy('Send a pin for the flooded spot, or share your location if you’re there. You can also enter the latitude and longitude.', 'Hantar pin lokasi banjir, atau kongsi lokasi anda jika anda berada di situ. Anda juga boleh masukkan latitud dan longitud.');
  const locationKeyboard = { keyboard: [[{ text: copy('Share my location', 'Kongsi lokasi saya'), request_location: true }]], resize_keyboard: true, one_time_keyboard: true };
  const mapLink = inline([[{ text: copy('Open map', 'Buka peta'), url: website }]]);
  const chooseLanguage = () => send('Choose a language.\nPilih bahasa.', inline([[{ text: 'English', callback_data: 'language:en' }, { text: 'Bahasa Melayu (Malaysia)', callback_data: 'language:ms' }]]));
  const startReport = async () => {
    await send(originPrompt, locationKeyboard);
    await save({ step: 'location', submissionId: randomUUID(), attachmentKey: randomBytes(32).toString('hex') });
  };

  async function reviewReport(draft, fileId) {
    const time = new Intl.DateTimeFormat(copy('en-MY', 'ms-MY'), { timeZone: 'Asia/Kuala_Lumpur', dateStyle: 'short', timeStyle: 'short' }).format(draft.observedAt);
    await send(`${copy('Review your report', 'Semak laporan anda')}\n${copy('Location', 'Lokasi')} ${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)}\n${copy('Depth', 'Kedalaman')} ${depths[draft.depth]}\n${copy('Observation time', 'Masa kejadian')} ${time} MYT${fileId ? `\n${copy('Photo attached', 'Gambar dilampirkan')}` : ''}`, inline([[button(draft, 'submit', copy('Submit report', 'Hantar laporan'))]]));
    await save({ ...draft, fileId, step: 'review' });
  }

  if (languageChoice) {
    await telegram('answerCallbackQuery', { callback_query_id: callback.id });
    await store.setLanguage(chat.id, languageChoice);
    if (!draft || draft.step === 'done') return startReport();
    if (draft.step === 'location') return send(originPrompt, locationKeyboard);
    return send(copy('Language set to English. You can continue your report.', 'Bahasa Melayu dipilih. Anda boleh teruskan laporan.'));
  }
  if (command === 'language') return chooseLanguage();
  if (command === 'map') return send(copy('Malaysia flood map', 'Peta banjir Malaysia'), mapLink);
  if (command === 'cancel') {
    await store.delete(chat.id);
    return send(copy('Draft cancelled. Send /report to start again.', 'Draf dibatalkan. Taip /report untuk mula semula.'), removeKeyboard);
  }
  if (command === 'report' || command === 'start') {
    return preferred ? startReport() : chooseLanguage();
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
    const location = message?.location ?? message?.venue?.location ?? typedLocation(message?.text);
    if (!location) return send(originPrompt, locationKeyboard);
    const { latitude: lat, longitude: lng } = location;
    if (!isMalaysiaLocation(lat, lng)) {
      return send(copy('This pin is outside Malaysia. Send a different pin.', 'Pin ini di luar Malaysia. Sila hantar pin lain.'), locationKeyboard);
    }
    await send(copy('Location received', 'Lokasi diterima'), removeKeyboard);
    await send(copy('How deep was the floodwater?', 'Berapa dalam air banjir ketika itu?'), inline(Object.entries(depths).map(([key, label]) => [button(draft, key, label)])));
    await save({ ...draft, lat, lng, place: String(message.venue?.title ?? '').slice(0, 100), step: 'depth' });
    return;
  }
  if (draft.step === 'depth' && own(depths, action)) {
    await send(copy('When did you see the flooding?', 'Bila anda nampak banjir itu?'), inline([[button(draft, 'now', copy('Now', 'Sekarang'))], [button(draft, 'fifteen', copy('15 min ago', '15 minit yang lalu')), button(draft, 'hour', copy('1 h ago', '1 jam yang lalu'))]]));
    await save({ ...draft, depth: action, step: 'time' });
    return;
  }
  if (draft.step === 'time' && own(timeOptions, action)) {
    const observedAt = now() - timeOptions[action] * 60_000;
    if (!photos) return reviewReport({ ...draft, observedAt });
    await send(copy('Send a photo if you have one. If approved, it may appear publicly with your report.', 'Jika ada, hantar sekeping gambar. Jika diluluskan, gambar boleh dipaparkan bersama laporan anda.'), inline([[button(draft, 'skip', copy('Continue without a photo', 'Teruskan tanpa gambar'))]]));
    await save({ ...draft, observedAt, publishPhoto: true, step: 'photo' });
    return;
  }
  if (draft.step === 'photo' && (action === 'skip' || message?.photo?.length)) {
    const images = message?.photo ?? [];
    const acceptable = images.filter((image) => !image.file_size || image.file_size <= 3 * 1024 * 1024);
    const fileId = acceptable.at(-1)?.file_id;
    if (images.length && !fileId) return send(copy('The photo is too large. Send a smaller photo or continue without it.', 'Saiz gambar terlalu besar. Hantar gambar yang lebih kecil atau teruskan tanpa gambar.'), inline([[button(draft, 'skip', copy('Continue without a photo', 'Teruskan tanpa gambar'))]]));
    return reviewReport(draft, fileId);
  }
  if (draft.step === 'review' && action === 'submit') {
    const { lat, lng, place, depth, observedAt, submissionId, attachmentKey, fileId } = draft;
    const receipt = draft.receipt ?? await submit({ lat, lng, place, depth, observedAt, submissionId, attachmentKey, kind: 'flood', method: 'pin', source: 'telegram' });
    await save({ ...draft, receipt });
    let photoFailed = false;
    if (fileId) {
      try { await photo(fileId, receipt, attachmentKey, draft.publishPhoto === true); }
      catch { photoFailed = true; }
    }
    await send(`${copy('Report received. Our review team will check it before it appears on the map.', 'Laporan anda sudah diterima. Pasukan kami akan menyemaknya sebelum laporan dipaparkan pada peta.')}\n\n${copy('Reference number', 'Nombor rujukan')} ${receipt}${photoFailed ? `\n\n${copy('The report was saved. The photo could not be attached.', 'Laporan sudah disimpan. Gambar tidak dapat dilampirkan.')}` : ''}`, mapLink);
    // Keep a receipt-only draft briefly so a repeated button cannot create another observation.
    await save({ submissionId, receipt, step: 'done' });
    return;
  }
  if (!action) return send(copy('Use the buttons in the previous message, or send /cancel.', 'Gunakan butang dalam mesej sebelum ini, atau taip /cancel.'));
}
