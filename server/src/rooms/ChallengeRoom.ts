import { Client, ServerError } from "@colyseus/core";
import { BattleRoom } from "./BattleRoom.js";
import { Identity } from "../auth.js";
import { getFirestore } from "../firebase.js";
import { startChallenge, settleChallenge } from "../challenges.js";
import { recordMatch } from "../economy.js";

/** A normal server-controlled duel that only the two challenge players can enter. */
export class ChallengeRoom extends BattleRoom {
  private challengeId = "";

  onCreate(options: { challengeId?: string }) {
    // Not marked private: joinOrCreate must find it for the second player. onAuth keeps others out.
    super.onCreate({});
    this.challengeId = String(options?.challengeId || "");
  }

  async onAuth(c: Client, options: any): Promise<Identity> {
    const user = super.onAuth(c, options) as Identity;
    if (!/^[\w-]{1,64}$/.test(this.challengeId)) throw new ServerError(404, "Challenge not found");
    const data = (await getFirestore().collection("challenges").doc(this.challengeId).get()).data();
    if (!data || data.status !== "active" || data.deadline <= Date.now() || ![data.creatorId, data.opponentId].includes(user.id))
      throw new ServerError(403, "You cannot enter this challenge");
    return user;
  }

  protected async begin() {
    this.state.phase = "starting";
    const fighters = [...this.state.players.values()];
    let started = false;
    try { started = await startChallenge(this.challengeId, this.roomId, fighters.map((f) => f.userId)); }
    catch (error) { console.error(`Challenge ${this.challengeId} could not start:`, error); }
    if (!started) {
      // Stakes stay held; the players can retry until the deadline refunds them.
      this.state.phase = "finished"; this.state.reason = "unavailable";
      return;
    }
    this.state.phase = "fighting";
    const gone = fighters.find((f) => !f.connected);
    if (gone) this.finish(this.winnerAgainst(gone), "forfeit");
  }

  /** A server restart is nobody's loss: refund both. */
  onBeforeShutdown() {
    if (this.state.phase === "fighting") this.finish("", "server_shutdown");
    super.onBeforeShutdown();
  }

  protected async save(winner: string, reason: string) {
    const userIds = [...this.state.players.values()].map((p) => p.userId);
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await settleChallenge(this.challengeId, this.roomId, winner);
        // History and win/loss only. No match reward, so the pot is the whole prize.
        if (reason !== "server_shutdown")
          await recordMatch({ matchId: this.matchId, winner, reason, userIds, rewarded: false });
        return;
      } catch (error) {
        console.error(`Challenge ${this.challengeId} settlement failed (attempt ${attempt}):`, error);
        await new Promise((ok) => setTimeout(ok, attempt * 1000));
      }
    }
  }
}
