import { Room, Client, ServerError } from "@colyseus/core";
import { authenticate, Identity } from "../auth.js";
import { assertAllowed } from "../access.js";
import { ChallengeError, createChallenge, acceptChallenge, cancelChallenge, listChallenges, expireChallenges } from "../challenges.js";

/** Request/response room for creating, accepting and cancelling challenges. */
export class ChallengeLobby extends Room {
  maxClients = 200;
  maxMessagesPerSecond = 5;
  private queue = new Map<string, Promise<void>>();

  onCreate() {
    this.onMessage("list", (c) => this.run(c));
    this.onMessage("create", (c, m) => this.run(c, (u) => createChallenge(u, m?.stake, m?.requestId)));
    this.onMessage("accept", (c, m) => this.run(c, (u) => acceptChallenge(u, String(m?.id))));
    this.onMessage("cancel", (c, m) => this.run(c, (u) => cancelChallenge(u.id, String(m?.id))));
  }

  async onAuth(_c: Client, options: any): Promise<Identity> {
    const user = authenticate(options);
    // Demo users have no wallet, so they cannot stake anything.
    if (!user || user.id.startsWith("demo-")) throw new ServerError(401, "Open through Telegram to use challenges");
    await assertAllowed(user.id);
    return user;
  }

  onLeave(client: Client) { this.queue.delete(client.sessionId); }

  /** One request at a time per player, in the order sent. */
  private run(client: Client, work?: (user: Identity) => Promise<unknown>) {
    const next = (this.queue.get(client.sessionId) || Promise.resolve()).then(() => this.handle(client, work));
    this.queue.set(client.sessionId, next);
  }

  private async handle(client: Client, work?: (user: Identity) => Promise<unknown>) {
    const user = client.auth as Identity;
    try {
      await assertAllowed(user.id);
      await expireChallenges();
      await work?.(user);
      client.send("list", await listChallenges(user.id));
    } catch (error) {
      if (!(error instanceof ChallengeError)) console.error("Challenge request failed:", error);
      client.send("problem", error instanceof ChallengeError ? error.message : "Challenges are unavailable right now");
    }
  }
}
