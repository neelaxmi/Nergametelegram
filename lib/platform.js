/** Referrals, tournaments, giveaways and admin actions. `userId` always comes from verified Telegram data. */
import { randomInt, randomUUID } from "node:crypto";
import { TIERS, tierOf, DEFAULT_SETTINGS } from "./ranks.js";

export class UserError extends Error {}
const fail = (m) => { throw new UserError(m); };
const int = (v, min, max, label) => (Number.isInteger(v) && v >= min && v <= max ? v : fail(`${label} must be a whole number from ${min} to ${max}`));
const text = (v, max, label) => { const s = String(v ?? "").trim(); return s && s.length <= max ? s : fail(`${label} must be 1 to ${max} characters`); };
const docId = (v) => (typeof v === "string" && /^[\w-]{1,128}$/.test(v) ? v : fail("Not found"));
const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
const DAY = 86_400_000;

export async function getSettings(db) {
  return { ...DEFAULT_SETTINGS, ...((await db.collection("settings").doc("game").get()).data() || {}) };
}

/** Creates a player on first contact. A referrer can only be set at that moment. */
export async function ensurePlayer(db, user, refId = "", now = Date.now()) {
  const ref = db.collection("players").doc(user.id);
  await db.runTransaction(async (tx) => {
    const found = await tx.get(ref);
    let referrer = null;
    if (!found.exists && /^\d{1,20}$/.test(refId) && refId !== user.id) referrer = await tx.get(db.collection("players").doc(refId));
    const base = { telegramId: user.id, username: user.username || "", displayName: String(user.first_name || "Player").slice(0, 24), lastSeenAt: now };
    if (found.exists) return tx.set(ref, base, { merge: true });
    tx.set(ref, { ...base, coins: 0, xp: 0, wins: 0, losses: 0, rating: 1000, createdAt: now,
      ...(referrer?.exists ? { referredBy: refId, referredBy2: referrer.data().referredBy || "" } : {}) });
  });
  return (await ref.get()).data();
}

/**
 * Credits coins to several players inside a transaction.
 * It reads first, so call it after all other reads and before any write.
 */
async function prepareCredits(tx, db, ids) {
  const out = new Map();
  for (const id of new Set(ids)) {
    const player = (await tx.get(db.collection("players").doc(id))).data() || {};
    const wallet = (await tx.get(db.collection("wallets").doc(id))).data();
    out.set(id, Number(wallet?.coins ?? player.coins ?? 0));
  }
  return (id, amount, type, title, key) => {
    const balance = Math.max(0, out.get(id) + amount), at = new Date();
    const change = balance - out.get(id);
    out.set(id, balance);
    tx.set(db.collection("players").doc(id), { coins: balance }, { merge: true });
    tx.set(db.collection("wallets").doc(id), { coins: balance }, { merge: true });
    tx.create(db.collection("walletTransactions").doc(`${key}_${id}`), { userId: id, type, amount: change, balanceAfter: balance, createdAt: at });
    if (amount > 0) tx.create(db.collection("rewards").doc(`${key}_${id}`), { userId: id, type, coins: change, title, createdAt: at });
  };
}

async function standings(db, tournamentId) {
  const list = rows(await db.collection("tournamentEntries").where("tournamentId", "==", tournamentId).limit(1000).get());
  return list.sort((a, b) => b.points - a.points || b.wins - a.wins || a.joinedAt - b.joinedAt);
}

/** Pays the top places once. Safe to call repeatedly. */
export async function finishTournament(db, id) {
  const ref = db.collection("tournaments").doc(docId(id));
  const table = await standings(db, id);
  return db.runTransaction(async (tx) => {
    const t = (await tx.get(ref)).data();
    if (!t || t.status !== "open") return false;
    const winners = table.filter((e) => e.points > 0).slice(0, t.prizes.length);
    const credit = await prepareCredits(tx, db, winners.map((w) => w.userId));
    winners.forEach((w, i) => credit(w.userId, t.prizes[i], "tournament_prize", `${t.title} · #${i + 1}`, `t_${id}`));
    tx.set(ref, { status: "finished", winners: winners.map((w, i) => ({ name: w.name, prize: t.prizes[i] })) }, { merge: true });
    return true;
  });
}

export async function drawGiveaway(db, id) {
  const ref = db.collection("giveaways").doc(docId(id));
  const pool = rows(await db.collection("giveawayEntries").where("giveawayId", "==", id).limit(5000).get());
  if (!pool.length) fail("Nobody has joined this giveaway yet");
  return db.runTransaction(async (tx) => {
    const g = (await tx.get(ref)).data();
    if (!g || g.status !== "open") fail("This giveaway is already closed");
    for (let i = pool.length - 1; i > 0; i--) { const j = randomInt(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const winners = pool.slice(0, g.winnerCount);
    const credit = await prepareCredits(tx, db, winners.map((w) => w.userId));
    winners.forEach((w) => credit(w.userId, g.coins, "giveaway_prize", g.title, `g_${id}`));
    const names = winners.map((w) => w.name);
    tx.set(ref, { status: "finished", winners: names }, { merge: true });
    tx.set(db.collection("announcements").doc(`g_${id}`), { text: `🎁 ${g.title} winners: ${names.join(", ")} (${g.coins} coins each)`, createdAt: new Date() });
    return names;
  });
}

async function joinEvent(db, userId, data, kind, now) {
  const [col, entries, key] = kind === "tournament" ? ["tournaments", "tournamentEntries", "tournamentId"] : ["giveaways", "giveawayEntries", "giveawayId"];
  const id = docId(data.id);
  await db.runTransaction(async (tx) => {
    const event = (await tx.get(db.collection(col).doc(id))).data();
    const player = (await tx.get(db.collection("players").doc(userId))).data();
    const entry = db.collection(entries).doc(`${id}_${userId}`);
    const joined = (await tx.get(entry)).exists;
    if (!event || event.status !== "open" || (event.endsAt && event.endsAt <= now)) fail("This event is closed");
    if (!player) fail("Open the app once before joining");
    if (event.minRating && Number(player.rating ?? 1000) < event.minRating) fail(`Requires ${tierOf(event.minRating)} rank or higher`);
    if (!joined) tx.set(entry, { [key]: id, userId, name: player.displayName || "Player", points: 0, wins: 0, joinedAt: now });
  });
  return { joined: true };
}

async function events(db, userId, now) {
  const latest = async (col) => rows(await db.collection(col).orderBy("createdAt", "desc").limit(20).get());
  let tournaments = await latest("tournaments");
  for (const t of tournaments) if (t.status === "open" && t.endsAt <= now) await finishTournament(db, t.id);
  tournaments = await latest("tournaments");
  const mine = async (col, id) => (await db.collection(col).doc(`${id}_${userId}`).get()).data();
  return {
    tournaments: await Promise.all(tournaments.map(async (t) => {
      const entry = await mine("tournamentEntries", t.id);
      const top = t.status === "open" ? (await standings(db, t.id)).slice(0, 5).map((e) => ({ name: e.name, points: e.points })) : [];
      return { ...t, joined: !!entry, myPoints: entry?.points ?? 0, top };
    })),
    giveaways: await Promise.all((await latest("giveaways")).map(async (g) => ({ ...g, joined: !!(await mine("giveawayEntries", g.id)) }))),
    announcements: rows(await db.collection("announcements").orderBy("createdAt", "desc").limit(5).get()).map((a) => ({ id: a.id, text: a.text })),
  };
}

async function referrals(db, userId) {
  const count = async (field) => (await db.collection("players").where(field, "==", userId).count().get()).data().count;
  const mine = rows(await db.collection("rewards").where("userId", "==", userId).limit(200).get());
  const settings = await getSettings(db);
  return { level1: await count("referredBy"), level2: await count("referredBy2"),
    earned: mine.filter((r) => r.type.startsWith("referral")).reduce((s, r) => s + r.coins, 0), bonus1: settings.referralL1, bonus2: settings.referralL2 };
}

async function myRewards(db, userId) {
  const list = rows(await db.collection("rewards").where("userId", "==", userId).limit(200).get());
  const time = (r) => r.createdAt?.toMillis?.() ?? +new Date(r.createdAt);
  return { items: list.sort((a, b) => time(b) - time(a)).slice(0, 30).map((r) => ({ id: r.id, title: r.title, coins: r.coins, type: r.type })) };
}

const publicPlayer = (p) => ({ id: p.id, name: p.displayName || "Player", username: p.username || "", coins: p.coins || 0, rating: p.rating ?? 1000, tier: tierOf(p.rating ?? 1000), wins: p.wins || 0, losses: p.losses || 0, banned: !!p.banned });

const admin = {
  async stats(db, _d, now) {
    const count = async (q) => (await q.count().get()).data().count;
    const players = db.collection("players");
    return { users: await count(players), active24h: await count(players.where("lastSeenAt", ">=", now - DAY)),
      banned: await count(players.where("banned", "==", true)), matches: await count(db.collection("matches")) };
  },
  async players(db, d) {
    const q = String(d.search || "").trim();
    if (q) {
      if (/^\d{1,20}$/.test(q)) { const s = await db.collection("players").doc(q).get(); return { items: s.exists ? [publicPlayer({ id: q, ...s.data() })] : [] }; }
      return { items: rows(await db.collection("players").where("username", "==", q.replace(/^@/, "")).limit(10).get()).map(publicPlayer) };
    }
    return { items: rows(await db.collection("players").orderBy("lastSeenAt", "desc").limit(25).get()).map(publicPlayer) };
  },
  async ban(db, d) {
    const ref = db.collection("players").doc(docId(d.id));
    if (!(await ref.get()).exists) fail("Player not found");
    await ref.set({ banned: d.banned === true }, { merge: true });
    return { done: true };
  },
  async coins(db, d) {
    const id = docId(d.id), amount = int(d.amount, -100000, 100000, "Amount");
    const key = `adm_${typeof d.requestId === "string" && /^[\w-]{8,40}$/.test(d.requestId) ? d.requestId : randomUUID()}`;
    await db.runTransaction(async (tx) => {
      if (!(await tx.get(db.collection("players").doc(id))).exists) fail("Player not found");
      if ((await tx.get(db.collection("walletTransactions").doc(`${key}_${id}`))).exists) return;
      (await prepareCredits(tx, db, [id]))(id, amount, "admin_adjustment", "Admin reward", key);
    });
    return { done: true };
  },
  async rating(db, d) {
    const ref = db.collection("players").doc(docId(d.id));
    if (!(await ref.get()).exists) fail("Player not found");
    await ref.set({ rating: int(d.rating, 0, 5000, "Rating") }, { merge: true });
    return { done: true };
  },
  async battles(db) {
    const matches = rows(await db.collection("matches").orderBy("createdAt", "desc").limit(25).get());
    const live = rows(await db.collection("challenges").where("status", "in", ["open", "active", "fighting"]).limit(25).get());
    return { items: [
      ...live.map((c) => ({ id: c.id, line: `Challenge ${c.status} · ${c.stake} coins · ${c.creatorName}${c.opponentName ? " vs " + c.opponentName : ""}` })),
      ...matches.map((m) => ({ id: m.id, line: `${(m.userIds || []).join(" vs ")} · winner ${m.winner || "draw"} · ${m.reason}${m.capped ? " · daily cap" : ""}` })),
    ] };
  },
  async transactions(db) {
    const list = rows(await db.collection("walletTransactions").orderBy("createdAt", "desc").limit(40).get());
    return { items: list.map((t) => ({ id: t.id, line: `${t.userId} · ${t.type} · ${t.amount > 0 ? "+" : ""}${t.amount} · balance ${t.balanceAfter}` })) };
  },
  async createTournament(db, d, now) {
    const period = d.period === "monthly" ? "monthly" : "weekly";
    const tier = TIERS.find(([n]) => n === d.minTier) || TIERS[0];
    const prizes = Array.isArray(d.prizes) && d.prizes.length >= 1 && d.prizes.length <= 10 ? d.prizes.map((p) => int(p, 1, 100000, "Prize")) : fail("Enter 1 to 10 prizes");
    await db.collection("tournaments").doc(randomUUID()).set({ title: text(d.title, 60, "Title"), period, minRating: tier[1], minTier: tier[0], prizes,
      status: "open", createdAt: now, endsAt: now + (period === "monthly" ? 30 : 7) * DAY });
    return { done: true };
  },
  async finishTournament(db, d) { if (!(await finishTournament(db, d.id))) fail("This tournament is already closed"); return { done: true }; },
  async createGiveaway(db, d, now) {
    await db.collection("giveaways").doc(randomUUID()).set({ title: text(d.title, 60, "Title"), coins: int(d.coins, 1, 100000, "Coins"), winnerCount: int(d.winnerCount, 1, 50, "Winners"), status: "open", createdAt: now });
    return { done: true };
  },
  async draw(db, d) { return { winners: await drawGiveaway(db, d.id) }; },
  async cancelEvent(db, d) {
    const ref = db.collection(d.kind === "giveaway" ? "giveaways" : "tournaments").doc(docId(d.id));
    await db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).data()?.status !== "open") fail("This event is already closed");
      tx.set(ref, { status: "cancelled" }, { merge: true });
    });
    return { done: true };
  },
  async announce(db, d) {
    await db.collection("announcements").doc(randomUUID()).set({ text: text(d.text, 500, "Message"), createdAt: new Date() });
    return { done: true };
  },
  /** Sends one small batch per request so a serverless function does not time out. */
  async broadcast(db, d, _now, send) {
    const message = text(d.text, 500, "Message");
    let q = db.collection("players").orderBy("createdAt", "asc").limit(20);
    if (d.cursor) q = q.startAfter(await db.collection("players").doc(docId(d.cursor)).get());
    const batch = (await q.get()).docs;
    let sent = 0;
    for (const p of batch) if (!p.data().banned && (await send(p.id, message))) sent++;
    return { sent, nextCursor: batch.length === 20 ? batch.at(-1).id : null };
  },
  async settings(db, d) {
    if (d.values) {
      const limits = { winCoins: 1000, drawCoins: 1000, lossCoins: 1000, pairDailyCap: 100, referralL1: 10000, referralL2: 10000, maintenance: 1 };
      const next = {};
      for (const [k, max] of Object.entries(limits)) if (k in d.values) next[k] = int(d.values[k], 0, max, k);
      await db.collection("settings").doc("game").set(next, { merge: true });
    }
    return { settings: await getSettings(db) };
  },
};

export const PLATFORM_ACTIONS = ["events", "joinTournament", "joinGiveaway", "referrals", "rewards", "admin"];

export async function runPlatform(db, userId, action, data = {}, { isAdmin = false, send, now = Date.now() } = {}) {
  if (action === "events") return events(db, userId, now);
  if (action === "joinTournament") return joinEvent(db, userId, data, "tournament", now);
  if (action === "joinGiveaway") return joinEvent(db, userId, data, "giveaway", now);
  if (action === "referrals") return referrals(db, userId);
  if (action === "rewards") return myRewards(db, userId);
  if (!isAdmin) fail("Admin only");
  if (!Object.hasOwn(admin, data.op)) fail("Unknown admin action");
  return admin[data.op](db, data, now, send);
}
