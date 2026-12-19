const maxPhoto = 3 * 1024 * 1024;

export async function downloadTelegramPhoto(fileId, telegram, request, token) {
  const file = await telegram('getFile', { file_id: fileId });
  if (!file || file.file_size > maxPhoto || !/^photos\/[a-zA-Z0-9_.-]+\.jpe?g$/i.test(file.file_path)) throw new Error('Unsupported photo');
  const download = await request(`https://api.telegram.org/file/bot${token}/${file.file_path}`);
  if (!download.ok || !download.body || Number(download.headers.get('Content-Length')) > maxPhoto) throw new Error('Photo download unavailable');
  const parts = [];
  let size = 0;
  for await (const part of download.body) {
    size += part.byteLength;
    if (size > maxPhoto) throw new Error('Photo exceeds upload limit');
    parts.push(part);
  }
  return new Blob(parts, { type: 'image/jpeg' });
}
