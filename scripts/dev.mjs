import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { join, resolve } from 'node:path';

await import('./build.mjs');
const worker = (await import('../dist/server/index.js')).default;
const directory = resolve(process.env.BANJIR_DATA_DIR || '.local');
await mkdir(join(directory, 'photos'), { recursive: true });
const sqlite = new DatabaseSync(join(directory, 'banjir.sqlite'));
sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
if (!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='incidents'").get()) {
  sqlite.exec(await readFile(new URL('../drizzle/0000_flood_reporting.sql', import.meta.url), 'utf8'));
}

function statement(sql, values = []) {
  return {
    bind: (...parameters) => statement(sql, parameters),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
    run: () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }),
  };
}

const env = {
  LOCAL_DEV: process.env.BANJIR_LOCAL_MODERATOR === '1' ? '1' : '0',
  DB: {
    prepare: statement,
    async batch(statements) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const result = statements.map((query) => query.run());
        sqlite.exec('COMMIT');
        return result;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  },
  BUCKET: {
    async put(key, data, options) {
      await writeFile(join(directory, 'photos', key), Buffer.from(data));
      await writeFile(join(directory, 'photos', `${key}.type`), options.httpMetadata.contentType);
    },
    async get(key) {
      const path = join(directory, 'photos', key);
      try {
        await stat(path);
        return { body: Readable.toWeb(createReadStream(path)), httpMetadata: { contentType: await readFile(`${path}.type`, 'utf8') } };
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return null;
      }
    },
  },
};

const server = createServer(async (incoming, outgoing) => {
  try {
    const method = incoming.method;
    const headers = new Headers(incoming.headers);
    for (const key of headers.keys()) {
      if (key.startsWith('oai-authenticated-user-')) headers.delete(key);
    }
    const body = method !== 'GET' && method !== 'HEAD' ? Readable.toWeb(incoming) : undefined;
    const request = new Request(new URL(incoming.url, `http://${incoming.headers.host}`), { method, headers, body, duplex: 'half' });
    const result = await worker.fetch(request, env);
    outgoing.writeHead(result.status, Object.fromEntries(result.headers));
    if (result.body) Readable.fromWeb(result.body).pipe(outgoing);
    else outgoing.end();
  } catch {
    if (!outgoing.headersSent) outgoing.writeHead(500);
    outgoing.end('Preview server error');
  }
});

const port = Number(process.env.BANJIR_PORT || 4317);
server.listen(port, '127.0.0.1', () => console.log(`Banjir Shah Alam listening at http://127.0.0.1:${port}`));
