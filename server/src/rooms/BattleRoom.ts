import { Room, Client, ServerError } from "@colyseus/core";
import { Schema, type, MapSchema } from "@colyseus/schema";
import { randomUUID } from "node:crypto";
import { recordMatch } from "../economy.js";
import { authenticate, Identity } from "../auth.js";
import { assertAllowed } from "../access.js";

class Fighter extends Schema {
  @type("string") userId = "";
  @type("string") nickname = "";
  @type("number") slot = 0;
  @type("number") x = 0;
  @type("number") hp = 100;
  @type("number") energy = 100;
  @type("boolean") blocking = false;
  @type("boolean") connected = true;
}
class ArenaState extends Schema {
  @type("string") phase = "waiting";
  @type({ map: Fighter }) players = new MapSchema<Fighter>();
  @type("number") timeLeft = 90;
  @type("string") winner = "";
  @type("string") reason = "";
}
const ATTACKS = {
  light: { cost: 5, damage: 8, range: 1.6, cooldown: 450 },
  heavy: { cost: 20, damage: 18, range: 1.8, cooldown: 1100 },
  special: { cost: 50, damage: 30, range: 2.6, cooldown: 3000 },
};

export class BattleRoom extends Room<ArenaState> {
  maxClients = 2;
  maxMessagesPerSecond = 30;
  private dir = new Map<string, number>();
  private readyAt = new Map<string, number>();
  private dodgeUntil = new Map<string, number>();

  protected matchId = randomUUID();
  private isPrivate = false;
  private saving?: Promise<void>;

  onCreate(options: any) {
    this.isPrivate = this.roomName === "private_duel";
    this.setState(new ArenaState());
    if (this.isPrivate || options?.private) this.setPrivate(true);
    this.onMessage("move", (c, d) => this.dir.set(c.sessionId, d === 1 || d === -1 ? d : 0));
    this.onMessage("block", (c, on) => { const f = this.state.players.get(c.sessionId); if (f) f.blocking = on === true; });
    this.onMessage("action", (c, kind) => this.act(c.sessionId, String(kind)));
    this.setSimulationInterval((dt) => this.tick(dt), 50);
  }

  async onAuth(_c: Client, options: any): Promise<Identity> {
    // Ranked seats come only from RankedQueue, which supplies the identity itself.
    if (this.roomName === "ranked_duel") throw new ServerError(403, "Use the ranked queue");
    const user = authenticate(options);
    if (!user) throw new ServerError(401, "Telegram authentication failed");
    await assertAllowed(user.id);
    return user;
  }

  onJoin(client: Client, _o: unknown, auth: Identity) {
    if ([...this.state.players.values()].some((f) => f.userId === auth.id)) throw new ServerError(409, "Already in this room");
    const f = new Fighter();
    f.userId = auth.id; f.nickname = auth.name;
    f.slot = [...this.state.players.values()].some((p) => p.slot === 0) ? 1 : 0;
    f.x = f.slot ? 2.1 : -2.1;
    this.state.players.set(client.sessionId, f);
    if (this.state.players.size === 2) { this.lock(); return this.begin(); }
  }

  protected begin(): void | Promise<void> { this.state.phase = "fighting"; }

  /** If both players are gone, nobody wins. */
  protected winnerAgainst(loser: Fighter): string {
    const other = [...this.state.players.values()].find((p) => p !== loser);
    return other?.connected ? other.userId : "";
  }

  async onLeave(client: Client, consented?: boolean) {
    const id = client.sessionId, f = this.state.players.get(id);
    if (!f) return;
    this.dir.set(id, 0); f.blocking = false; f.connected = false;
    if (this.state.phase === "waiting") { this.state.players.delete(id); return; }
    if (this.state.phase !== "fighting") return;
    try {
      if (consented) throw new Error("left");
      await this.allowReconnection(client, 15);
      f.connected = true;
    } catch {
      this.finish(this.winnerAgainst(f), "forfeit");
    }
  }

  private act(id: string, kind: string) {
    const me = this.state.players.get(id), now = Date.now();
    if (!me || this.state.phase !== "fighting" || me.blocking || now < (this.readyAt.get(id) || 0)) return;
    if (kind === "dodge") {
      if (me.energy < 15) return;
      me.energy -= 15; this.dodgeUntil.set(id, now + 350); this.readyAt.set(id, now + 700);
      this.broadcast("fx", { by: id, kind, damage: 0 });
      return;
    }
    if (!Object.hasOwn(ATTACKS, kind)) return;
    const a = ATTACKS[kind as keyof typeof ATTACKS];
    if (me.energy < a.cost) return;
    me.energy -= a.cost; this.readyAt.set(id, now + a.cooldown);
    let damage = 0;
    this.state.players.forEach((t, tid) => {
      if (tid === id || Math.abs(t.x - me.x) > a.range || now < (this.dodgeUntil.get(tid) || 0)) return;
      damage = t.blocking ? Math.ceil(a.damage * 0.2) : a.damage;
      t.hp = Math.max(0, t.hp - damage);
      if (t.hp === 0) this.finish(me.userId, "knockout");
    });
    this.broadcast("fx", { by: id, kind, damage });
  }

  private tick(dt: number) {
    if (this.state.phase !== "fighting") return;
    const s = dt / 1000;
    this.state.players.forEach((f, id) => {
      const min = f.slot ? -3.4 : -4, max = f.slot ? 4 : 3.4;
      let x = Math.max(min, Math.min(max, f.x + (f.blocking ? 0 : (this.dir.get(id) || 0) * 3 * s)));
      this.state.players.forEach((o) => { if (o !== f) x = f.slot ? Math.max(x, o.x + 0.9) : Math.min(x, o.x - 0.9); });
      f.x = x;
      f.energy = Math.min(100, f.energy + (f.blocking ? 3 : 9) * s);
    });
    this.state.timeLeft = Math.max(0, this.state.timeLeft - s);
    if (this.state.timeLeft === 0) {
      const [a, b] = [...this.state.players.values()];
      this.finish(a.hp === b.hp ? "" : a.hp > b.hp ? a.userId : b.userId, "timeout");
    }
  }

  protected finish(winner: string, reason: string) {
    if (this.state.phase === "finished") return;
    this.state.winner = winner; this.state.reason = reason; this.state.phase = "finished";
    this.saving = this.save(winner, reason);
  }

  protected async save(winner: string, reason: string) {
    const userIds = [...this.state.players.values()].map((p) => p.userId);
    if (userIds.some((id) => id.startsWith("demo-"))) return;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        // Private rooms pay nothing, so friends cannot farm coins.
        await recordMatch({ matchId: this.matchId, winner, reason, userIds, rewarded: !this.isPrivate, ranked: this.roomName === "ranked_duel" });
        return;
      } catch (error) {
        console.error(`Match ${this.matchId} save failed (attempt ${attempt}):`, error);
        await new Promise((ok) => setTimeout(ok, attempt * 1000));
      }
    }
  }

  async onDispose() { await this.saving; }
}
