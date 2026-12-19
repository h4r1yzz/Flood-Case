# Banjir Malaysia

The nationwide pilot includes a bilingual report form, a community map and history, a protected moderation queue, and a street-level CSV export. It uses MapLibre with OpenStreetMap tiles and falls back to OpenFreeMap if the initial basemap fails to load. The web app uses Next.js App Router. The API supports Supabase Postgres, with SQLite available for local preview. Photos currently use a private directory on the server.

## Run locally

Use Node.js 24 or newer and pnpm 10.15.0. Run these commands from this directory. The development server defaults to `http://127.0.0.1:4317` and stores data in `.local/`.

```sh
pnpm install
pnpm check
BANJIR_LOCAL_MODERATOR=1 pnpm dev
```

Open `/?demo=1` to see labelled example incidents. The community map at `/` shows reviewed submissions. Adding `?source=whatsapp` or `?source=telegram` to that URL identifies referrals from a group link. Open **Moderation** in the footer to review, publish, merge, reject, mark receded, hide, or export incidents. Use the local moderator flag only for loopback preview.

## Run against Supabase

Set `SUPABASE_DATABASE_URL` in the Git-ignored `.env.local` file using the Session pooler URL from Flood. Add `?sslmode=verify-full&sslrootcert=./supabase/certs/prod-ca-2021.crt` to the URL to verify the pooler certificate. Run from the project directory:

```sh
BANJIR_LOCAL_MODERATOR=1 pnpm dev:supabase
```

Open `http://127.0.0.1:4317` and click **Moderation** in the footer to review reports locally.

## Telegram and deployment

### Reporting inside Telegram

Create a dedicated bot with [BotFather](https://t.me/BotFather) in the Telegram app. Put its token in a private `.env.local` file or pass it through the process environment. Keep this token out of chat and Git.

```dotenv
TELEGRAM_BOT_TOKEN=YOUR_BOTFATHER_TOKEN
BANJIR_SITE_URL=http://127.0.0.1:4317
```

Run the website locally as described above. Run `pnpm telegram` in a second terminal and open the printed `t.me` link in the Telegram app. Choose English or Bahasa Melayu (Malaysia) and send `/language` at any time to switch. The bot accepts a private location pin, depth, time and optional photo, then asks for confirmation. It writes to the same queue as the web form. The map link defaults to the hosted preview. Set `BANJIR_MAP_URL` to change it.

For a hosted pilot, run one poller on an always-on machine and set `BANJIR_SITE_URL` to the HTTPS Site origin. For the owner-private Site, set `BANJIR_SITE_ACCESS_TOKEN` to the Site's server-side access token. The access token lets the relay reach `/api/reports` and does not supply a moderator identity. Long polling leaves the Site private and uses outbound Telegram requests. The app can receive reports while the poller is running. The privacy setting on the dedicated bot can stay enabled.

### Build command

```sh
pnpm build
```

Run `pnpm start` to serve the production build on port 4317. Set `SUPABASE_DATABASE_URL` in the server environment to use Flood. The local moderator switch is development-only. Configure hosted moderator authentication and durable photo storage before opening the site to the public.
