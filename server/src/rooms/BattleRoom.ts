import { Room, Client, ServerError } from "@colyseus/core";
import { Schema, type, MapSchema } from "@colyseus/schema";
import { randomUUID } from "node:crypto";
import { recordMatch } from "../economy.js";
import { authenticate, Identity } from "../auth.js";
import { assertAllowed } from "../access.js";
import { WEAPONS, weaponOf } from "../combat.js";
import { Watch } from "../anticheat.js";

class Fighter extends Schema {
  @type("string") userId = "";
  @type("string") nickname = "";
  @type("string") weapon = "sword";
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
export class BattleRoom extends Room<ArenaState> {
  maxClients = 2;
  maxMessagesPerSecond = 30;
  private dir = new Map<string, number>();
  private readyAt = new Map<string, number>();
  private dodgeUntil = new Map<string, number>();

  private strikes = new Map<string, { kind: "light" | "heavy" | "special"; at: number }>();
  private guardAt = new Map<string, number>();
  private combo = new Map<string, { n: number; at: number }>();

  protected matchId = randomUUID();
  private isPrivate = false;
  private saving?: Promise<void>;
  private watch = new Watch();

  private cheat(c: Client, reason: string) {
    this.watch.strike(c, this.state.players.get(c.sessionId)?.userId || "demo-unknown", reason);
  }

  onCreate(options: any) {
    this.isPrivate = this.roomName === "private_duel";
    this.setState(new ArenaState());
    if (this.isPrivate || options?.private) this.setPrivate(true);
    this.onMessage("move", (c, d) => {
      if (d !== 1 && d !== -1 && d !== 0) this.cheat(c, "impossible movement");
      this.dir.set(c.sessionId, d === 1 || d === -1 ? d : 0);
    });
    this.onMessage("block", (c, on) => { const f = this.state.players.get(c.sessionId); if (!f) return;
      const now = Date.now();
      // Only a fresh guard can parry, so tapping block repeatedly does not work.
      if (on === true && !f.blocking && now - (this.guardAt.get(c.sessionId) || 0) > 700) this.guardAt.set(c.sessionId, now);
      f.blocking = on === true;
    });
    this.onMessage("action", (c, kind) => {
      if (!["light", "heavy", "special", "dodge"].includes(kind)) return this.cheat(c, "unknown attack");
      this.act(c.sessionId, kind);
    });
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

  onJoin(client: Client, options: any, auth: Identity) {
    if ([...this.state.players.values()].some((f) => f.userId === auth.id)) throw new ServerError(409, "Already in this room");
    const f = new Fighter();
    f.weapon = weaponOf(options?.weapon); f.userId = auth.id; f.nickname = auth.name;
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
      if (consented || this.watch.kicked.has(id)) throw new Error("left");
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
      this.strikes.delete(id);
      me.x += me.slot ? 0.8 : -0.8; // hop back; tick() keeps it inside the ring
      this.broadcast("fx", { by: id, kind });
      return;
    }
    const moves = WEAPONS[me.weapon];
    if (!Object.hasOwn(moves, kind)) return;
    const k = kind as "light" | "heavy" | "special", a = moves[k];
    if (me.energy < a.cost) return;
    me.energy -= a.cost; this.readyAt.set(id, now + a.cooldown);
    this.strikes.set(id, { kind: k, at: now + a.windup });
    this.broadcast("fx", { by: id, kind });
  }

  /** A swing connects after its wind-up, so the other player can guard, dodge or interrupt it. */
  private land(id: string, kind: "light" | "heavy" | "special", now: number) {
    const me = this.state.players.get(id);
    if (!me) return;
    const a = WEAPONS[me.weapon][kind];
    this.state.players.forEach((t, tid) => {
      if (tid === id || this.state.phase !== "fighting" || Math.abs(t.x - me.x) > a.range || now < (this.dodgeUntil.get(tid) || 0)) return;
      if (t.blocking && now - (this.guardAt.get(tid) || 0) < 250) {
        this.readyAt.set(id, now + 1000); this.combo.delete(id);
        this.broadcast("hit", { to: id, result: "parry", damage: 0 });
        return;
      }
      let damage = Math.ceil(a.damage * (t.blocking ? 0.2 : 1)), result = t.blocking ? "block" : "hit";
      if (!t.blocking) {
        this.strikes.delete(tid);
        const last = this.combo.get(id), n = kind === "light" ? (last && now - last.at < 1000 ? last.n + 1 : 1) : 0;
        this.combo.set(id, { n: n % 3, at: now });
        if (n === 3) { damage = Math.ceil(damage * 1.6); result = "combo"; }
      }
      t.hp = Math.max(0, t.hp - damage);
      this.broadcast("hit", { to: tid, result, damage });
      if (t.hp === 0) this.finish(me.userId, "knockout");
    });
  }

  private tick(dt: number) {
    if (this.state.phase !== "fighting") return;
    const s = dt / 1000, now = Date.now();
    this.strikes.forEach((strike, id) => { if (now >= strike.at) { this.strikes.delete(id); this.land(id, strike.kind, now); } });
    if (this.state.phase !== "fighting") return;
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