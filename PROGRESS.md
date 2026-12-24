# Implementation status

## Added: Island Royale (`src/royale/`)
- Solo battle royale against 29 bots: plane drop, parachute, loot, five guns, three vehicles, shrinking zone, touch and keyboard controls.
- Runs entirely in the browser. It gives no coins or rank, because a client result cannot be trusted.
- `node test-royale.mjs` plays full matches without rendering.
- Not done: online multiplayer royale, house interiors beyond walls and floor, frame rate tested on real devices.

## Added: platform features
- Rank tiers Bronze to Legendary (`lib/ranks.js`).
- Telegram webhook (`api/telegram-webhook.js`): /start, /profile, /leaderboard, /referral, challenge invites.
- Referrals (level 1 and 2), paid after the new player's first finished paid match.
- Tournaments (weekly/monthly points league on ranked matches, not brackets) and giveaways.
- Admin tab for `ADMIN_USER_IDS`: stats, players, ban, coins, rating, events, announcements, settings.
- Anti-farming: the same pair earns rewards at most 3 times a day (configurable). Challenges are not capped.
- Not done: tested against real Firebase or Telegram, load testing, shared rate limiting, real-money play (deliberately excluded).
- Older sections below may describe the earlier UI.

---
# Implementation status

## Done (server and frontend builds pass; ranked flow run live with two demo clients)
- Colyseus `onAuth` verifies Telegram initData (HMAC, 24 h expiry). Demo login only if ALLOW_DEMO_MODE=true and NODE_ENV is not production.
- Real-time, server-controlled 1v1: movement, range, light/heavy/special, block, dodge, cooldowns, energy, 90 s timeout/draw, 15 s reconnect, forfeit, message rate limit.
- Quick Match and Private Battle (room code) in a new panel, `src/LivePvp.jsx`.

Modified: server/src/auth.ts (new), server/src/rooms/BattleRoom.ts, server/src/index.ts, server/tsconfig.json, src/LivePvp.jsx (new), src/App.jsx, package.json, both .env.example files.

## Added: match results and rewards
- `server/src/economy.ts`: one Firestore transaction per match ID writes matches, matchPlayers, players, wallets, walletTransactions.
- Public match: win 20 coins/30 XP, draw 10/15, loss 5/10. Private and demo matches pay nothing.
- `server/test-economy.ts` passes against an in-memory fake, not real Firestore.
- Limits: two accounts can still farm Quick Match; a result is lost if all 3 save attempts fail or the server crashes.

## Added: ranked
- `ranked_queue` pairs on the server: rating gap 100, widening by 50 every 5 s to 400. Direct joins to `ranked_duel` are refused.
- Elo (K=32, start 1000) updates inside the match transaction.
- Fixed a startup crash in `server/src/index.ts` (WebSocketTransport options).
- `live-test.mjs` (server on port 2599, ALLOW_DEMO_MODE=true) checks pairing, damage and the direct-join refusal. Demo matches are not saved.

## Added: records APIs
- `profile`, `history`, `wallet`, `leaderboard` (cursor pages) in `lib/queries.js`, served by `api/index.js`, shown by `src/Records.jsx`.
- Deploy `firestore.indexes.json` before history and wallet queries will work.
- Rate limit is per serverless instance only. `test-queries.mjs` uses a fake database.
- Match history does not show opponent names yet.

## Added: Prize Challenges (virtual coins)
- `server/src/challenges.ts`: create, accept, cancel, expire/refund and one-time payout, each in a Firestore transaction. Stake 10-500, max 3 in progress per player.
- Deadlines: 30 min open, 10 min accepted but not started, 5 min fighting (server crash). All refund.
- `challenge_lobby` and `challenge_duel` rooms; UI in `src/Challenges.jsx`. Telegram login only, no demo users.
- Draw, double disconnect or server restart refunds both. Winner gets both stakes, no extra match reward.
- `server/test-challenges.ts` and `server/test-challenges-live.ts` pass against an in-memory fake, not real Firestore. The UI builds but has not been clicked through in a browser.
- Limits: two accounts can move coins between each other; an accepted player can avoid the fight and get a refund after 10 min.

## Partial
- 3D: fighters move and punch from server state. No block/dodge/hit/special animations.
- Private Battle: no rematch.
- The old local CPU battle is still there; it changes coins/XP on screen only.

## Not done (in suggested order)
1. Anti-farming limit (cap rewards per opponent pair per day); test against real Firestore.
2. Online presence; show rating in the UI.
3. Admin authorization (ADMIN_USER_IDS) for admin APIs; shared rate limiting.
4. Tournaments, giveaways, admin dashboard.
5. Practice AI and Survival waves.
6. Telegram bot webhook and commands; review gas/Code.gs.
7. Firestore rules/schema update, UI redesign, docs, tests.

## Next exact step
Test against real Firestore (or the emulator) with two Telegram accounts, then add the anti-farming limit (cap rewards per opponent pair per day).

## Run locally
Server: `cd server && npm i && ALLOW_DEMO_MODE=true npm run dev`
Frontend: `npm i && npm run dev`, then open two tabs.

## Island Royale graphics update
- Detailed procedural characters (4 skins), name tag and ring so you can find yourself.
- Enterable furnished houses; buggy, sedan, sports car, jeep, pickup, van, truck and bike.
- New sky, sun, shadows, ground/road textures, plants, sea, shooting effects; Graphics HIGH/LOW toggle.
- Checked in headless Chromium only, not on a real tablet.

## Team battle in Island Royale
- Solo, duo, squad, 5 or 10 per team; bot team mates and enemies; open challenge list, room code, invite link.
- The match runs on the game server (`server/src/rooms/RoyaleRoom.ts`); rules are in `server/src/royale/sim.js`, shared with the app.
- Coin matches: two equal human teams, no bots, winners share the pot. Coins are free points: never buyable or withdrawable (India bans online money games).
- Tests: `test-royale.mjs`, `server/test-teams.ts`, `live-royale-test.mjs`.
- Not yet: knock down and revive, voice chat. Entry/payout tested with a fake database only. Redeploy the game server after updating.

## Gems (Telegram Stars)
- 1 Star = 3 Gems, minimum 10. Shop in the Me tab. Spent on one-match boosts (bot matches and free team rooms only).
- Gems are never staked, won, converted to coins, transferred or withdrawn. Keep it that way (India bans online money games).
- Bot commands: /terms, /paysupport <message> (goes to ADMIN_USER_IDS), admin /refund <player id> <payment id>.
- Code: `lib/gems.js`, `server/src/gems.ts`, test `test-gems.mjs`. Not tested with a real Stars payment.

## Anti-cheat, bot menu, credits
- The game server decides hits, rewards and balances. It also records players who send impossible controls (`cheatFlags`), removes them after repeated tries, and flags unusual head-shot rates for review. Aimbots and wall hacks cannot be fully prevented.
- Bot: /start menu with buttons, /developer. Admin: /setup (run once), /flags, /ban <id>, /unban <id>.
- Developer: Saksham · Owner: Neelaxmi Edtech · https://neelaxmi.vercel.app
- Keep `ALLOW_DEMO_MODE=false` in production.
- Test: `npx --prefix server tsx test-bot.mjs`. Redeploy both Vercel and the game server.
