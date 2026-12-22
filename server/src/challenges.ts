/**
 * Prize Challenges: two players stake virtual coins, the winner takes the pot.
 * Every coin movement happens in one Firestore transaction together with the status change,
 * so a stake can be paid out or refunded only once.
 *
 * open -> active -> fighting -> settled | refunded
 * open -> cancelled | expired          active/fighting past deadline -> expired
 */
import { randomUUID } from "node:crypto";
import { getFirestore, admin } from "./firebase.js";

export const MIN_STAKE = 10, MAX_STAKE = 500, MAX_LIVE = 3;
export const OPEN_MS = 30 * 60_000;   // waiting for an opponent
export const ACTIVE_MS = 10 * 60_000; // accepted, fight not started
export const FIGHT_MS = 5 * 60_000;   // longer than any fight; only a crashed server reaches it

export class ChallengeError extends Error {}

type Challenge = {
  creatorId: string; creatorName: string; opponentId: string; opponentName: string;
  stake: number; status: string; live: string[]; deadline: number | null; roomId: string; winner: string;
};

const challengeRef = (db: any, id: string) => {
  if (!/^[\w-]{1,64}$/.test(id)) throw new ChallengeError("Challenge not found");
  return db.collection("challenges").doc(id);
};

async function readWallet(tx: any, db: any, userId: string) {
  const playerRef = db.collection("players").doc(userId), walletRef = db.collection("wallets").doc(userId);
  const player = (await tx.get(playerRef)).data() || {}, wallet = (await tx.get(walletRef)).data();
  return { userId, playerRef, walletRef, coins: Number(wallet?.coins ?? player.coins ?? 0) };
}

/** Call only after every read in the transaction. */
function move(tx: any, db: any, w: Awaited<ReturnType<typeof readWallet>>, amount: number, type: string, challengeId: string) {
  const balance = w.coins + amount, at = admin.firestore.FieldValue.serverTimestamp();
  tx.set(w.playerRef, { coins: balance, updatedAt: at }, { merge: true });
  tx.set(w.walletRef, { coins: balance, updatedAt: at }, { merge: true });
  // create() fails if this entry exists, a second guard against paying twice.
  tx.create(db.collection("walletTransactions").doc(`${challengeId}_${w.userId}_${type}`),
    { userId: w.userId, type, amount, balanceAfter: balance, challengeId, createdAt: at });
}

/** Ends a challenge and returns every stake held. Reads wallets first, so it must be the only writer in `tx`. */
async function refund(tx: any, db: any, ref: any, c: Challenge, status: string) {
  const held = c.opponentId ? [c.creatorId, c.opponentId] : [c.creatorId];
  const wallets = [];
  for (const id of held) wallets.push(await readWallet(tx, db, id));
  for (const w of wallets) move(tx, db, w, c.stake, "challenge_refund", ref.id);
  tx.set(ref, { status, live: [], deadline: null }, { merge: true });
}

async function assertUnderLimit(tx: any, db: any, userId: string) {
  const mine = await tx.get(db.collection("challenges").where("live", "array-contains", userId));
  if (mine.docs.length >= MAX_LIVE) throw new ChallengeError(`You already have ${MAX_LIVE} challenges in progress`);
}

/** `requestId` comes from the client, so a retried request cannot charge twice. */
export async function createChallenge(user: { id: string; name: string }, stake: unknown, requestId: unknown, now = Date.now(), db: any = getFirestore()): Promise<string> {
  if (typeof stake !== "number" || !Number.isInteger(stake) || stake < MIN_STAKE || stake > MAX_STAKE)
    throw new ChallengeError(`Stake must be a whole number from ${MIN_STAKE} to ${MAX_STAKE}`);
  const key = typeof requestId === "string" && /^[\w-]{8,40}$/.test(requestId) ? requestId : randomUUID();
  const id = `${user.id}_${key}`.slice(0, 64), ref = challengeRef(db, id);
  return db.runTransaction(async (tx: any) => {
    if ((await tx.get(ref)).exists) return id;
    await assertUnderLimit(tx, db, user.id);
    const w = await readWallet(tx, db, user.id);
    if (w.coins < stake) throw new ChallengeError("Not enough coins");
    move(tx, db, w, -stake, "challenge_stake", id);
    tx.set(ref, { creatorId: user.id, creatorName: user.name, opponentId: "", opponentName: "", stake, status: "open",
      live: [user.id], deadline: now + OPEN_MS, roomId: "", winner: "", createdAt: admin.firestore.FieldValue.serverTimestamp() });
    return id;
  });
}

export async function acceptChallenge(user: { id: string; name: string }, id: string, now = Date.now(), db: any = getFirestore()): Promise<void> {
  const ref = challengeRef(db, id);
  const error = await db.runTransaction(async (tx: any) => {
    const c = (await tx.get(ref)).data() as Challenge | undefined;
    if (!c) return "Challenge not found";
    if (c.opponentId === user.id && c.status === "active") return ""; // retry
    if (c.creatorId === user.id) return "You cannot accept your own challenge";
    if (c.status !== "open") return "This challenge is no longer open";
    if (c.deadline! <= now) { await refund(tx, db, ref, c, "expired"); return "This challenge has expired"; }
    await assertUnderLimit(tx, db, user.id);
    const w = await readWallet(tx, db, user.id);
    if (w.coins < c.stake) return "Not enough coins";
    move(tx, db, w, -c.stake, "challenge_stake", id);
    tx.set(ref, { opponentId: user.id, opponentName: user.name, status: "active", live: [c.creatorId, user.id], deadline: now + ACTIVE_MS }, { merge: true });
    return "";
  });
  // Thrown outside the transaction so that an expiry refund is still committed.
  if (error) throw new ChallengeError(error);
}

export async function cancelChallenge(userId: string, id: string, db: any = getFirestore()): Promise<void> {
  const ref = challengeRef(db, id);
  await db.runTransaction(async (tx: any) => {
    const c = (await tx.get(ref)).data() as Challenge | undefined;
    if (!c || c.creatorId !== userId) throw new ChallengeError("Challenge not found");
    if (c.status === "cancelled") return;
    if (c.status !== "open") throw new ChallengeError("Only an open challenge can be cancelled");
    await refund(tx, db, ref, c, "cancelled");
  });
}

/** The game room claims the challenge before the fight begins. Only one room can succeed. */
export async function startChallenge(id: string, roomId: string, userIds: string[], now = Date.now(), db: any = getFirestore()): Promise<boolean> {
  const ref = challengeRef(db, id);
  return db.runTransaction(async (tx: any) => {
    const c = (await tx.get(ref)).data() as Challenge | undefined;
    if (!c || c.status !== "active" || c.deadline! <= now) return false;
    if (userIds.length !== 2 || !userIds.includes(c.creatorId) || !userIds.includes(c.opponentId)) return false;
    tx.set(ref, { status: "fighting", roomId, deadline: now + FIGHT_MS }, { merge: true });
    return true;
  });
}

/** Pays the pot to the winner, or returns both stakes when `winner` is empty. Returns false if already closed. */
export async function settleChallenge(id: string, roomId: string, winner: string, db: any = getFirestore()): Promise<boolean> {
  const ref = challengeRef(db, id);
  return db.runTransaction(async (tx: any) => {
    const c = (await tx.get(ref)).data() as Challenge | undefined;
    if (!c || c.status !== "fighting" || c.roomId !== roomId) return false;
    if (!winner) { await refund(tx, db, ref, c, "refunded"); return true; }
    if (winner !== c.creatorId && winner !== c.opponentId) return false;
    const w = await readWallet(tx, db, winner);
    move(tx, db, w, c.stake * 2, "challenge_prize", id);
    tx.set(ref, { status: "settled", winner, live: [], deadline: null }, { merge: true });
    return true;
  });
}

/** Refunds everything past its deadline. Safe to run repeatedly and from several processes. */
export async function expireChallenges(now = Date.now(), db: any = getFirestore()): Promise<number> {
  const due = await db.collection("challenges").where("deadline", "<=", now).limit(50).get();
  let count = 0;
  for (const doc of due.docs) {
    const ref = challengeRef(db, doc.id);
    count += await db.runTransaction(async (tx: any) => {
      const c = (await tx.get(ref)).data() as Challenge | undefined;
      if (!c || c.deadline === null || c.deadline > now) return 0;
      await refund(tx, db, ref, c, "expired");
      return 1;
    });
  }
  return count;
}

export async function listChallenges(userId: string, now = Date.now(), db: any = getFirestore()) {
  const col = db.collection("challenges");
  const [open, mine] = await Promise.all([
    col.where("status", "==", "open").limit(30).get(),
    col.where("live", "array-contains", userId).get(),
  ]);
  // Opponent and creator IDs are Telegram IDs, so they are not sent to other players.
  const view = (d: any) => {
    const c = d.data() as Challenge;
    return { id: d.id as string, stake: c.stake, status: c.status, creator: c.creatorName, opponent: c.opponentName, mine: c.creatorId === userId };
  };
  return {
    open: open.docs.filter((d: any) => d.data().creatorId !== userId && d.data().deadline > now).map(view),
    mine: mine.docs.map(view),
  };
}
