import { Room, Client, ServerError, matchMaker } from "@colyseus/core";
import { Schema, type, MapSchema } from "@colyseus/schema";
import { randomUUID } from "node:crypto";
import { authenticate, Identity } from "../auth.js";
import { assertAllowed } from "../access.js";
import { MIN_FEE, MAX_FEE, balanceOf, startTeamMatch, settleTeamMatch } from "../teams.js";
import { spendGems } from "../gems.js";
import { Watch, flag, suspiciousAim } from "../anticheat.js";
import { createMatch, applyBoost, BOOSTS, WEAPONS } from "../royale/sim.js";

const TEAM_SIZES = [1, 2, 4, 5, 10];
const MAX_SECONDS = 600;
const STATES = ["plane", "fall", "chute", "ground", "car", "dead"];
const ACTIONS = ["jump", "chute", "pickup", "reload", "slot", "heal", "car", "crouch"];
const r2 = (n: number) => Math.round(n * 100) / 100;

class Seat extends Schema {
  @type("string") nickname = "";
  @type("number") team = 0;
  @type("boolean") ready = false;
  @type("string") boost = "";
}
class LobbyState extends Schema {
  @type("string") phase = "lobby";
  @type("string") host = "";
  @type("number") teamSize = 4;
  @type("number") teamCount = 5;
  @type("number") fee = 0;
  @type("boolean") open = false;
  @type({ map: Seat }) players = new MapSchema<Seat>();
}

/** Island Royale for several real players. The match runs here; phones only send their controls. */
export class RoyaleRoom extends Room<LobbyState> {
  private users = new Map<string, string>(); // session -> Telegram user id (never sent out)
  private actorOf = new Map<string, number>();
  private inputs = new Map<number, any>();
  private match: any = null;
  private seed = 0;
  private matchId = `royale_${randomUUID()}`;
  private charged = false;
  private saving?: Promise<void>;
  private lootIds = new Set<number>();
  private carSeen: string[] = [];
  private since = 0;
  private watch = new Watch();
  private aimStats = new Map<number, { hits: number; heads: number }>();
  maxMessagesPerSecond = 60;

  async onCreate(options: any) {
    const size = Number(options?.teamSize), fee = Number(options?.fee);
    if (!TEAM_SIZES.includes(size)) throw new ServerError(400, "Team size must be 1, 2, 4, 5 or 10");
    if (!Number.isInteger(fee) || (fee !== 0 && (fee < MIN_FEE || fee > MAX_FEE))) throw new ServerError(400, `Entry must be 0, or ${MIN_FEE} to ${MAX_FEE} coins`);
    // Coin matches are always one team against another, with no bots.
    const duel = fee > 0 || size === 10 || options?.versus === true;
    this.setState(new LobbyState());
    Object.assign(this.state, { teamSize: size, teamCount: duel ? 2 : Math.floor(20 / size), fee, open: options?.open === true });
    this.maxClients = this.state.teamSize * this.state.teamCount;
    await this.setPrivate(!this.state.open);

    const lobby = (fn: (s: Seat, id: string, data: any) => void) => (c: Client, data: any) => {
      const seat = this.state.players.get(c.sessionId);
      if (seat && this.state.phase === "lobby") { fn(seat, c.sessionId, data); this.publish(); this.startIfReady(); }
    };
    this.onMessage("team", lobby((s, _id, t) => { if (Number.isInteger(t) && t >= 0 && t < this.state.teamCount && this.count(t) < this.state.teamSize) { s.team = t; s.ready = false; } }));
    this.onMessage("ready", lobby((s, _id, on) => { s.ready = on === true; }));
    this.onMessage("boost", lobby((s, _id, b) => { if (this.state.fee === 0) s.boost = Object.hasOwn(BOOSTS, b) ? b : ""; }));
    this.onMessage("start", lobby((_s, id) => { if (id === this.state.host && this.state.fee === 0) this.begin(); }));

    this.onMessage("input", (c, m) => {
      const id = this.actorOf.get(c.sessionId);
      if (id === undefined) return;
      // The real app only sends finite numbers in these ranges.
      const sane = (v: unknown, lim: number) => v === undefined || (Number.isFinite(v) && Math.abs(v as number) <= lim);
      if (!sane(m?.mx, 2.01) || !sane(m?.my, 2.01) || !sane(m?.yaw, 1e6)) this.watch.strike(c, this.users.get(c.sessionId)!, "impossible controls");
      const num = (v: unknown, lim: number) => (Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v as number)) : 0);
      const aim = m?.aim && { x: num(m.aim.x, 1), y: num(m.aim.y, 1), z: num(m.aim.z, 1) };
      const length = aim ? Math.hypot(aim.x, aim.y, aim.z) : 0;
      this.inputs.set(id, { mx: num(m?.mx, 1), my: num(m?.my, 1), yaw: num(m?.yaw, 1e6), zoom: m?.zoom === true,
        fire: m?.fire === true && length > 0.5, aim: length > 0.5 ? { x: aim.x / length, y: aim.y / length, z: aim.z / length } : null });
    });
    this.onMessage("act", (c, m) => {
      const id = this.actorOf.get(c.sessionId);
      if (id === undefined || !this.match) return;
      if (!ACTIONS.includes(m?.name)) return this.watch.strike(c, this.users.get(c.sessionId)!, "unknown action");
      this.match.act(this.match.actors[id], m.name, m.value === 0 || m.value === 1 ? m.value : -1);
    });
    this.onMessage("sync", (c) => this.sendInit(c)); // after a reconnect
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

  onJoin(client: Client, _options: any, auth: Identity) {
    if (this.state.phase !== "lobby") throw new ServerError(409, "This match has already started");
    if ([...this.users.values()].includes(auth.id)) throw new ServerError(409, "Already in this room");
    const seat = new Seat();
    seat.nickname = auth.name.slice(0, 14);
    // Free squads fill one team before the next; coin matches alternate to stay even.
    const open = Array.from({ length: this.state.teamCount }, (_, t) => t).filter((t) => this.count(t) < this.state.teamSize);
    if (this.state.teamCount === 2) open.sort((a, b) => this.count(a) - this.count(b));
    seat.team = open[0] ?? 0;
    this.users.set(client.sessionId, auth.id);
    this.state.players.set(client.sessionId, seat);
    if (!this.state.host) this.state.host = client.sessionId;
    this.publish();
  }

  async onLeave(client: Client, consented?: boolean) {
    const id = client.sessionId;
    if (this.state.phase === "lobby") return this.drop(id);
    const actor = this.actorOf.get(id);
    if (actor === undefined || this.state.phase === "finished") return;
    this.inputs.delete(actor);
    try {
      if (consented || this.watch.kicked.has(id)) throw new Error("left");
      await this.allowReconnection(client, 20);
    } catch {
      if (this.state.phase === "lobby") return this.drop(id);
      const a = this.match?.actors[actor];
      if (!a) return;
      // In a free match a bot takes over. In a coin match leaving means elimination.
      if (this.state.fee === 0) a.bot = true;
      else this.match.damage(a, 1e6, null, "left", false);
    }
  }

  private drop(id: string) {
    this.state.players.delete(id); this.users.delete(id);
    if (this.state.host === id) this.state.host = [...this.users.keys()][0] || "";
    this.publish();
  }

  private count(team: number) { return [...this.state.players.values()].filter((s) => s.team === team).length; }

  /** What the open-challenge list shows. */
  private publish() {
    void this.setMetadata({ open: this.state.open && this.state.phase === "lobby", teamSize: this.state.teamSize, teamCount: this.state.teamCount, fee: this.state.fee,
      host: this.state.players.get(this.state.host)?.nickname || "", joined: this.state.players.size, capacity: this.maxClients });
  }

  private startIfReady() {
    const seats = [...this.state.players.values()];
    if (this.state.fee === 0 || this.state.phase !== "lobby") return;
    if (this.count(0) === this.state.teamSize && this.count(1) === this.state.teamSize && seats.every((s) => s.ready)) this.begin();
  }

  private begin() {
    this.state.phase = "starting";
    this.saving = this.start().catch((error) => { console.error(`Royale ${this.matchId} could not start:`, error); this.backToLobby("Could not start the match. Please try again."); });
  }

  private backToLobby(note: string) {
    this.state.phase = "lobby";
    this.state.players.forEach((s) => (s.ready = false));
    void this.unlock();
    this.publish();
    this.broadcast("note", note);
  }

  private async start() {
    await this.lock();
    this.publish();
    if (this.state.fee > 0) {
      const teams: [string[], string[]] = [[], []];
      this.state.players.forEach((s, id) => teams[s.team].push(this.users.get(id)!));
      const result = await startTeamMatch(this.matchId, this.state.fee, teams, Date.now(), undefined, (MAX_SECONDS + 300) * 1000);
      if (!result.ok) {
        const names = [...this.users].filter(([, u]) => result.short.includes(u)).map(([s]) => this.state.players.get(s)?.nickname);
        return this.backToLobby(names.length ? `Not enough coins: ${names.join(", ")}` : "Could not start. Check that both teams are full.");
      }
      this.charged = true;
    }
    const roster: { name: string; bot: boolean; team: number }[] = [];
    this.state.players.forEach((s, id) => { this.actorOf.set(id, roster.length); roster.push({ name: s.nickname, bot: false, team: s.team }); });
    if (this.state.fee === 0) for (let t = 0; t < this.state.teamCount; t++)
      for (let i = this.count(t); i < this.state.teamSize; i++) roster.push({ name: "", bot: true, team: t });
    this.seed = (Math.random() * 1e9) | 0;
    this.match = createMatch({ seed: this.seed, roster: roster as any });
    for (const [id, actor] of this.actorOf) {
      const boost = this.state.players.get(id)?.boost, user = this.users.get(id)!;
      if (!boost || this.state.fee > 0 || user.startsWith("demo-")) continue;
      try { if (await spendGems(user, boost, this.matchId)) applyBoost(this.match.actors[actor], boost); }
      catch (error) { console.error(`Boost for match ${this.matchId} failed:`, error); }
    }
    this.match.loot.forEach((l: any) => this.lootIds.add(l.id));
    this.state.phase = "fighting";
    this.clients.forEach((c) => this.sendInit(c));
    this.setSimulationInterval((dt) => this.tick(dt), 1000 / 30);
  }

  private sendInit(client: Client) {
    const you = this.actorOf.get(client.sessionId);
    if (!this.match || you === undefined) return;
    client.send("init", { seed: this.seed, you, fee: this.state.fee, roster: this.match.actors.map((a: any) => ({ name: a.name, bot: a.bot, team: a.team })), loot: this.match.loot, snap: this.snapshot(true) });
  }

  private snapshot(full: boolean) {
    const m = this.match;
    const actors = m.actors.map((a: any) => {
      const gun = (w: any) => (w ? [w.type, w.rounds, a.ammo[(WEAPONS as any)[w.type].ammo]] : 0);
      return [r2(a.x), r2(a.y), r2(a.z), r2(a.yaw), r2(a.pitch), STATES.indexOf(a.state), Math.ceil(a.hp), Math.ceil(a.armor), a.slot, gun(a.weapons[0]), gun(a.weapons[1]),
        a.crouch ? 1 : 0, r2(Math.max(0, a.reloading)), a.healing > 0 ? 1 : 0, a.kills, a.car ? a.car.id : -1, r2(a.vy), a.medkits, a.placement || 0];
    });
    const cars: any[] = [];
    m.vehicles.forEach((v: any, i: number) => {
      const row = [i, r2(v.x), r2(v.y), r2(v.z), r2(v.yaw), r2(v.speed), Math.round(v.hp), v.driver === null ? -1 : v.driver, v.dead ? 1 : 0];
      const text = row.join();
      if (full || this.carSeen[i] !== text) cars.push(row);
      if (!full) this.carSeen[i] = text;
    });
    const z = m.zone;
    return { actors, cars, t: r2(m.plane.t), zone: [z.x, z.z, z.r, z.nx, z.nz, z.nr, z.left, z.shrinking ? 1 : 0].map(r2) };
  }

  private tick(dt: number) {
    if (this.state.phase !== "fighting") return;
    const m = this.match, step = Math.min(0.05, dt / 1000);
    m.step(step, this.inputs);
    if ((this.since += step) < 1 / 15 && !m.over) return;
    this.since = 0;
    for (const e of m.events) if (e.type === "shot" && e.hit === "body" && !m.actors[e.by].bot) {
      const s = this.aimStats.get(e.by) || { hits: 0, heads: 0 };
      s.hits++; if (e.head) s.heads++;
      this.aimStats.set(e.by, s);
    }
    const now = new Set<number>(m.loot.map((l: any) => l.id));
    const added = m.loot.filter((l: any) => !this.lootIds.has(l.id)), removed = [...this.lootIds].filter((id) => !now.has(id));
    this.lootIds = now;
    this.broadcast("snap", { ...this.snapshot(false), added, removed, events: m.events.splice(0) });
    if (m.over) return this.finish(m.over.team);
    if (m.time > MAX_SECONDS) {
      const alive = m.alive(), score = new Map<number, number>();
      for (const a of alive) score.set(a.team, (score.get(a.team) || 0) + 10000 + a.hp);
      const best = [...score].sort((a, b) => b[1] - a[1]);
      this.finish(best.length && best[0][1] !== best[1]?.[1] ? best[0][0] : null);
    }
  }

  private finish(team: number | null) {
    if (this.state.phase === "finished") return;
    this.state.phase = "finished";
    this.broadcast("over", { team });
    for (const [session, actor] of this.actorOf) {
      const s = this.aimStats.get(actor);
      if (s && suspiciousAim(s.hits, s.heads)) void flag(this.users.get(session)!, `head shots ${s.heads} of ${s.hits} hits`);
    }
    if (this.charged) this.saving = this.pay(team === 0 || team === 1 ? team : -1);
  }

  private async pay(winner: 0 | 1 | -1) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try { await settleTeamMatch(this.matchId, winner); this.broadcast("paid"); return; }
      catch (error) {
        console.error(`Royale ${this.matchId} payout failed (attempt ${attempt}):`, error);
        await new Promise((ok) => setTimeout(ok, attempt * 1000));
      }
    }
  }

  /** A server restart, or everyone disconnecting, is nobody's loss: refund. */
  async onBeforeShutdown() {
    await this.saving;
    if (this.state.phase === "fighting") this.finish(null);
    super.onBeforeShutdown();
  }
  async onDispose() {
    await this.saving;
    if (this.state?.phase === "fighting" && this.charged) await this.pay(-1);
  }
}

/** Lists the open challenges that can still be joined. */
export class RoyaleList extends Room {
  maxClients = 200;
  maxMessagesPerSecond = 3;
  onCreate() {
    this.onMessage("list", async (client) => {
      const rooms = await matchMaker.query({ name: "royale" });
      client.send("list", rooms.filter((r: any) => r.metadata?.open && !r.locked).slice(0, 30).map((r: any) => ({ id: r.roomId, ...r.metadata })));
    });
  }
}
