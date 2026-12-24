/** Battle royale rules with no rendering, so whole matches can be tested in Node. */
export const SIZE = 600, STEP = 4, N = SIZE / STEP, ISLAND = 265;
export const WEAPONS = {
  pistol: { name: "Pistol", ammo: "light", mag: 12, rate: 0.26, dmg: 22, spread: 0.018, reload: 1.3, range: 110, recoil: 0.012, zoom: 0.72 },
  smg: { name: "SMG", ammo: "light", mag: 30, rate: 0.085, dmg: 16, spread: 0.032, reload: 1.9, range: 100, recoil: 0.008, zoom: 0.7, auto: true },
  rifle: { name: "Rifle", ammo: "medium", mag: 30, rate: 0.12, dmg: 25, spread: 0.018, reload: 2.2, range: 200, recoil: 0.011, zoom: 0.55, auto: true },
  shotgun: { name: "Shotgun", ammo: "shell", mag: 6, rate: 0.85, dmg: 13, pellets: 8, spread: 0.07, reload: 2.6, range: 40, recoil: 0.045, zoom: 0.8 },
  sniper: { name: "Sniper", ammo: "heavy", mag: 5, rate: 1.3, dmg: 80, spread: 0.002, reload: 2.8, range: 350, recoil: 0.05, zoom: 0.22, scope: true },
};
export const AMMO = { light: 36, medium: 45, shell: 10, heavy: 8 };
export const CARS = {
  buggy: { name: "Buggy", speed: 24, accel: 14, turn: 2.2, hp: 220, open: true },
  sedan: { name: "Sedan", speed: 29, accel: 12, turn: 1.8, hp: 260 },
  sports: { name: "Sports car", speed: 38, accel: 19, turn: 2, hp: 200 },
  jeep: { name: "Jeep", speed: 25, accel: 12, turn: 1.9, hp: 340, open: true },
  pickup: { name: "Pickup", speed: 25, accel: 11, turn: 1.6, hp: 320 },
  van: { name: "Van", speed: 22, accel: 9, turn: 1.5, hp: 380 },
  truck: { name: "Truck", speed: 18, accel: 8, turn: 1.3, hp: 500 },
  bike: { name: "Bike", speed: 34, accel: 18, turn: 2.6, hp: 140, open: true },
};
/** Paid with Gems, used up in one match. Never allowed in coin-entry matches. */
export const BOOSTS = {
  armor: { name: "Start with armor", gems: 30 },
  medkits: { name: "3 medkits", gems: 30 },
  rifle: { name: "Rifle + 90 rounds", gems: 60 },
};
export function applyBoost(actor, id) {
  if (id === "armor") actor.armor = 100;
  if (id === "medkits") actor.medkits = 3;
  if (id === "rifle") { actor.weapons[0] = { type: "rifle", rounds: WEAPONS.rifle.mag }; actor.slot = 0; actor.ammo.medium += 60; }
}
const ZONES = [ // [radius, wait s, shrink s, damage per s]
  [170, 60, 40, 1], [100, 40, 35, 2], [55, 35, 30, 4], [28, 30, 25, 6], [10, 20, 20, 10], [0, 10, 25, 16]];
const BOT_NAMES = "Viper Blaze Ghost Raptor Nova Cobra Hawk Zed Storm Onyx Fang Rogue Titan Echo Wolf Ash Frost Jinx Kilo Lynx Mamba Neon Orion Pyro Quake Riko Saber Talon Volt".split(" ");
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export function rng(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function createWorld(seed) {
  const R = rng(seed), between = (a, b) => a + R() * (b - a);
  const villages = [{ x: 0, z: 0 }];
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + between(-0.3, 0.3), d = between(110, 180); villages.push({ x: Math.cos(a) * d, z: Math.sin(a) * d }); }
  const peaks = [];
  for (let i = 0; i < 5; i++) { const a = ((i + 0.5) / 5) * Math.PI * 2, d = between(95, 190); peaks.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, h: between(22, 44), r: between(28, 46) }); }
  const roads = villages.slice(1).map((v) => [villages[0], v]).concat(villages.slice(1).map((v, i, l) => [v, l[(i + 1) % l.length]]));
  const segDist = (x, z, a, b) => { const dx = b.x - a.x, dz = b.z - a.z, t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1); return Math.hypot(x - a.x - dx * t, z - a.z - dz * t); };
  const roadDist = (x, z) => Math.min(...roads.map(([a, b]) => segDist(x, z, a, b)));
  const raw = (x, z) => {
    let h = 3 + Math.sin(x * 0.031) * Math.cos(z * 0.027) * 2.6 + Math.sin((x + z) * 0.013) * 2;
    for (const p of peaks) h += p.h * Math.exp(-((x - p.x) ** 2 + (z - p.z) ** 2) / (p.r * p.r)) * (1 + 0.16 * Math.sin(x * 0.21) * Math.sin(z * 0.19));
    const nearRoad = clamp(1 - roadDist(x, z) / 18, 0, 1);
    h += (3 - h) * nearRoad * 0.75;
    for (const v of villages) h += (3 - h) * clamp((72 - Math.hypot(x - v.x, z - v.z)) / 20, 0, 1);
    const edge = clamp((Math.hypot(x, z) - (ISLAND - 40)) / 40, 0, 1);
    return h * (1 - edge) - 5 * edge;
  };
  const grid = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) grid[j * (N + 1) + i] = raw(i * STEP - SIZE / 2, j * STEP - SIZE / 2);
  // Same triangle split as the rendered ground, so feet and bullets match what is drawn.
  function height(x, z) {
    const fx = clamp((x + SIZE / 2) / STEP, 0, N - 0.001), fz = clamp((z + SIZE / 2) / STEP, 0, N - 0.001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    const a = grid[j * (N + 1) + i], b = grid[j * (N + 1) + i + 1], c = grid[(j + 1) * (N + 1) + i], d = grid[(j + 1) * (N + 1) + i + 1];
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  const houses = [], walls = [], spots = [], furniture = [];
  for (const v of villages) for (let n = 0, tries = 0; n < 8 && tries < 90; tries++) {
    const x = v.x + between(-44, 44), z = v.z + between(-44, 44), w = between(8.5, 12), d = between(8.5, 12);
    if (roadDist(x, z) < 9 || houses.some((h) => Math.abs(h.x - x) < (h.w + w) / 2 + 3.5 && Math.abs(h.z - z) < (h.d + d) / 2 + 3.5)) continue;
    const y = height(x, z), h = { x, z, y, w, d, h: 3.6, door: (R() * 4) | 0, color: (R() * 4) | 0 };
    houses.push(h); n++;
    const t = 0.3, door = 2.8, win = 2;
    for (const side of [0, 1, 2, 3]) { // 0 south, 1 north, 2 west, 3 east
      const alongX = side < 2, len = alongX ? w : d, fixed = side === 0 ? z - d / 2 : side === 1 ? z + d / 2 : side === 2 ? x - w / 2 : x + w / 2, mid = alongX ? x : z;
      const box = (a, b, y0, y1, part) => {
        const along = alongX ? { x0: a, x1: b, z0: fixed - t / 2, z1: fixed + t / 2 } : { x0: fixed - t / 2, x1: fixed + t / 2, z0: a, z1: b };
        walls.push({ ...along, y0: y + y0, y1: y + y1, house: houses.length - 1, part });
      };
      const gap = side === h.door ? door : win;
      box(mid - len / 2, mid - gap / 2, -1, h.h, "wall");
      box(mid + gap / 2, mid + len / 2, -1, h.h, "wall");
      box(mid - gap / 2, mid + gap / 2, side === h.door ? 2.6 : 2.4, h.h, "wall"); // above the opening
      if (side !== h.door) box(mid - gap / 2, mid + gap / 2, -1, 1, "sill");
    }
    // furniture in the corners, clear of the door and windows
    const kinds = ["bed", "table", "sofa", "cupboard"];
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz], k) => furniture.push({ x: x + sx * (w / 2 - 1.15), z: z + sz * (d / 2 - 1.15), y, r: 0.75, kind: kinds[(k + h.color) % 4], turn: sx > 0 ? -Math.PI / 2 : Math.PI / 2 }));
    for (let k = 0; k < 3; k++) spots.push({ x: x + between(-w / 2 + 2.4, w / 2 - 2.4), z: z + between(-d / 2 + 2.4, d / 2 - 2.4) });
  }
  const trees = [], rocks = [];
  for (let tries = 0; trees.length < 1100 && tries < 9000; tries++) {
    const x = between(-ISLAND, ISLAND), z = between(-ISLAND, ISLAND), y = height(x, z);
    if (y < 1 || y > 20 || roadDist(x, z) < 6 || villages.some((v) => Math.hypot(x - v.x, z - v.z) < 50)) continue;
    trees.push({ x, z, y, s: between(0.8, 1.5), r: 0.45, kind: R() < 0.6 ? 0 : 1 });
  }
  for (let tries = 0; rocks.length < 130 && tries < 2000; tries++) {
    const x = between(-ISLAND, ISLAND), z = between(-ISLAND, ISLAND), y = height(x, z), s = between(0.8, 2.2);
    if (y < 0.5 || roadDist(x, z) < 7 || houses.some((h) => Math.hypot(x - h.x, z - h.z) < 10)) continue;
    rocks.push({ x, z, y, s, r: s * 0.8 });
  }
  for (let i = 0; i < 120; i++) { const [a, b] = roads[(R() * roads.length) | 0], t = R(); spots.push({ x: a.x + (b.x - a.x) * t + between(-9, 9), z: a.z + (b.z - a.z) * t + between(-9, 9) }); }

  const cells = new Map(), key = (x, z) => `${Math.floor(x / 16)},${Math.floor(z / 16)}`;
  const put = (x0, x1, z0, z1, item) => { for (let i = Math.floor(x0 / 16); i <= Math.floor(x1 / 16); i++) for (let j = Math.floor(z0 / 16); j <= Math.floor(z1 / 16); j++) { const k = `${i},${j}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(item); } };
  for (const w of walls) put(w.x0 - 3, w.x1 + 3, w.z0 - 3, w.z1 + 3, w);
  for (const c of [...trees, ...rocks, ...furniture]) put(c.x - 4, c.x + 4, c.z - 4, c.z + 4, c);
  const near = (x, z) => cells.get(key(x, z)) || [];

  /** Pushes a circle out of walls, trees and rocks. Returns how far it was moved. */
  function collide(p, radius) {
    let moved = 0;
    for (const o of near(p.x, p.z)) {
      // openings: parts of a wall above head height do not block walking
      if (o.x0 !== undefined && p.y !== undefined && (o.y0 > p.y + 1.2 || o.y1 < p.y + 0.2)) continue;
      let cx, cz, min = radius;
      if (o.x0 !== undefined) { cx = clamp(p.x, o.x0, o.x1); cz = clamp(p.z, o.z0, o.z1); } else { cx = o.x; cz = o.z; min += o.r; }
      const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
      if (d < min && d > 1e-4) { p.x += (dx / d) * (min - d); p.z += (dz / d) * (min - d); moved += min - d; }
    }
    return moved;
  }

  /** Distance to the first ground, wall, tree or rock along a unit ray, or `max`. */
  function raycast(o, d, max) {
    let best = max;
    for (const w of walls) {
      if (Math.abs(w.x0 - o.x) > best + 14 || Math.abs(w.z0 - o.z) > best + 14) continue;
      let t0 = 0, t1 = best;
      for (const [s, v, lo, hi] of [[o.x, d.x, w.x0, w.x1], [o.y, d.y, w.y0, w.y1], [o.z, d.z, w.z0, w.z1]]) {
        if (Math.abs(v) < 1e-8) { if (s < lo || s > hi) t0 = Infinity; continue; }
        const a = (lo - s) / v, b = (hi - s) / v;
        t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      }
      if (t0 <= t1 && t0 < best) best = t0;
    }
    const flat = d.x * d.x + d.z * d.z;
    if (flat > 1e-6) for (const list of [trees, rocks]) for (const c of list) {
      const t = ((c.x - o.x) * d.x + (c.z - o.z) * d.z) / flat;
      if (t <= 0 || t >= best) continue;
      const off = Math.hypot(o.x + d.x * t - c.x, o.z + d.z * t - c.z), r = list === trees ? 0.4 * c.s : c.r;
      if (off < r && o.y + d.y * t < c.y + (list === trees ? 4 * c.s : c.s)) best = t;
    }
    for (let t = 1.5, last = 0; t < best; last = t, t += 2.5) {
      if (o.y + d.y * t < height(o.x + d.x * t, o.z + d.z * t)) {
        let lo = last, hi = t;
        for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; if (o.y + d.y * m < height(o.x + d.x * m, o.z + d.z * m)) hi = m; else lo = m; }
        return lo;
      }
    }
    return best;
  }
  const inside = (x, z) => houses.find((h) => Math.abs(x - h.x) < h.w / 2 && Math.abs(z - h.z) < h.d / 2) || null;
  return { seed, height, roadDist, villages, roads, houses, walls, furniture, trees, rocks, spots, peaks, collide, raycast, inside };
}

function raySphere(o, d, c, r) {
  const x = o.x - c.x, y = o.y - c.y, z = o.z - c.z, b = x * d.x + y * d.y + z * d.z, q = b * b - (x * x + y * y + z * z - r * r);
  if (q < 0) return Infinity;
  const t = -b - Math.sqrt(q);
  return t >= 0 ? t : Infinity;
}

/**
 * `roster` ([{ name, bot, team }]) describes every fighter; without it, actor 0 is the player
 * and everyone else is a bot, grouped into teams of `teamSize`.
 */
export function createMatch({ seed = 1, players = 30, playerName = "You", teamSize = 1, roster = null } = {}) {
  const world = createWorld(seed), R = rng(seed + 7), between = (a, b) => a + R() * (b - a);
  const pick = (list) => list[(R() * list.length) | 0];
  const actors = [], loot = [], vehicles = [], events = [];
  let nextId = 1, time = 0, over = null;

  const angle = R() * Math.PI * 2;
  const plane = { x: -Math.cos(angle) * 330, z: -Math.sin(angle) * 330, dx: Math.cos(angle), dz: Math.sin(angle), y: 130, speed: 34, t: 0 };

  const list = roster || Array.from({ length: players }, (_, i) => ({ name: i ? BOT_NAMES[(i - 1) % BOT_NAMES.length] : playerName, bot: i > 0, team: Math.floor(i / teamSize) }));
  for (let i = 0; i < list.length; i++) actors.push({
    id: i, name: list[i].name || BOT_NAMES[i % BOT_NAMES.length], bot: !!list[i].bot, team: list[i].team, state: "plane",
    x: plane.x, y: plane.y, z: plane.z, yaw: Math.atan2(plane.dx, plane.dz), pitch: 0, speed: 0, vy: 0, crouch: false,
    hp: 100, armor: 0, weapons: [null, null], slot: -1, ammo: { light: 0, medium: 0, shell: 0, heavy: 0 }, medkits: 0,
    cool: 0, reloading: 0, healing: 0, kills: 0, car: null,
    jumpAt: between(2.5, 16), think: R() * 0.4, target: null, seen: 0, goal: null, stuck: 0, detour: 0, skill: between(0.7, 1.4),
  });

  // Bot team mates stay with the first real player of their team.
  for (const a of actors) a.leader = a.bot ? actors.find((t) => !t.bot && t.team === a.team)?.id ?? null : null;

  const drop = (kind, x, z, extra = {}) => loot.push({ id: nextId++, kind, x, z, y: world.height(x, z), ...extra });
  const gun = (x, z) => {
    const r = R(), type = r < 0.22 ? "pistol" : r < 0.47 ? "smg" : r < 0.72 ? "rifle" : r < 0.88 ? "shotgun" : "sniper";
    drop("weapon", x, z, { type, rounds: WEAPONS[type].mag });
    drop("ammo", x + between(-0.9, 0.9), z + between(-0.9, 0.9), { type: WEAPONS[type].ammo, amount: AMMO[WEAPONS[type].ammo] });
  };
  for (const s of world.spots) {
    const r = R();
    if (r < 0.5) gun(s.x, s.z); else if (r < 0.65) drop("medkit", s.x, s.z); else if (r < 0.78) drop("armor", s.x, s.z);
    else if (r < 0.92) { const type = pick(Object.keys(AMMO)); drop("ammo", s.x, s.z, { type, amount: AMMO[type] }); }
  }
  const carTypes = Object.keys(CARS);
  for (let i = 0; i < 32; i++) {
    const [a, b] = world.roads[i % world.roads.length], t = between(0.12, 0.88), x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, type = carTypes[i % carTypes.length];
    vehicles.push({ id: i, type, x, z, y: world.height(x, z), yaw: Math.atan2(b.x - a.x, b.z - a.z), speed: 0, hp: CARS[type].hp, driver: null, dead: false });
  }

  const zone = { x: 0, z: 0, r: 290, fromX: 0, fromZ: 0, fromR: 290, nx: 0, nz: 0, nr: 290, phase: -1, left: 0, shrinking: false, dmg: 0.5 };
  function nextZone() {
    zone.phase++;
    const [r, wait] = ZONES[Math.min(zone.phase, ZONES.length - 1)], room = Math.max(0, zone.r - r) * 0.7, a = R() * Math.PI * 2, d = R() * Math.min(room, zone.phase ? room : 60);
    Object.assign(zone, { fromX: zone.x, fromZ: zone.z, fromR: zone.r, nx: zone.x + Math.cos(a) * d, nz: zone.z + Math.sin(a) * d, nr: r, left: wait, shrinking: false });
  }
  nextZone();
  const outside = (a, x = zone.x, z = zone.z, r = zone.r) => Math.hypot(a.x - x, a.z - z) > r;
  const alive = () => actors.filter((a) => a.state !== "dead");
  const eye = (a) => ({ x: a.x, y: a.y + (a.crouch ? 1.05 : 1.55), z: a.z });
  const weapon = (a) => (a.slot >= 0 ? a.weapons[a.slot] : null);
  const teamsAlive = () => new Set(alive().map((a) => a.team));

  function kill(victim, by, how) {
    if (victim.state === "dead") return;
    if (victim.car) { victim.car.driver = null; victim.car = null; }
    victim.state = "dead"; victim.hp = 0; victim.y = world.height(victim.x, victim.z);
    if (by && by !== victim) by.kills++;
    // A team is placed when its last fighter falls.
    const left = teamsAlive();
    if (!left.has(victim.team)) for (const t of actors) if (t.team === victim.team) t.placement = left.size + 1;
    for (const w of victim.weapons) if (w) drop("weapon", victim.x + between(-1, 1), victim.z + between(-1, 1), { type: w.type, rounds: w.rounds });
    for (const [type, amount] of Object.entries(victim.ammo)) if (amount) drop("ammo", victim.x + between(-1, 1), victim.z + between(-1, 1), { type, amount });
    if (victim.medkits) drop("medkit", victim.x + 0.8, victim.z);
    events.push({ type: "kill", by: by?.id ?? null, byName: by?.name, victim: victim.id, victimName: victim.name, how });
  }
  function damage(a, amount, by, how, armored = true) {
    if (a.state === "dead" || over) return;
    if (by && by !== a && by.team === a.team) return; // no friendly fire
    if (armored && a.armor > 0) { const soaked = Math.min(a.armor, amount * 0.5); a.armor -= soaked; amount -= soaked; }
    a.hp -= amount; a.healing = 0;
    if (by && by !== a) { a.hurtBy = by.id; a.hurtAt = time; events.push({ type: "hit", id: a.id, by: by.id, amount }); }
    if (a.hp <= 0) kill(a, by, how);
  }
  function wreck(v, by) {
    if (v.dead) return;
    v.dead = true; v.speed = 0;
    events.push({ type: "explode", x: v.x, y: v.y + 1, z: v.z });
    for (const a of actors) if (a.state !== "dead") { const d = Math.hypot(a.x - v.x, a.z - v.z); if (a.car === v || d < 7) damage(a, a.car === v ? 70 : 60 * (1 - d / 7), by, "explosion"); }
    if (v.driver !== null) { const a = actors[v.driver]; if (a.car) { a.car = null; a.state = "ground"; } v.driver = null; }
  }

  function shoot(a, aim) {
    const w = weapon(a);
    if (a.cool > 0 || a.reloading > 0 || !["ground", "car"].includes(a.state) || a.healing > 0) return;
    if (!w) { // fists
      a.cool = 0.55; events.push({ type: "punch", by: a.id });
      for (const t of actors) if (t !== a && t.state === "ground" && Math.hypot(t.x - a.x, t.z - a.z) < 1.9 && Math.abs(wrap(Math.atan2(t.x - a.x, t.z - a.z) - a.yaw)) < 1.1) { damage(t, 18, a, "fists"); break; }
      return;
    }
    const spec = WEAPONS[w.type];
    if (a.car) return;
    if (w.rounds <= 0) { reload(a); return; }
    w.rounds--; a.cool = spec.rate;
    const from = eye(a), spread = spec.spread * (a.zoomed ? 0.35 : 1) * (a.speed > 5 ? 1.8 : a.crouch ? 0.7 : 1);
    for (let p = 0; p < (spec.pellets || 1); p++) {
      let dx = aim.x + between(-spread, spread), dy = aim.y + between(-spread, spread), dz = aim.z + between(-spread, spread);
      const len = Math.hypot(dx, dy, dz), d = { x: dx / len, y: dy / len, z: dz / len };
      let dist = world.raycast(from, d, spec.range), victim = null, head = false, car = null;
      for (const t of actors) {
        if (t === a || t.state === "dead" || t.state === "plane" || t.car) continue;
        const low = t.crouch ? 0.45 : 0, h = raySphere(from, d, { x: t.x, y: t.y + 1.68 - low, z: t.z }, 0.27);
        const b = Math.min(raySphere(from, d, { x: t.x, y: t.y + 1.15 - low, z: t.z }, 0.46), raySphere(from, d, { x: t.x, y: t.y + 0.5 - low * 0.5, z: t.z }, 0.38));
        if (Math.min(h, b) < dist) { dist = Math.min(h, b); victim = t; head = h <= b; car = null; }
      }
      for (const v of vehicles) {
        if (v.dead || v === a.car) continue;
        const h = raySphere(from, d, { x: v.x, y: v.y + 1, z: v.z }, v.type === "truck" ? 2.1 : 1.5);
        if (h < dist) { dist = h; car = v; victim = null; }
      }
      const amount = spec.dmg * (head ? 1.8 : 1) * (a.bot ? 0.55 : 1) * (dist > spec.range * 0.6 ? 0.75 : 1);
      events.push({ type: "shot", by: a.id, weapon: w.type, from, to: { x: from.x + d.x * dist, y: from.y + d.y * dist, z: from.z + d.z * dist }, hit: victim ? "body" : car ? "car" : dist < spec.range ? "world" : "", head });
      if (victim) damage(victim, amount, a, head ? "headshot" : spec.name);
      if (car) { car.hp -= amount; if (car.hp <= 0) wreck(car, a); }
    }
    if (w.rounds === 0) reload(a);
  }
  function reload(a) {
    const w = weapon(a);
    if (!w || a.reloading > 0 || w.rounds >= WEAPONS[w.type].mag || !a.ammo[WEAPONS[w.type].ammo]) return;
    a.reloading = WEAPONS[w.type].reload; events.push({ type: "reload", by: a.id });
  }

  const nearestLoot = (a, max = 2.6) => {
    let best = null, d = max;
    for (const l of loot) { const x = Math.hypot(l.x - a.x, l.z - a.z); if (x < d && Math.abs(l.y - a.y) < 3) { d = x; best = l; } }
    return best;
  };
  const nearestCar = (a) => vehicles.find((v) => !v.dead && v.driver === null && Math.hypot(v.x - a.x, v.z - a.z) < 4);
  function pickup(a, l = nearestLoot(a)) {
    if (!l || a.state !== "ground") return false;
    if (l.kind === "ammo") a.ammo[l.type] += l.amount;
    else if (l.kind === "medkit") { if (a.medkits >= 5) return false; a.medkits++; }
    else if (l.kind === "armor") { if (a.armor >= 100) return false; a.armor = 100; }
    else {
      let slot = a.weapons.indexOf(null);
      if (slot < 0) { slot = Math.max(0, a.slot); const old = a.weapons[slot]; drop("weapon", a.x, a.z, { type: old.type, rounds: old.rounds }); }
      a.weapons[slot] = { type: l.type, rounds: l.rounds };
      if (a.slot < 0 || a.slot === slot || !a.weapons[a.slot]?.rounds) { a.slot = slot; a.reloading = 0; }
    }
    loot.splice(loot.indexOf(l), 1);
    events.push({ type: "pickup", by: a.id });
    return true;
  }

  function act(a, name, value) {
    if (a.state === "dead" || over) return;
    if (name === "jump") { if (a.state === "plane" && Math.hypot(a.x, a.z) < ISLAND) { a.state = "fall"; a.y -= 3; } else if (a.state === "ground" && a.vy === 0) { a.vy = 6.5; a.crouch = false; } }
    if (name === "crouch" && a.state === "ground") a.crouch = !a.crouch;
    if (name === "chute" && a.state === "fall") a.state = "chute";
    if (name === "pickup") pickup(a);
    if (name === "reload") reload(a);
    if (name === "slot" && a.slot !== value) { a.slot = a.weapons[value] ? value : -1; a.reloading = 0; a.cool = 0.35; }
    if (name === "heal" && a.medkits && a.hp < 100 && a.healing <= 0 && a.state === "ground") { a.healing = 3; a.reloading = 0; }
    if (name === "car") {
      if (a.car) { const v = a.car; v.driver = null; a.car = null; a.state = "ground"; a.x += Math.cos(v.yaw) * 2.6; a.z -= Math.sin(v.yaw) * 2.6; world.collide(a, 0.45); a.y = world.height(a.x, a.z); }
      else { const v = a.state === "ground" && nearestCar(a); if (v) { v.driver = a.id; a.car = v; a.state = "car"; a.crouch = false; a.healing = 0; a.reloading = 0; events.push({ type: "enter", by: a.id }); } }
    }
  }

  /** input: { mx, my } relative to `yaw`, plus aim direction and fire. */
  function move(a, input, dt) {
    const len = Math.min(1, Math.hypot(input.mx, input.my));
    const sin = Math.sin(input.yaw), cos = Math.cos(input.yaw);
    const wx = len ? (input.mx * cos + input.my * sin) / Math.hypot(input.mx, input.my) : 0, wz = len ? (input.my * cos - input.mx * sin) / Math.hypot(input.mx, input.my) : 0;
    if (a.state === "plane") { a.x = plane.x + plane.dx * plane.speed * plane.t; a.z = plane.z + plane.dz * plane.speed * plane.t; a.y = plane.y; return; }
    if (a.state === "fall" || a.state === "chute") {
      const fast = a.state === "fall", glide = fast ? 20 : 11;
      a.x += wx * len * glide * dt; a.z += wz * len * glide * dt; a.y -= (fast ? 30 : 8) * dt; a.speed = len * glide;
      if (len) a.yaw = Math.atan2(wx, wz);
      const d = Math.hypot(a.x, a.z); if (d > ISLAND - 15) { a.x *= (ISLAND - 15) / d; a.z *= (ISLAND - 15) / d; }
      if (fast && a.y - world.height(a.x, a.z) < 55) { a.state = "chute"; events.push({ type: "chute", by: a.id }); }
      if (a.y <= world.height(a.x, a.z)) { a.state = "ground"; a.speed = 0; world.collide(a, 0.45); a.y = world.height(a.x, a.z); }
      return;
    }
    if (a.car) {
      const v = a.car, c = CARS[v.type], throttle = input.my;
      const want = throttle * (throttle < 0 ? c.speed * 0.4 : c.speed);
      v.speed += clamp(want - v.speed, -c.accel * 2 * dt, c.accel * dt);
      v.yaw += input.mx * c.turn * dt * clamp(v.speed / 9, -1, 1);
      const nx = v.x + Math.sin(v.yaw) * v.speed * dt, nz = v.z + Math.cos(v.yaw) * v.speed * dt, p = { x: nx, z: nz };
      const bump = world.collide(p, v.type === "truck" ? 2 : 1.5);
      if (world.height(p.x, p.z) < -0.6) v.speed *= -0.3; else { v.x = p.x; v.z = p.z; }
      if (bump > 0.05 && Math.abs(v.speed) > 8) { v.hp -= Math.abs(v.speed) * 1.2; events.push({ type: "crash", by: a.id }); v.speed *= 0.25; }
      v.y = world.height(v.x, v.z);
      a.x = v.x; a.y = v.y; a.z = v.z; a.yaw = v.yaw; a.speed = 0;
      for (const t of actors) if (t !== a && t.state === "ground" && Math.abs(v.speed) > 6 && Math.hypot(t.x - v.x, t.z - v.z) < 2.2) damage(t, Math.abs(v.speed) * 4, a, "vehicle", false);
      if (v.hp <= 0) wreck(v, a);
      return;
    }
    const water = world.height(a.x, a.z) < 0;
    const speed = len * (a.crouch ? 2.8 : a.healing > 0 ? 2.2 : water ? 3 : len > 0.92 && input.my > 0.3 ? 8.2 : 5.2) * (a.zoomed ? 0.55 : 1);
    a.speed = speed;
    a.x += wx * speed * dt; a.z += wz * speed * dt;
    const d = Math.hypot(a.x, a.z); if (d > ISLAND) { a.x *= ISLAND / d; a.z *= ISLAND / d; }
    world.collide(a, 0.45);
    const ground = Math.max(-0.9, world.height(a.x, a.z));
    if (a.vy || a.y > ground + 0.4) { a.vy -= 20 * dt; a.y += a.vy * dt; if (a.y <= ground) { a.y = ground; a.vy = 0; } } else a.y = ground;
  }

  function sees(a, t) {
    const from = eye(a), to = { x: t.x - from.x, y: t.y + 1.2 - from.y, z: t.z - from.z }, d = Math.hypot(to.x, to.y, to.z) || 1;
    return world.raycast(from, { x: to.x / d, y: to.y / d, z: to.z / d }, d) >= d - 0.5;
  }

  function botInput(a, dt) {
    const input = { mx: 0, my: 0, yaw: a.yaw, fire: false, aim: null };
    const leader = a.leader !== null && actors[a.leader].state !== "dead" ? actors[a.leader] : null;
    if (a.state === "plane") {
      if (leader) { if (leader.state !== "plane") { act(a, "jump"); a.goal = null; } return input; }
      if (plane.t >= a.jumpAt && Math.hypot(a.x, a.z) < ISLAND - 20) { act(a, "jump"); a.goal = pick(world.spots); }
      return input;
    }
    if (a.state === "fall" || a.state === "chute") {
      if (leader) a.goal = { x: leader.x + (a.id % 5) - 2, z: leader.z + (a.id % 3) - 1 };
      a.goal ||= pick(world.spots);
      const d = Math.hypot(a.goal.x - a.x, a.goal.z - a.z);
      return { ...input, yaw: Math.atan2(a.goal.x - a.x, a.goal.z - a.z), my: d > 3 ? 1 : 0 };
    }
    a.think -= dt;
    if (a.think <= 0) {
      a.think = 0.25 + R() * 0.2;
      let target = null, best = weapon(a) ? 80 : 7;
      for (const t of actors) {
        if (t === a || t.team === a.team || (t.state !== "ground" && t.state !== "car")) continue;
        const d = Math.hypot(t.x - a.x, t.z - a.z);
        const facing = Math.abs(wrap(Math.atan2(t.x - a.x, t.z - a.z) - a.yaw)) < 1.6 || d < 15 || (a.hurtBy === t.id && time - a.hurtAt < 4);
        if (d < best && facing && sees(a, t)) { best = d; target = t; }
      }
      if (target !== a.target) { a.target = target; a.seen = 0; }
      // Make sure the gun in hand has rounds.
      const usable = a.weapons.findIndex((w) => w && (w.rounds || a.ammo[WEAPONS[w.type].ammo]));
      const current = weapon(a);
      if (usable >= 0 && (!current || (!current.rounds && !a.ammo[WEAPONS[current.type].ammo]))) act(a, "slot", usable);
      if (!target) {
        if (a.hp < 70 && a.medkits) act(a, "heal");
        reload(a);
        const next = outside(a, zone.nx, zone.nz, Math.max(2, zone.nr * 0.8));
        let item = null, range = usable < 0 ? 70 : 18;
        for (const l of loot) {
          const useful = l.kind === "weapon" ? a.weapons.includes(null) && !a.weapons.some((w) => w?.type === l.type) : l.kind === "medkit" ? a.medkits < 2 : l.kind === "armor" ? a.armor < 40 : a.weapons.some((w) => w && WEAPONS[w.type].ammo === l.type && a.ammo[l.type] < 60);
          const d = Math.hypot(l.x - a.x, l.z - a.z);
          if (useful && d < range) { range = d; item = l; }
        }
        if (item && range < 2) pickup(a, item);
        if (next && (zone.shrinking || zone.left < 25 || usable >= 0)) a.goal = { x: zone.nx + between(-0.4, 0.4) * zone.nr, z: zone.nz + between(-0.4, 0.4) * zone.nr };
        else if (item) a.goal = item;
        else if (leader && Math.hypot(leader.x - a.x, leader.z - a.z) > 9) a.goal = { x: leader.x + between(-5, 5), z: leader.z + between(-5, 5) };
        else if (!a.goal || Math.hypot(a.goal.x - a.x, a.goal.z - a.z) < 3) {
          const r = Math.max(4, zone.nr * 0.7);
          a.goal = { x: zone.nx + between(-r, r), z: zone.nz + between(-r, r) };
        }
      }
    }
    const t = a.target;
    if (t && t.state !== "dead") {
      a.seen += dt;
      const dx = t.x - a.x, dz = t.z - a.z, d = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz), w = weapon(a);
      input.yaw = a.yaw = yaw;
      input.mx = Math.sin(time * 1.7 + a.id) > 0 ? 0.55 : -0.55;
      input.my = !w ? 1 : d > (w.type === "shotgun" ? 12 : 45) ? 0.7 : outside(a) ? 0.5 : 0;
      if (a.seen > 0.7 / a.skill && (w ? d < WEAPONS[w.type].range : d < 2)) {
        const miss = (0.018 + d * 0.0004) / a.skill, from = eye(a), ty = t.y + (t.crouch ? 0.8 : 1.15);
        input.fire = true;
        input.aim = { x: (t.x - from.x) / d + between(-miss, miss), y: (ty - from.y) / d + between(-miss, miss), z: (t.z - from.z) / d + between(-miss, miss) };
      }
    } else if (a.goal) {
      const dx = a.goal.x - a.x, dz = a.goal.z - a.z;
      if (Math.hypot(dx, dz) > 1.2) { input.yaw = a.yaw = Math.atan2(dx, dz) + (a.detour > 0 ? a.detourSide : 0); input.my = 1; }
      a.detour -= dt;
    }
    return input;
  }

  function step(dt, human) {
    if (over) return;
    time += dt; plane.t += dt;
    if (zone.shrinking) {
      const [, , shrink] = ZONES[Math.min(zone.phase, ZONES.length - 1)], k = 1 - clamp(zone.left / shrink, 0, 1);
      zone.x = zone.fromX + (zone.nx - zone.fromX) * k; zone.z = zone.fromZ + (zone.nz - zone.fromZ) * k; zone.r = zone.fromR + (zone.nr - zone.fromR) * k;
    }
    zone.dmg = ZONES[Math.min(Math.max(0, zone.phase), ZONES.length - 1)][3];
    zone.left -= dt;
    if (zone.left <= 0) {
      if (!zone.shrinking) { zone.shrinking = true; zone.left = ZONES[Math.min(zone.phase, ZONES.length - 1)][2]; events.push({ type: "zone", text: "Zone is shrinking!" }); }
      else if (zone.phase < ZONES.length - 1) { Object.assign(zone, { x: zone.nx, z: zone.nz, r: zone.nr }); nextZone(); events.push({ type: "zone", text: "New safe zone marked" }); }
      else { zone.r = 0; zone.left = 0; }
    }
    for (const a of actors) {
      if (a.state === "dead") continue;
      a.cool -= dt;
      if (a.reloading > 0 && (a.reloading -= dt) <= 0) {
        const w = weapon(a);
        if (w) { const type = WEAPONS[w.type].ammo, n = Math.min(WEAPONS[w.type].mag - w.rounds, a.ammo[type]); w.rounds += n; a.ammo[type] -= n; }
      }
      if (a.healing > 0 && (a.healing -= dt) <= 0) { a.hp = Math.min(100, a.hp + 60); a.medkits--; }
      // Anyone still aboard at the far side is pushed out.
      if (a.state === "plane" && plane.t > 4 && Math.hypot(a.x, a.z) > ISLAND - 25 && a.x * plane.dx + a.z * plane.dz > 0) { a.state = "fall"; }
      // `human` is one input (actor 0) or a Map of actor id -> input.
      const input = a.bot ? botInput(a, dt) : (human instanceof Map ? human.get(a.id) : a.id === 0 ? human : null) || { mx: 0, my: 0, yaw: a.yaw };
      const bx = a.x, bz = a.z;
      move(a, input, dt);
      if (a.bot && a.state === "ground" && input.my > 0.5 && !a.target) {
        a.stuck = Math.hypot(a.x - bx, a.z - bz) < 2 * dt ? a.stuck + dt : 0;
        if (a.stuck > 0.6) { a.stuck = 0; a.detour = 1.2; a.detourSide = R() < 0.5 ? -1.6 : 1.6; if (R() < 0.3) a.goal = null; }
      }
      if (!a.bot) { a.zoomed = !!input.zoom; if (a.state === "ground") a.yaw = input.yaw; }
      if (input.fire && input.aim) shoot(a, input.aim);
      if (a.state !== "plane" && outside(a)) damage(a, zone.dmg * dt, null, "zone", false);
    }
    const left = alive(), teams = teamsAlive();
    if (teams.size <= 1) {
      const team = left[0]?.team ?? null;
      over = { winner: left[0]?.id ?? null, name: left[0]?.name ?? "Nobody", team };
      for (const a of actors) if (a.team === team) a.placement = 1;
    }
  }

  return { world, plane, actors, loot, vehicles, zone, events, step, act, predict: move, nearestLoot, nearestCar, weapon, eye, alive, damage, get time() { return time; }, get over() { return over; } };
}
