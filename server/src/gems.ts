import { getFirestore } from "./firebase.js";
import { BOOSTS } from "./royale/sim.js";

/** Takes the price of a boost. Returns false if the player cannot pay. */
export async function spendGems(userId: string, boost: string, key: string, db: any = getFirestore()): Promise<boolean> {
  if (!Object.hasOwn(BOOSTS, boost)) return false;
  const price = (BOOSTS as any)[boost].gems;
  const player = db.collection("players").doc(userId), used = db.collection("gemSpends").doc(`${userId}_${key}`);
  return db.runTransaction(async (tx: any) => {
    if ((await tx.get(used)).exists) return true;
    const gems = Number((await tx.get(player)).data()?.gems || 0);
    if (gems < price) return false;
    tx.set(player, { gems: gems - price }, { merge: true });
    tx.create(used, { userId, boost, gems: price, createdAt: new Date() });
    return true;
  });
}
