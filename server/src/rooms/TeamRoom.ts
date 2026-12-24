import { Room, Client, ServerError } from "@colyseus/core";
import { Schema, type, MapSchema } from "@colyseus/schema";
import { randomUUID } from "node:crypto";
import { authenticate, Identity } from "../auth.js";
import { assertAllowed } from "../access.js";
import { WEAPONS, weaponOf } from "../combat.js";
import { MIN_FEE, MAX_FEE, MAX_TEAM, balanceOf, startTeamMatch, settleTeamMatch } from "../teams.js";

export const FIELD_W = 30, FIELD_H = 20, FIGHT_SECONDS = 120;
const SPEED = 4.5, REACH = 1.2;
type Kind = "light" | "heavy" | "special";

/** Telegram ids stay on the server; players only see nicknames. */
class Member extends Schema {
  @type("string") nickname = "";
  @type("string") weapon = "sword";
  @type("number") team = 0;
  @type("number") x = 0;
  @type("number") y = 0;
  @type("number") face = 0;
  @type("number") hp = 100;
  @type("number") energy = 100;
  @type("number") kills = 0;
  @type("boolean") blocking = false;
  @type("boolean") ready = false;
  @type("boolean") connected = true;
  @type("boolean") bot = false;
}
class TeamState extends Schema {
  @type("string") phase = "lobby";
  @type("string") host = "";
  @type("number") size = 2;
  @type("number") fee = 0;
  @type("number") timeLeft = FIGHT_SECONDS;
  @type("number") winner = -1;
  @type("string") reason = "";
  @type({ map: Member }) players = new MapSchema<Member>();
}

export class TeamRoom extends Room<TeamState> {
  maxClients = MAX_TEAM * 2;
  maxMessagesPerSecond = 40;
  private users = new Map<string, string>(); // session -> user id
  private dir = new Map<string, { x: number; y: number }>();
  private readyAt = new Map<string, number>();
  private dodgeUntil = new Map<string, number>();
  private strikes = new Map<string, { kind: Kind; at: number; target: string }>();
  private matchId = `team_${randomUUID()}`;
  private charged = false;
  private saving?: Promise<void>;
  private bots = 0;

  onCreate(options: any) {
    const size = Number(options?.size), fee = Number(options?.fee);
    if (!Number.isInteger(size) || size < 1 || size > MAX_TEAM) throw new ServerError(400, `Team size must be 1 to ${MAX_TEAM}`);
    if (!Number.isInteger(fee) || (fee !== 0 && (fee < MIN_FEE || fee > MAX_FEE))) throw new ServerError(400, `Entry must be 0, or ${MIN_FEE} to ${MAX_FEE} coins`);
    this.setState(new TeamState());
    this.state.size = size; this.state.fee = fee;
    this.setPrivate(true); // friends join with the code

    const lobby = (fn: (m: Member, id: string, data: any) => void) => (c: Client, data: any) => {
      const m = this.state.players.get(c.sessionId);
      if (m && this.state.phase === "lobby") { fn(m, c.sessionId, data); this.tryStart(); }
    };
    this.onMessage("team", lobby((m, _id, t) => { if ((t === 0 || t === 1) && t !== m.team && this.count(t) < this.state.size) { m.team = t; m.ready = false; } }));
    this.onMessage("ready", lobby((m, _id, on) => { m.ready = on === true; }));
    this.onMessage("weapon", lobby((m, _id, w) => { m.weapon = weaponOf(w); }));
    // Practice bots are only for free matches, so nobody can win coins from a bot.
    this.onMessage("bots", lobby((_m, id) => { if (id === this.state.host && this.state.fee === 0) this.fillBots(); }));

    this.onMessage("move", (c, d) => {
      const x = Number(d?.x) || 0, y = Number(d?.y) || 0, len = Math.hypot(x, y);
      this.dir.set(c.sessionId, len > 1 ? { x: x / len, y: y / len } : { x, y });
    });
    this.onMessage("block", (c, on) => { const m = this.state.players.get(c.sessionId); if (m) m.blocking = on === true && m.hp > 0; });
    this.onMessage("action", (c, kind) => this.act(c.sessionId, String(kind)));
    this.setSimulationInterval((dt) => this.tick(dt), 50);
  }

  async onAuth(_c: Client, options: any): Promise<Identity> {
    const user = authenticate(options);
    if (!user) throw new ServerError(401, "Telegram authentication failed");
    if (user.id.startsWith("demo-")) {
      if (this.state.fee > 0) throw new ServerError(401, "Open through Telegram to play for coins");
      return user;
    }
    await assertAllowed(user.id);
    if (this.state.fee > 0 && (await balanceOf(user.id)) < this.state.fee) throw new ServerError(402, `You need ${this.state.fee} coins to enter`);
    return user;
  }

  onJoin(client: Client, options: any, auth: Identity) {
    if (this.state.phase !== "lobby") throw new ServerError(409, "This battle has already started");
    if ([...this.users.values()].includes(auth.id)) throw new ServerError(409, "Already in this room");
    if (this.state.players.size >= this.state.size * 2 && !this.removeBot()) throw new ServerError(409, "Both teams are full");
    const m = new Member();
    m.nickname = auth.name.slice(0, 16); m.weapon = weaponOf(options?.weapon);
    m.team = this.count(0) <= this.count(1) && this.count(0) < this.state.size ? 0 : 1;
    this.users.set(client.sessionId, auth.id);
    this.state.players.set(client.sessionId, m);
    if (!this.state.host) this.state.host = client.sessionId;
  }

  async onLeave(client: Client, consented?: boolean) {
    const id = client.sessionId, m = this.state.players.get(id);
    if (!m) return;
    this.dir.delete(id); m.blocking = false; m.connected = false;
    if (this.state.phase === "lobby") return this.drop(id);
    if (this.state.phase === "finished") return;
    try {
      if (consented) throw new Error("left");
      await this.allowReconnection(client, 15);
      m.connected = true;
    } catch {
      // The entry stays in the pot; the fighter is out.
      if (this.state.phase === "lobby") return this.drop(id);
      m.hp = 0; this.strikes.delete(id); this.checkWin();
    }
  }

  private drop(id: string) {
    this.state.players.delete(id); this.users.delete(id);
    if (this.state.host === id) this.state.host = [...this.users.keys()][0] || "";
  }

  private count(team: number) { return [...this.state.players.values()].filter((m) => m.team === team).length; }

  private fillBots() {
    for (const team of [0, 1]) while (this.count(team) < this.state.size) {
      const m = new Member(), n = ++this.bots;
      m.nickname = `Bot ${n}`; m.bot = true; m.ready = true; m.team = team; m.weapon = ["sword", "axe", "spear"][n % 3];
      this.state.players.set(`bot${n}`, m);
    }
  }
  private removeBot() {
    const bot = [...this.state.players.entries()].find(([, m]) => m.bot);
    if (bot) this.state.players.delete(bot[0]);
    return !!bot;
  }

  private tryStart() {
    const all = [...this.state.players.values()];
    if (this.state.phase !== "lobby" || this.count(0) !== this.state.size || this.count(1) !== this.state.size) return;
    if (!all.every((m) => m.ready && m.connected)) return;
    this.state.phase = "starting";
    this.saving = this.start().catch((error) => { console.error(`Team match ${this.matchId} could not start:`, error); this.backToLobby("Could not take the entry coins. Please try again."); });
  }

  private backToLobby(note: string) {
    this.state.phase = "lobby";
    this.state.players.forEach((m, id) => { if (!m.bot) m.ready = false; if (!m.connected) this.drop(id); });
    this.broadcast("note", note);
  }

  private async start() {
    await this.lock();
    if (this.state.fee > 0) {
      const teams: [string[], string[]] = [[], []];
      this.state.players.forEach((m, id) => teams[m.team].push(this.users.get(id)!));
      const result = await startTeamMatch(this.matchId, this.state.fee, teams);
      if (!result.ok) {
        await this.unlock();
        const names = [...this.users].filter(([, u]) => result.short.includes(u)).map(([s]) => this.state.players.get(s)?.nickname);
        return this.backToLobby(names.length ? `Not enough coins: ${names.join(", ")}` : "Could not start. Check that the teams are full.");
      }
      this.charged = true;
    }
    const placed = [0, 0];
    this.state.players.forEach((m) => {
      const i = placed[m.team]++;
      m.x = m.team ? FIELD_W - 3 : 3; m.y = (FIELD_H / (this.state.size + 1)) * (i + 1); m.face = m.team ? Math.PI : 0;
      if (!m.connected) m.hp = 0;
    });
    this.state.phase = "fighting";
    this.checkWin();
  }

  private act(id: string, kind: string) {
    const me = this.state.players.get(id), now = Date.now();
    if (!me || me.hp <= 0 || this.state.phase !== "fighting" || me.blocking || now < (this.readyAt.get(id) || 0)) return;
    if (kind === "dodge") {
      if (me.energy < 15) return;
      me.energy -= 15; this.dodgeUntil.set(id, now + 350); this.readyAt.set(id, now + 700); this.strikes.delete(id);
      const d = this.dir.get(id);
      const [dx, dy] = d && (d.x || d.y) ? [d.x, d.y] : [-Math.cos(me.face), -Math.sin(me.face)];
      this.place(me, me.x + dx * 1.8, me.y + dy * 1.8);
      return;
    }
    if (!Object.hasOwn(WEAPONS[me.weapon], kind)) return;
    const k = kind as Kind, a = WEAPONS[me.weapon][k];
    if (me.energy < a.cost) return;
    me.energy -= a.cost; this.readyAt.set(id, now + a.cooldown);
    const target = this.nearest(me, a.range * REACH + 1);
    if (target) { const t = this.state.players.get(target)!; me.face = Math.atan2(t.y - me.y, t.x - me.x); }
    this.strikes.set(id, { kind: k, at: now + a.windup, target });
    this.broadcast("fx", { by: id, kind });
  }

  private nearest(me: Member, within: number) {
    let best = "", dist = within;
    this.state.players.forEach((t, id) => {
      const d = Math.hypot(t.x - me.x, t.y - me.y);
      if (t.team !== me.team && t.hp > 0 && d <= dist) { best = id; dist = d; }
    });
    return best;
  }

  /** A swing connects after its wind-up, so it can be blocked or dodged. */
  private land(id: string, strike: { kind: Kind; target: string }, now: number) {
    const me = this.state.players.get(id), t = this.state.players.get(strike.target);
    if (!me || !t || me.hp <= 0 || t.hp <= 0 || now < (this.dodgeUntil.get(strike.target) || 0)) return;
    const a = WEAPONS[me.weapon][strike.kind];
    if (Math.hypot(t.x - me.x, t.y - me.y) > a.range * REACH) return;
    const damage = Math.ceil(a.damage * (t.blocking ? 0.2 : 1));
    t.hp = Math.max(0, t.hp - damage);
    this.broadcast("hit", { to: strike.target, damage });
    if (t.hp === 0) { me.kills++; t.blocking = false; this.strikes.delete(strike.target); this.checkWin(); }
  }

  private place(m: Member, x: number, y: number) {
    m.x = Math.max(0.6, Math.min(FIELD_W - 0.6, x));
    m.y = Math.max(0.6, Math.min(FIELD_H - 0.6, y));
  }

  private think(id: string, m: Member) {
    const target = this.nearest(m, Infinity), t = this.state.players.get(target);
    if (!t) return void this.dir.set(id, { x: 0, y: 0 });
    const dx = t.x - m.x, dy = t.y - m.y, d = Math.hypot(dx, dy) || 1;
    const near = d < WEAPONS[m.weapon].light.range;
    this.dir.set(id, near ? { x: 0, y: 0 } : { x: (dx / d) * 0.75, y: (dy / d) * 0.75 });
    m.face = Math.atan2(dy, dx);
    if (near && Math.random() < 0.06) this.act(id, Math.random() < 0.75 ? "light" : "heavy");
  }

  private tick(dt: number) {
    if (this.state.phase !== "fighting") return;
    const s = dt / 1000, now = Date.now();
    this.strikes.forEach((strike, id) => { if (now >= strike.at) { this.strikes.delete(id); this.land(id, strike, now); } });
    this.state.players.forEach((m, id) => {
      if (this.state.phase !== "fighting" || m.hp <= 0) return;
      if (m.bot) this.think(id, m);
      const d = this.dir.get(id);
      if (d && (d.x || d.y) && !m.blocking) { this.place(m, m.x + d.x * SPEED * s, m.y + d.y * SPEED * s); m.face = Math.atan2(d.y, d.x); }
      m.energy = Math.min(100, m.energy + (m.blocking ? 3 : 9) * s);
    });
    if (this.state.phase !== "fighting") return;
    this.state.timeLeft = Math.max(0, this.state.timeLeft - s);
    if (this.state.timeLeft === 0) {
      // More fighters left wins; if equal, more total HP; if still equal, everyone is refunded.
      const [a, b] = [0, 1].map((team) => [...this.state.players.values()].filter((m) => m.team === team && m.hp > 0).reduce((sum, m) => sum + 10000 + m.hp, 0));
      this.finish(a === b ? -1 : a > b ? 0 : 1, "time up");
    }
  }

  private checkWin() {
    if (this.state.phase !== "fighting") return;
    const alive = [0, 1].map((team) => [...this.state.players.values()].some((m) => m.team === team && m.hp > 0));
    if (!alive[0] || !alive[1]) this.finish(alive[0] ? 0 : alive[1] ? 1 : -1, "team wiped out");
  }

  private finish(winner: 0 | 1 | -1, reason: string) {
    if (this.state.phase === "finished") return;
    this.state.winner = winner; this.state.reason = reason; this.state.phase = "finished";
    if (this.charged) this.saving = this.pay(winner);
  }

  private async pay(winner: 0 | 1 | -1) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try { await settleTeamMatch(this.matchId, winner); this.broadcast("paid"); return; }
      catch (error) {
        console.error(`Team match ${this.matchId} payout failed (attempt ${attempt}):`, error);
        await new Promise((ok) => setTimeout(ok, attempt * 1000));
      }
    }
  }

  /** A server restart is nobody's loss: refund everyone. */
  async onBeforeShutdown() {
    await this.saving;
    if (this.state.phase === "fighting") this.finish(-1, "server restart");
    super.onBeforeShutdown();
  }

  async onDispose() { await this.saving; }
}
