import assert from "node:assert";
import { createMatch } from "./server/src/royale/sim.js";

for (const seed of [1, 2, 3, 4]) {
  const m = createMatch({ seed }), me = m.actors[0];
  me.bot = true; // let the whole lobby play itself
  const stats = {}, t0 = Date.now();
  let steps = 0, armed = 0;
  while (!m.over && steps < 30 * 900) {
    m.step(1 / 30); steps++;
    for (const e of m.events.splice(0)) if (e.type === "kill") stats[e.how] = (stats[e.how] || 0) + 1;
    if (steps === 30 * 60) armed = m.alive().filter((a) => a.weapons.some(Boolean)).length;
    for (const a of m.actors) assert.ok(Number.isFinite(a.x + a.y + a.z + a.hp), "bad number");
  }
  console.log(`seed ${seed}: ${(steps / 30) | 0}s, winner ${m.over?.name}, armed@60s ${armed}, ms/step ${((Date.now() - t0) / steps).toFixed(2)}`, JSON.stringify(stats));
  assert.ok(m.over, "match must end");
}

// loot, weapons and vehicles
const m = createMatch({ seed: 9, players: 2 }), [me, foe] = m.actors;
foe.bot = false;
for (let i = 0; i < 90; i++) m.step(1 / 30, { mx: 0, my: 0, yaw: 0 });
m.act(me, "jump"); assert.equal(me.state, "fall");
for (let i = 0; i < 900 && me.state !== "ground"; i++) m.step(1 / 30, { mx: 0, my: 0, yaw: 0 });
assert.equal(me.state, "ground");
const gun = m.loot.find((l) => l.kind === "weapon");
Object.assign(me, { x: gun.x, z: gun.z, y: gun.y });
m.act(me, "pickup"); assert.ok(me.weapons[0]);
const car = m.vehicles[0];
Object.assign(me, { x: car.x + 2, z: car.z, y: car.y });
m.act(me, "car"); assert.equal(me.state, "car");
const from = { x: car.x, z: car.z };
for (let i = 0; i < 30; i++) m.step(1 / 30, { mx: 0, my: 1, yaw: 0 });
assert.ok(Math.hypot(car.x - from.x, car.z - from.z) > 3, "car should move");
m.act(me, "car"); assert.equal(me.state, "ground");
// every house can be entered through its door, and walls still stop you
const w = createMatch({ seed: 5 }).world;
for (const h of w.houses) {
  const [dx, dz] = [[0, -1], [0, 1], [-1, 0], [1, 0]][h.door];
  const p = { x: h.x + dx * (h.w / 2 + 2), y: h.y, z: h.z + dz * (h.d / 2 + 2) };
  for (let i = 0; i < 60 && !w.inside(p.x, p.z); i++) { p.x -= dx * 0.2; p.z -= dz * 0.2; w.collide(p, 0.45); }
  assert.ok(w.inside(p.x, p.z), "door is blocked");
}
assert.ok(w.houses.length > 20 && w.furniture.length === w.houses.length * 4);
console.log("royale tests passed");
