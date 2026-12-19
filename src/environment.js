import { createPhotoStorage } from './photo-storage.mjs';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { postgresDatabase } from '../scripts/postgres.mjs';
import { Readable } from 'node:stream';
import { join, resolve } from 'node:path';

export async function createEnvironment() {
  const directory = resolve(process.env.BANJIR_DATA_DIR || '.local');
  const hosted = process.env.VERCEL === '1';
  const databaseUrl = process.env.SUPABASE_DATABASE_URL;
  if ((hosted || process.env.npm_lifecycle_event === 'dev:supabase') && !databaseUrl) {
    throw new Error('Set SUPABASE_DATABASE_URL in .env.local before starting.');
  }
  if (!hosted) await mkdir(join(directory, 'photos'), { recursive: true });
  const sqlite = databaseUrl ? null : new DatabaseSync(join(directory, 'banjir.sqlite'));
  sqlite?.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  if (sqlite && !sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='incidents'").get()) {
    sqlite.exec(await readFile(resolve('drizzle/0000_flood_reporting.sql'), 'utf8'));
  }

  function statement(sql, values = []) {
    return {
      bind: (...parameters) => statement(sql, parameters),
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
      run: () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }),
    };
  }

  return {
    LOCAL_DEV: process.env.NODE_ENV === 'development' && process.env.BANJIR_LOCAL_MODERATOR === '1' ? '1' : '0',
    DB: databaseUrl ? postgresDatabase(databaseUrl) : {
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
    BUCKET: (databaseUrl ? createPhotoStorage() : undefined) ?? (hosted ? undefined : {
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
    }),
  };
}
