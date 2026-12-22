# Firebase data model (MVP foundation)

All authoritative reads/writes must go through trusted server code using Firebase Admin SDK. Browser rules are deny-all by default.

## Cloud Firestore collections

- `players/{telegramUserId}` — public profile summary, XP, rank, win/loss counters, virtual coin balance, created/updated timestamps.
- `wallets/{telegramUserId}` — server-managed wallet metadata and current virtual balance.
- `walletTransactions/{transactionId}` — append-only ledger entries; include `playerId`, `type`, signed `amount`, `reason`, `matchId`/`referenceId`, `idempotencyKey`, and `createdAt`. Enforce idempotency in a Firestore transaction.
- `challenges/{challengeId}` — creator, opponent, stake, status, `live` participant list, refund deadline (ms), room ID and winner.
- `matches/{matchId}` — authoritative result, participant IDs, room ID, result reason, timestamps and validation metadata.
- `matchmaking/{ticketId}` — queue ticket, mode, rank band, region and expiry.
- `tournaments/{tournamentId}` — schedule, mode, rank constraints, status and prize configuration.
- `tournaments/{tournamentId}/entries/{telegramUserId}` — registration and bracket state.
- `giveaways/{giveawayId}` — rules, prize description, winner count, status and draw metadata.
- `giveaways/{giveawayId}/entries/{telegramUserId}` — eligible entries.
- `adminRoles/{telegramUserId}` — server-verified admin roles.
- `auditLogs/{eventId}` — immutable administrative and economy audit events.

## Realtime Database

Use RTDB only for ephemeral presence and lightweight live status:

- `/presence/{telegramUserId}` — connection state, last-seen timestamp and active room ID.
- `/rooms/{roomId}/status` — non-sensitive room status for lobby display, if needed.

Do not store wallet balances or authoritative match outcomes in RTDB.

## Security invariants

1. Firestore and RTDB client rules deny all direct access by default.
2. Never ship a service-account key or Firebase Admin credentials to the browser, Vercel client bundle, Telegram Mini App or public repository.
3. Verify Telegram `initData` on every trusted entry point; never accept a client-supplied Telegram user ID as proof of identity.
4. A battle result is written only by the authoritative Colyseus server after verified identity and server-side simulation.
5. Wallet balance changes and the matching unique ledger entry must commit in the same Firestore transaction. Never accept coin/XP amounts from the client.
6. Real-money, crypto deposits/withdrawals and cash-prize features remain disabled pending legal, provider and security approval.
