import { getFirestore, admin } from "./firebase.js";

export type MatchResult = { matchId: string; winner: string; reason: string; rewarded: boolean; ranked?: boolean; userIds: string[] };

/** Writes a match once. The match document is the idempotency key. */
export async function recordMatch(m: MatchResult, db: any = getFirestore()): Promise<boolean> {
  return db.runTransaction(async (tx: any) => {
    const matchRef = db.collection("matches").doc(m.matchId);
    if ((await tx.get(matchRef)).exists) return false;
    // Firestore requires every read before the first write.
    const rows = [];
    for (const id of m.userIds) {
      const playerRef = db.collection("players").doc(id), walletRef = db.collection("wallets").doc(id);
      rows.push({ id, playerRef, walletRef, player: (await tx.get(playerRef)).data() || {}, wallet: (await tx.get(walletRef)).data() });
    }
    const at = admin.firestore.FieldValue.serverTimestamp();
    const ratings = rows.map((r) => Number(r.player.rating ?? 1000));
    tx.set(matchRef, { ...m, createdAt: at });
    for (const [i, r] of rows.entries()) {
      const result = !m.winner ? "draw" : m.winner === r.id ? "win" : "loss";
      const [coins, xp] = !m.rewarded ? [0, 0] : result === "win" ? [20, 30] : result === "draw" ? [10, 15] : [5, 10];
      // Elo with K = 32, based on both ratings before this match.
      const expected = 1 / (1 + 10 ** (((ratings[1 - i] ?? 1000) - ratings[i]) / 400));
      const score = result === "win" ? 1 : result === "draw" ? 0.5 : 0;
      const rating = m.ranked ? Math.round(ratings[i] + 32 * (score - expected)) : ratings[i];
      const balance = Number(r.wallet?.coins ?? r.player.coins ?? 0) + coins;
      tx.set(r.playerRef, {
        coins: balance, rating, xp: Number(r.player.xp || 0) + xp,
        wins: Number(r.player.wins || 0) + (result === "win" ? 1 : 0),
        losses: Number(r.player.losses || 0) + (result === "loss" ? 1 : 0), updatedAt: at,
      }, { merge: true });
      tx.set(r.walletRef, { coins: balance, updatedAt: at }, { merge: true });
      tx.set(db.collection("matchPlayers").doc(`${m.matchId}_${r.id}`), { matchId: m.matchId, userId: r.id, result, coins, xp, createdAt: at });
      if (coins) tx.set(db.collection("walletTransactions").doc(`${m.matchId}_${r.id}`), { userId: r.id, type: "match_reward", amount: coins, balanceAfter: balance, matchId: m.matchId, createdAt: at });
    }
    return true;
  });
}
