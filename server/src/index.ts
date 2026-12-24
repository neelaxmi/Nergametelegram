import "dotenv/config";
import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { BattleRoom } from "./rooms/BattleRoom.js";
import { RankedQueue } from "./rooms/RankedQueue.js";
import { ChallengeLobby } from "./rooms/ChallengeLobby.js";
import { ChallengeRoom } from "./rooms/ChallengeRoom.js";
import { expireChallenges } from "./challenges.js";
import { RoyaleRoom, RoyaleList } from "./rooms/RoyaleRoom.js";
import { expireTeamMatches } from "./teams.js";
import { getFirestore, getRealtimeDatabase } from "./firebase.js";

const port = Number(process.env.PORT || 2567);
try {
  getFirestore();
  getRealtimeDatabase();
  console.log("Firebase Admin connected (Firestore + Realtime Database).");
} catch (error) {
  console.warn("Firebase is not ready; persistent game services are disabled:", error instanceof Error ? error.message : error);
}

const gameServer = new Server({ transport: new WebSocketTransport() });
gameServer.define("ranked_duel", BattleRoom);
gameServer.define("ranked_queue", RankedQueue);
gameServer.define("casual_duel", BattleRoom);
gameServer.define("private_duel", BattleRoom);
gameServer.define("challenge_lobby", ChallengeLobby);
gameServer.define("challenge_duel", ChallengeRoom).filterBy(["challengeId"]);
gameServer.define("royale", RoyaleRoom);
gameServer.define("royale_list", RoyaleList);
await gameServer.listen(port);
console.log(`Crypto Battle Arena Colyseus server listening on port ${port}`);

// Refunds expired challenges even when nobody has the lobby open.
setInterval(() => {
  try { expireChallenges().catch((error) => console.error("Challenge expiry failed:", error));
    expireTeamMatches().catch((error) => console.error("Team match expiry failed:", error)); }
  catch { /* Firebase is not configured. */ }
}, 60_000).unref();
