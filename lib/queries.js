const LISTS = {
  history: { col: "matchPlayers", order: "createdAt", own: true, fields: ["matchId", "result", "coins", "xp"] },
  wallet: { col: "walletTransactions", order: "createdAt", own: true, fields: ["type", "amount", "balanceAfter", "matchId"] },
  leaderboard: { col: "players", order: "rating", own: false, fields: ["displayName", "rating", "xp", "wins", "losses"] },
};
export const ACTIONS = ["profile", ...Object.keys(LISTS)];

/** Read-only queries. `userId` must come from verified Telegram data, never from the request body. */
export async function runQuery(db, userId, action, data = {}) {
  if (action === "profile") {
    const d = (await db.collection("players").doc(userId).get()).data() || {};
    const wins = Number(d.wins || 0), losses = Number(d.losses || 0);
    return { profile: { name: d.displayName || "Player", username: d.username || "", coins: Number(d.coins || 0), xp: Number(d.xp || 0), rating: Number(d.rating ?? 1000), wins, losses, winRate: wins + losses ? Math.round((wins / (wins + losses)) * 100) : 0 } };
  }
  const spec = LISTS[action];
  const limit = Math.min(50, Math.max(1, Math.trunc(Number(data.limit)) || 20));
  let query = db.collection(spec.col);
  if (spec.own) query = query.where("userId", "==", userId);
  query = query.orderBy(spec.order, "desc");
  if (typeof data.cursor === "string" && /^[\w-]{1,128}$/.test(data.cursor)) {
    const last = await db.collection(spec.col).doc(data.cursor).get();
    // Ignore a cursor that points at someone else's record.
    if (last.exists && (!spec.own || last.data().userId === userId)) query = query.startAfter(last);
  }
  const { docs } = await query.limit(limit).get();
  return {
    items: docs.map((doc) => {
      const d = doc.data();
      return { id: doc.id, ...Object.fromEntries(spec.fields.map((f) => [f, d[f] ?? null])), at: d.createdAt?.toDate?.().toISOString() ?? null };
    }),
    nextCursor: docs.length === limit ? docs[docs.length - 1].id : null,
  };
}
