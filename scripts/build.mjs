import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8');
const output = new URL('../dist/', import.meta.url);
await mkdir(new URL('server/', output), { recursive: true });
await mkdir(new URL('.openai/', output), { recursive: true });
const assets = Object.fromEntries(await Promise.all(
  ['index.html', 'app.js', 'styles.css'].map(async (file) => [file, await read(`public/${file}`)]),
));
await writeFile(new URL('server/index.js', output), `const assets = ${JSON.stringify(assets)};\n${await read('src/worker.js')}`);
try {
  await copyFile(new URL('../.openai/hosting.json', import.meta.url), new URL('.openai/hosting.json', output));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
