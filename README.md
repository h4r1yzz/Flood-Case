# Banjir Shah Alam

The Shah Alam pilot includes a bilingual report form, a community map and history, a protected moderation queue, and a street-level CSV export. It uses MapLibre with OpenFreeMap tiles. The hosted build runs on ChatGPT Sites with Cloudflare D1 for reports and R2 for private images. The local preview uses SQLite and a local photo directory with the same Worker handlers.

## Run locally

Use Node.js 24 or newer. Run these commands from this directory. The development server defaults to `http://127.0.0.1:4317` and stores data in `.local/`.

```sh
npm run check
BANJIR_LOCAL_MODERATOR=1 npm run dev
```

Open `/?demo=1` to see labelled example incidents. The community map at `/` shows reviewed submissions. Adding `?source=whatsapp` or `?source=telegram` to that URL identifies referrals from a group link. Open **Moderation** in the footer to review, publish, merge, reject, mark receded, hide, or export incidents. Use the local moderator flag only for loopback preview.

## Hosted build

```sh
npm run build
```

The build emits `dist/server/index.js`. The Sites manifest declares `DB` and `BUCKET` and the SQL migration is under `drizzle/`. Keep migrations immutable once applied. Hosting provides signed-in identity headers. The deployment checks `MODERATOR_IDS` or `MODERATOR_EMAILS` for moderator access. Comma-separate multiple values and configure them in Sites environment settings.

The pilot defaults to an owner-private Site. Inviting a community group requires a launch decision about the final geographic boundary, allowed moderators, privacy and retention policy, and distribution. Public reporting uses the web form. The hosted Site currently requires ChatGPT sign-in at the platform access boundary. Official weather context is retrieved on demand and displayed alongside agency links. Public InfoBanjir remains link-only because the sampled station feed contained old observations.
