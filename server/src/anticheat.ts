/**
 * The server already decides every hit, reward and balance. This records clients that send things the
 * real game never sends, so an admin can review them, and removes the ones that keep doing it.
 */
import { getFirestore } from "./firebase.js";

export const FLAG_AT = 5, KICK_AT = 25, KICK_CODE = 4003;

export async function flag(userId: string, reason: string, db?: any) {
  if (userId.startsWith("demo-")) return;
  try {
    db ||= getFirestore();
    const ref = db.collection("cheatFlags").doc(userId);
    await db.runTransaction(async (tx: any) => {
      const count = Number((await tx.get(ref)).data()?.count || 0) + 1;
      tx.set(ref, { userId, count, reason, updatedAt: Date.now() }, { merge: true });
    });
  } catch (error) { console.error("Could not record a cheat flag:", error instanceof Error ? error.message : error); }
}

/** One per room. */
export class Watch {
  private strikes = new Map<string, number>();
  readonly kicked = new Set<string>();

  strike(client: { sessionId: string; leave: (code: number) => void }, userId: string, reason: string) {
    const n = (this.strikes.get(client.sessionId) || 0) + 1;
    this.strikes.set(client.sessionId, n);
    if (n === FLAG_AT) void flag(userId, reason);
    if (n === KICK_AT) { this.kicked.add(client.sessionId); client.leave(KICK_CODE); }
  }
}

/** Far more head shots than a person manages: a reason to look, never an automatic ban. */
export const suspiciousAim = (hits: number, heads: number) => hits >= 20 && heads / hits >= 0.75;
