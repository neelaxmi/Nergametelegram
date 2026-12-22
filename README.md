# Crypto Battle Arena — Firebase + Colyseus MVP foundation

A Vercel-hosted React + Babylon.js Telegram Mini App prototype, using Firebase (Cloud Firestore + Realtime Database) for persistence and a separately hosted Colyseus server for real-time multiplayer.

## Confirmed architecture

| Layer | Technology | Responsibility |
|---|---|---|
| Web client | React + Vite on Vercel | Telegram Mini App and game UI |
| 3D engine | Babylon.js | Arena rendering and camera |
| API | Vercel serverless function | Telegram `initData` verification and trusted app API |
| Multiplayer | Colyseus self-hosted | WebSocket rooms and authoritative combat |
| Main database | Firebase Cloud Firestore | Players, wallets, ledger, matches, tournaments and giveaways |
| Live presence | Firebase Realtime Database | Online status and ephemeral room presence |
| Bot automation | Telegram Bot API; optional Google Apps Script | Bot commands, scheduled notices and admin notifications |

PostgreSQL/Supabase are no longer part of the selected architecture. Google Apps Script is optional automation only; it is not the game server or authoritative wallet database.

## What is included in this archive

- Existing React + Babylon.js arena prototype.
- Vercel API updated to verify Telegram Mini App `initData` and use Firebase Admin for player bootstrap and XP leaderboard reads.
- `api/firebase.js` Firebase Admin initialization for the Vercel API.
- `server/` Colyseus WebSocket service and a starter server-authoritative 1v1 room.
- `server/src/firebase.ts` Firebase Admin initialization for Firestore and Realtime Database in the game service.
- Firebase deny-all client security rules (`firestore.rules`, `database.rules.json`).
- `database/FIRESTORE_MODEL.md` describing the planned collections, RTDB presence paths and security invariants.
- `.env.example` files for Vercel and the Colyseus service.

## Important implementation status

This is an architecture update and integration foundation, **not a completed online PvP launch**.

- The current React combat UI still runs a local CPU demo. It is not yet connected to Colyseus.
- Colyseus room identity currently has a TODO: the join handshake must verify Telegram `initData` server-side. Do not expose the game server publicly for competitive play until this is implemented.
- Firebase Admin is initialized in both trusted server environments. The full match persistence, wallet ledger, idempotent rewards, matchmaking, tournament, giveaway and admin workflows are not yet implemented.
- Client `saveMatch` is intentionally rejected. The browser cannot award itself XP or coins.
- Real-money entry fees, cash prizes and crypto deposits/withdrawals remain disabled pending legal/regulatory, provider and security review.

## 1. Create Firebase project

1. Create a project in the [Firebase Console](https://console.firebase.google.com/).
2. Add a **Cloud Firestore** database.
3. Enable **Realtime Database** and copy its database URL.
4. In Project Settings → Service Accounts, generate a private key for server-side Admin SDK use. Store it securely; never commit it.
5. Apply this repository's Firestore rules (`firestore.rules`) and Realtime Database rules (`database.rules.json`). They deny all direct browser access. Trusted Admin SDK server code bypasses these rules.
6. For a local Firebase CLI rules deploy, install Firebase CLI and run `firebase deploy --only firestore:rules,database` from this folder after selecting your project with `firebase use --add`.

## 2. Configure Vercel API

Set these server-side Vercel Environment Variables:

- `TELEGRAM_BOT_TOKEN` — BotFather token; server only.
- `FIREBASE_SERVICE_ACCOUNT_JSON` — entire service-account JSON as one environment-variable value.
- `FIREBASE_DATABASE_URL` — Realtime Database URL, e.g. `https://YOUR_PROJECT_ID-default-rtdb.firebaseio.com` (use the exact URL shown by Firebase).
- `ALLOW_DEMO_MODE=false` for deployment.

Do not prefix secrets with `VITE_`. Do not put service-account credentials in frontend code.

## 3. Run the web app

```bash
npm install
npm run dev
```

Deploy the repository to Vercel with build command `npm run build` and output directory `dist`. Configure the Telegram Mini App URL to the Vercel HTTPS URL using BotFather.

## 4. Run Colyseus locally

```bash
cd server
npm install
cp .env.example .env
# Fill FIREBASE_SERVICE_ACCOUNT_JSON and FIREBASE_DATABASE_URL in server/.env
npm run dev
```

Deploy this service to a host that supports persistent Node.js processes and WebSockets. Configure `PORT` and the same Firebase Admin environment variables there. Vercel serverless functions are not the Colyseus WebSocket host. Self-hosting Colyseus avoids Colyseus Cloud fees, but the machine/container provider may still charge and free tiers may sleep or restrict WebSockets.

## 5. Optional Google Apps Script

Keep GAS only for non-authoritative automation such as admin notifications or scheduled Telegram announcements. Do not use Google Sheets as the wallet ledger or match-result database. `gas/Code.gs` is retained as a legacy prototype reference and is not called by the updated Vercel API.

## Verification and remaining work

Before competitive testing: implement Telegram identity verification in the Colyseus handshake; connect the React client to Colyseus; persist verified match results; add atomic Firestore wallet + ledger transactions; implement matchmaking/reconnect/timeout handling; then implement ranked seasons, private challenges, tournaments, sponsor-funded prizes, giveaways, admin RBAC, rate limits, moderation and monitoring. Load-test the WebSocket service and review Firebase rules and server credentials before launch.
