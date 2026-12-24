/**
 * Team battle entry coins. Everyone pays the same fee, the winning team shares the pot equally.
 * Coins are free in-game points: they cannot be bought, deposited or cashed out.
 *
 * fighting -> settled | refunded
 */
import { getFirestore, admin } from "./firebase.js";

export const MIN_FEE = 10, MAX_FEE = 500, MAX_TEAM = 10;
export const TEAM_FIGHT_MS = 5 * 60_000; // longer than any fight; only a crashed server reaches it

type Teams = [string[], string[]];
type TeamMatch = { teams: { a: string[]; b: string[] }; fee: number; status: string; deadline: number | null };

const matchRef = (db: any, id: string) => db.collection("teamMatches").doc(id);

async function readWallet(tx: any, db: any, userId: string) {
  const playerRef = db.collection("players").doc(userId), walletRef = db.collection("wallets").doc(userId);
  const player = (await tx.get(playerRef)).data() || {}, wallet = (await tx.get(walletRef)).data();
  return { userId, playerRef, walletRef, coins: Number(wallet?.coins ?? player.coins ?? 0) };
}

/** Call only after every read in the transaction. */
function move(tx: any, db: any, w: Awaited<ReturnType<typeof readWallet>>, amount: number, type: string, matchId: string) {
  const balance = w.coins + amount, at = admin.firestore.FieldValue.serverTimestamp();
  tx.set(w.playerRef, { coins: balance, updatedAt: at }, { merge: true });
  tx.set(w.walletRef, { coins: balance, updatedAt: at }, { merge: true });
  // create() fails if this entry exists, a second guard against paying twice.
  tx.create(db.collection("walletTransactions").doc(`${matchId}_${w.userId}_${type}`),
    { userId: w.userId, type, amount, balanceAfter: balance, matchId, createdAt: at });
}

export async function balanceOf(userId: string, db: any = getFirestore()): Promise<number> {
  return db.runTransaction(async (tx: any) => (await readWallet(tx, db, userId)).coins);
}

/** Takes every entry fee together, or none. Returns the users who cannot pay. */
export async function startTeamMatch(id: string, fee: number, teams: Teams, now = Date.now(), db: any = getFirestore(), lasts = TEAM_FIGHT_MS): Promise<{ ok: boolean; short: string[] }> {
  const [a, b] = teams, all = [...a, ...b];
  if (!Number.isInteger(fee) || fee < MIN_FEE || fee > MAX_FEE) return { ok: false, short: [] };
  if (!a.length || a.length !== b.length || a.length > MAX_TEAM || new Set(all).size !== all.length) return { ok: false, short: [] };
  return db.runTransaction(async (tx: any) => {
    if ((await tx.get(matchRef(db, id))).exists) return { ok: false, short: [] };
    const wallets = [];
    for (const userId of all) wallets.push(await readWallet(tx, db, userId));
    const short = wallets.filter((w) => w.coins < fee).map((w) => w.userId);
    if (short.length) return { ok: false, short };
    for (const w of wallets) move(tx, db, w, -fee, "team_entry", id);
    tx.set(matchRef(db, id), { teams: { a, b }, fee, status: "fighting", deadline: now + lasts, createdAt: admin.firestore.FieldValue.serverTimestamp() });
    return { ok: true, short: [] };
  });
}

/** Reads wallets first, so it must be the only writer in `tx`. */
async function close(tx: any, db: any, id: string, m: TeamMatch, winner: 0 | 1 | -1) {
  const paid = winner < 0 ? [...m.teams.a, ...m.teams.b] : winner === 0 ? m.teams.a : m.teams.b;
  // Teams are equal, so each winner gets their fee back plus one opponent's fee.
  const amount = winner < 0 ? m.fee : m.fee * 2;
  const wallets = [];
  for (const userId of paid) wallets.push(await readWallet(tx, db, userId));
  for (const w of wallets) move(tx, db, w, amount, winner < 0 ? "team_refund" : "team_prize", id);
  tx.set(matchRef(db, id), { status: winner < 0 ? "refunded" : "settled", winner, deadline: null }, { merge: true });
}

/** `winner` is 0 or 1, or -1 to refund everyone. Returns false if already closed. */
export async function settleTeamMatch(id: string, winner: 0 | 1 | -1, db: any = getFirestore()): Promise<boolean> {
  return db.runTransaction(async (tx: any) => {
    const m = (await tx.get(matchRef(db, id))).data() as TeamMatch | undefined;
    if (!m || m.status !== "fighting") return false;
    await close(tx, db, id, m, winner);
    return true;
  });
}

/** Refunds matches lost to a server crash. Safe to run repeatedly. */
export async function expireTeamMatches(now = Date.now(), db: any = getFirestore()): Promise<number> {
  const due = await db.collection("teamMatches").where("deadline", "<=", now).limit(20).get();
  let count = 0;
  for (const doc of due.docs) {
    count += await db.runTransaction(async (tx: any) => {
      const m = (await tx.get(matchRef(db, doc.id))).data() as TeamMatch | undefined;
      if (!m || m.status !== "fighting" || m.deadline === null || m.deadline > now) return 0;
      await close(tx, db, doc.id, m, -1);
      return 1;
    });
  }
  return count;
}
