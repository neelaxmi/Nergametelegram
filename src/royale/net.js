/** A phone's copy of a match that runs on the game server. It never decides anything itself. */
import { createMatch, WEAPONS } from "../../server/src/royale/sim.js";

const STATES = ["plane", "fall", "chute", "ground", "car", "dead"];
const turn = (from, to, k) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k;

export function createNetMatch(room, init) {
  const match = createMatch({ seed: init.seed, roster: init.roster });
  const me = init.you, targets = [], carTargets = [];
  let over = null, sentAt = 0, last = "";
  match.me = me;
  match.fee = init.fee;
  match.loot.splice(0, match.loot.length, ...init.loot);

  function apply(snap, first) {
    match.plane.t = snap.t;
    const [x, z, r, nx, nz, nr, left, shrinking] = snap.zone;
    Object.assign(match.zone, { x, z, r, nx, nz, nr, left, shrinking: !!shrinking });
    for (const [i, cx, cy, cz, yaw, speed, hp, driver, dead] of snap.cars) {
      const v = match.vehicles[i];
      carTargets[i] = { x: cx, y: cy, z: cz, yaw };
      Object.assign(v, { speed, hp, driver: driver < 0 ? null : driver, dead: !!dead });
      if (first) Object.assign(v, carTargets[i]);
    }
    snap.actors.forEach((s, i) => {
      const a = match.actors[i], [ax, ay, az, yaw, pitch, state, hp, armor, slot, w0, w1, crouch, reloading, healing, kills, car, vy, medkits, placement] = s;
      const next = STATES[state], changed = a.state !== next;
      targets[i] = { x: ax, y: ay, z: az, yaw };
      Object.assign(a, { state: next, hp, armor, slot, crouch: !!crouch, reloading, healing, kills, vy, medkits, placement: placement || undefined, car: car < 0 ? null : match.vehicles[car] });
      a.weapons = [w0, w1].map((w) => (w ? { type: w[0], rounds: w[1] } : null));
      for (const w of [w0, w1]) if (w) a.ammo[WEAPONS[w[0]].ammo] = w[2];
      if (i !== me) a.pitch = pitch;
      if (first || changed || Math.hypot(a.x - ax, a.z - az) > 8) Object.assign(a, { x: ax, y: ay, z: az, yaw });
    });
  }
  apply(init.snap, true);

  room.onMessage("snap", (snap) => {
    for (const l of snap.added) match.loot.push(l);
    if (snap.removed.length) {
      const gone = new Set(snap.removed);
      for (let i = match.loot.length - 1; i >= 0; i--) if (gone.has(match.loot[i].id)) match.loot.splice(i, 1);
    }
    apply(snap, false);
    match.events.push(...snap.events);
  });
  room.onMessage("over", ({ team }) => { over = { team, winner: null, name: "" }; });

  /** Smooths other fighters towards the server, and moves your own at once so controls feel direct. */
  function step(dt, human) {
    match.plane.t += dt;
    const k = Math.min(1, dt * 12);
    match.vehicles.forEach((v, i) => { const t = carTargets[i]; if (t) { v.x += (t.x - v.x) * k; v.y += (t.y - v.y) * k; v.z += (t.z - v.z) * k; v.yaw = turn(v.yaw, t.yaw, k); } });
    match.actors.forEach((a, i) => {
      const t = targets[i];
      if (!t) return;
      if (i === me && ["ground", "fall", "chute"].includes(a.state)) {
        const events = match.events.length;
        a.zoomed = !!human.zoom; if (a.state === "ground") a.yaw = human.yaw;
        const before = a.state;
        match.predict(a, human, dt);
        a.state = before; // only the server changes what you are doing
        match.events.length = events;
        const pull = Math.min(1, dt * (human.mx || human.my ? 1.2 : 6));
        a.x += (t.x - a.x) * pull; a.z += (t.z - a.z) * pull; a.y += (t.y - a.y) * pull;
      } else {
        a.x += (t.x - a.x) * k; a.y += (t.y - a.y) * k; a.z += (t.z - a.z) * k;
        if (i !== me) a.yaw = turn(a.yaw, t.yaw, k);
      }
    });
    // Controls go up 20 times a second, or at once when a button changes.
    const now = performance.now(), key = `${human.fire}${human.zoom}`;
    if (now - sentAt > 50 || key !== last) {
      sentAt = now; last = key;
      room.send("input", human);
    }
  }

  return Object.assign(Object.create(match, { over: { get: () => over } }), {
    step,
    act: (_actor, name, value) => room.send("act", { name, value }),
    online: true,
  });
}
