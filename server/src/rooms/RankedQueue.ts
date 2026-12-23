import { Room, Client, ServerError, matchMaker } from "@colyseus/core";
import { authenticate, Identity } from "../auth.js";
import { assertAllowed } from "../access.js";

type Waiting = { client: Client; user: Identity; rating: number; since: number; weapon?: string };

/** Players wait here; the server alone decides who meets whom. */
export class RankedQueue extends Room {
  maxClients = 200;
  private waiting: Waiting[] = [];

  onCreate() { this.setSimulationInterval(() => this.pair(), 1000); }

  async onAuth(_c: Client, options: any) {
    const user = authenticate(options);
    if (!user) throw new ServerError(401, "Telegram authentication failed");
    if (user.id.startsWith("demo-")) return { user, rating: 1000 };
    const data = await assertAllowed(user.id);
    return { user, rating: Number(data.rating ?? 1000) };
  }

  onJoin(client: Client, options: any, auth: { user: Identity; rating: number }) {
    if (this.waiting.some((w) => w.user.id === auth.user.id)) throw new ServerError(409, "Already searching");
    this.waiting.push({ client, ...auth, since: Date.now(), weapon: options?.weapon });
  }

  onLeave(client: Client) { this.waiting = this.waiting.filter((w) => w.client !== client); }

  private async pair() {
    const now = Date.now();
    for (const a of [...this.waiting]) {
      if (!this.waiting.includes(a)) continue;
      // Range starts at 100, widens by 50 every 5 s, and stops at 400.
      const range = Math.min(400, 100 + Math.floor((now - a.since) / 5000) * 50);
      const b = this.waiting.find((w) => w !== a && Math.abs(w.rating - a.rating) <= range);
      if (!b) continue;
      this.waiting = this.waiting.filter((w) => w !== a && w !== b);
      try {
        const room = await matchMaker.createRoom("ranked_duel", {});
        for (const w of [a, b]) w.client.send("seat", await matchMaker.reserveSeatFor(room, { weapon: w.weapon }, w.user));
      } catch (error) {
        console.error("Pairing failed:", error);
        for (const w of [a, b]) w.client.leave(4000);
      }
    }
  }
}