import { createClient } from '@supabase/supabase-js';

export function createPhotoStorage() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_STORAGE_SECRET_KEY;
  if (!url || !secret) return undefined;

  const bucket = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(8000) }) },
  }).storage.from('flood-report-photos');

  return {
    async put(key, bytes, { httpMetadata }) {
      const { error } = await bucket.upload(key, bytes, {
        contentType: httpMetadata.contentType,
        upsert: true,
      });
      if (error) throw error;
    },
    async get(key) {
      const { data, error } = await bucket.download(key);
      if (error) throw error;
      return { body: data.stream() };
    },
  };
}
