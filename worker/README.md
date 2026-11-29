# aa-daily-notify

Cloudflare Worker that sends the daily reminder notifications for the
GitHub Pages site in `/docs`. GitHub Pages can't run code on a schedule, so
this worker stores each browser's push subscription and schedule in D1 and a
cron trigger sends the Web Push messages.

- The user picks a **time** and **weekdays**; the browser also sends its IANA
  **time zone** and **language**. The worker stores a precomputed
  `next_send_at` (UTC), so reminders stay at the same local time across DST.
- The push payload is only `{"lang": "…"}`. The site's service worker
  (`docs/sw.js`) shows a notification whose title is today's reflection
  title; tapping it opens the app on today's reflection.
- VAPID (RFC 8292) and payload encryption (RFC 8291) are implemented with
  WebCrypto in `src/webpush.ts`, with no Node dependencies.

## API

| Method | Path                | Body                                           |
| ------ | ------------------- | ---------------------------------------------- |
| GET    | `/vapid-public-key` | –                                              |
| POST   | `/subscriptions`    | `{ subscription, time, days, tz, lang }`       |
| DELETE | `/subscriptions`    | `{ endpoint }`                                 |
| POST   | `/test`             | `{ endpoint }`: sends one reminder now         |

Only origins listed in `ALLOWED_ORIGINS` (wrangler.toml) may call it from a
browser.

## Setup

```sh
cd worker
npm install
npx wrangler login

# 1. Database
npx wrangler d1 create aa-daily-notify   # copy the database_id into wrangler.toml
npm run db:migrate:remote

# 2. VAPID keys
npm run vapid                            # prints the private JWK
npx wrangler secret put VAPID_PRIVATE_JWK  # paste it

# 3. Deploy
npm run deploy                           # prints https://aa-daily-notify.<account>.workers.dev
```

Then set `API` at the top of `docs/js/notifications.js` to the worker URL
and publish the site.

The current deployment is `https://aa-daily-notify.aa-daily-notify.workers.dev`,
using the D1 database `aa-daily-notify` (its id is in `wrangler.toml`). The
VAPID private key exists only as that worker's `VAPID_PRIVATE_JWK` secret.

Keep the same VAPID key once people have subscribed. If you rotate it, each
browser re-subscribes the next time the app is opened.

To ship worker changes, run `npm test` and then `npm run deploy`. Migrations in
`migrations/` are applied with `npm run db:migrate:remote`.

## Development

```sh
npm test            # unit + handler tests (Node's built-in SQLite stands in for D1)
npm run typecheck
npm run db:migrate:local && npm run dev
# trigger the cron locally:
curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"
```

For local dev, put `VAPID_PRIVATE_JWK=...` in `worker/.dev.vars` (gitignored).
npm 11 blocks dependency install scripts by default, and `wrangler dev`
needs `workerd`'s, so run `npm install-scripts approve workerd esbuild` once.

## Limits

The cron runs every minute and sends at most `MAX_PER_TICK` (45, in
`src/index.ts`) reminders per run. That keeps it under the free plan's
50-subrequest limit, and any remaining reminders go out on the next tick.
Reminders more than an hour late (e.g. after an outage) are skipped. On the
paid plan you can raise the limit.

iPhone and iPad only support Web Push for sites added to the Home Screen
(iOS 16.4+); the app explains this when the bell is tapped in Safari.
