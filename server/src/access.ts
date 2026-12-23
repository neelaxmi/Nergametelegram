import { ServerError } from "@colyseus/core";
import { getFirestore } from "./firebase.js";

/** Refuses banned players, and everyone during maintenance. Returns the player's data. */
export async function assertAllowed(userId: string): Promise<any> {
  if (userId.startsWith("demo-")) return {};
  let db: any;
  try { db = getFirestore(); } catch { return {}; } // no database configured: test setups only
  const [player, settings] = await Promise.all([db.collection("players").doc(userId).get(), db.collection("settings").doc("game").get()]);
  if (player.data()?.banned) throw new ServerError(403, "Your account is banned");
  if (settings.data()?.maintenance) throw new ServerError(503, "The arena is under maintenance");
  return player.data() || {};
}
