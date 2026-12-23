import { getFirestore, admin } from "./firebase.js";

export type MatchResult = { matchId: string; winner: string; reason: string; rewarded: boolean; ranked?: boolean; userIds: string[] };

const DEFAULTS = { winCoins: 20, drawCoins: 10, lossCoins: 5, pairDailyCap: 3, referralL1: 50, referralL2: 20, maintenance: 0 };

/** Writes a match once. The match document is the idempotency key. */
export async function recordMatch(m: MatchResult, db: any = getFirestore(), now = Date.now()): Promise<boolean> {
  return db.runTransaction(async (tx: any) => {
    const matchRef = db.collection("matches").doc(m.matchId);
    if ((await tx.get(matchRef)).exists) return false;
    // Firestore requires every read before the first write.
    const settings = { ...DEFAULTS, ...((await tx.get(db.collection("settings").doc("game"))).data() || {}) };
    // Anti-farming: the same two players earn only a few times per day.
    const pairRef = db.collection("pairCounts").doc(`${new Date(now).toISOString().slice(0, 10)}_${[...m.userIds].sort().join("_")}`);
    const played = m.rewarded ? Number((await tx.get(pairRef)).data()?.count || 0) : 0;
    const capped = m.rewarded && played >= settings.pairDailyCap;
    const pays = m.rewarded && !capped;

    const accounts = new Map<string, { player: any; coins: number }>();
    const load = async (id: string) => {
      if (accounts.has(id)) return accounts.get(id)!;
      const player = (await tx.get(db.collection("players").doc(id))).data() || {};
      const wallet = (await tx.get(db.collection("wallets").doc(id))).data();
      const account = { player, coins: Number(wallet?.coins ?? player.coins ?? 0) };
      accounts.set(id, account);
      return account;
    };
    for (const id of m.userIds) await load(id);

    // Referral bonus: once, after the new player's first finished (not forfeited) paid match.
    const bonuses: { to: string; from: string; level: number; coins: number }[] = [];
    if (pays && m.reason !== "forfeit") for (const id of m.userIds) {
      const p = accounts.get(id)!.player;
      if (p.referralPaid || !p.referredBy) continue;
      for (const [level, to, coins] of [[1, p.referredBy, settings.referralL1], [2, p.referredBy2, settings.referralL2]] as const) {
        if (!to || to === id || !coins) continue;
        if ((await load(to)).player.banned) continue;
        bonuses.push({ to, from: id, level, coins });
      }
    }

    // Tournament points come from ranked matches only.
    const points: { ref: any; data: any; result: number }[] = [];
    if (pays && m.ranked) {
      const open = await tx.get(db.collection("tournaments").where("status", "==", "open"));
      for (const t of open.docs) {
        if (t.data().endsAt <= now) continue;
        for (const id of m.userIds) {
          const ref = db.collection("tournamentEntries").doc(`${t.id}_${id}`);
          const data = (await tx.get(ref)).data();
          if (data) points.push({ ref, data, result: !m.winner ? 1 : m.winner === id ? 3 : 0 });
        }
      }
    }

    const at = admin.firestore.FieldValue.serverTimestamp();
    const save = (id: string, fields: object) => {
      const coins = accounts.get(id)!.coins;
      tx.set(db.collection("players").doc(id), { ...fields, coins, updatedAt: at }, { merge: true });
      tx.set(db.collection("wallets").doc(id), { coins, updatedAt: at }, { merge: true });
    };
    const ledger = (key: string, userId: string, type: string, amount: number) =>
      tx.set(db.collection("walletTransactions").doc(key), { userId, type, amount, balanceAfter: accounts.get(userId)!.coins, matchId: m.matchId, createdAt: at });

    const ratings = m.userIds.map((id) => Number(accounts.get(id)!.player.rating ?? 1000));
    const changes = new Map<string, any>();
    tx.set(matchRef, { ...m, capped, createdAt: at });
    if (m.rewarded) tx.set(pairRef, { count: played + 1 });
    for (const [i, id] of m.userIds.entries()) {
      const account = accounts.get(id)!, p = account.player;
      const result = !m.winner ? "draw" : m.winner === id ? "win" : "loss";
      const [coins, xp] = !pays ? [0, 0] : result === "win" ? [settings.winCoins, 30] : result === "draw" ? [settings.drawCoins, 15] : [settings.lossCoins, 10];
      // Elo with K = 32, based on both ratings before this match.
      const expected = 1 / (1 + 10 ** (((ratings[1 - i] ?? 1000) - ratings[i]) / 400));
      const score = result === "win" ? 1 : result === "draw" ? 0.5 : 0;
      account.coins += coins;
      changes.set(id, {
        rating: m.ranked && !capped ? Math.round(ratings[i] + 32 * (score - expected)) : ratings[i],
        xp: Number(p.xp || 0) + xp,
        wins: Number(p.wins || 0) + (result === "win" && !capped ? 1 : 0),
        losses: Number(p.losses || 0) + (result === "loss" && !capped ? 1 : 0),
        ...(bonuses.some((b) => b.from === id) ? { referralPaid: true } : {}),
      });
      tx.set(db.collection("matchPlayers").doc(`${m.matchId}_${id}`), { matchId: m.matchId, userId: id, result, coins, xp, createdAt: at });
      if (coins) ledger(`${m.matchId}_${id}`, id, "match_reward", coins);
    }
    for (const b of bonuses) {
      accounts.get(b.to)!.coins += b.coins;
      const key = `ref${b.level}_${b.from}_${b.to}`;
      ledger(key, b.to, `referral_l${b.level}`, b.coins);
      tx.set(db.collection("rewards").doc(key), { userId: b.to, type: `referral_l${b.level}`, coins: b.coins, title: `Level ${b.level} referral bonus`, createdAt: at });
    }
    for (const id of accounts.keys()) if (changes.has(id) || bonuses.some((b) => b.to === id)) save(id, changes.get(id) || {});
    for (const e of points) tx.set(e.ref, { points: Number(e.data.points || 0) + e.result, wins: Number(e.data.wins || 0) + (e.result === 3 ? 1 : 0) }, { merge: true });
    return true;
  });
}
