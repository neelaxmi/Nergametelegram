// Needs the game server running locally: PORT=2599 ALLOW_DEMO_MODE=true node server/dist/index.js
import assert from "node:assert";
import { Client } from "colyseus.js";
import { createNetMatch } from "./src/royale/net.js";
const url = "ws://localhost:2599";
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const open = async (how) => {
  const r = await how(new Client(url));
  r.onMessage("note", () => {}); r.onMessage("paid", () => {});
  r.init = new Promise((ok) => r.onMessage("init", ok));
  return r;
};

await assert.rejects(new Client(url).create("royale", { demoId: "x", teamSize: 4, fee: 20 }), /Telegram/);
await assert.rejects(new Client(url).create("royale", { demoId: "x", teamSize: 3, fee: 0 }), /Team size/);

// An open challenge is listed, two friends share a team, bots fill the rest.
const host = await open((c) => c.create("royale", { demoId: "a", teamSize: 4, fee: 0, open: true }));
const list = await new Client(url).joinOrCreate("royale_list", {});
const rooms = await new Promise((ok) => { list.onMessage("list", ok); list.send("list"); });
assert.ok(rooms.some((r) => r.id === host.roomId && r.joined === 1 && r.capacity === 20));
const friend = await open((c) => c.joinById(host.roomId, { demoId: "b" }));
await wait(300);
friend.send("start"); await wait(200);
assert.equal(host.state.phase, "lobby"); // only the host starts
host.send("start");
const [a, b] = await Promise.all([host.init, friend.init]);
assert.equal(a.seed, b.seed); assert.equal(a.roster.length, 20);
assert.equal(a.roster[a.you].team, a.roster[b.you].team);
await assert.rejects(new Client(url).joinById(host.roomId, { demoId: "late" }));

const A = createNetMatch(host, a), B = createNetMatch(friend, b);
const idle = { mx: 0, my: 0, yaw: 0, fire: false, zoom: false };
const run = async (seconds, input = idle) => { for (let i = 0; i < seconds * 30; i++) { A.step(1 / 30, input); B.step(1 / 30, idle); await wait(33); } };
const me = A.actors[a.you];
assert.equal(me.state, "plane");
await run(5);
A.act(me, "jump"); await run(1);
assert.notEqual(me.state, "plane");
assert.equal(B.actors[a.you].state, me.state); // the friend sees it too
await run(14);
assert.equal(me.state, "ground");
const start = { x: me.x, z: me.z };
await run(3, { ...idle, my: 1 }); await run(1);
assert.ok(Math.hypot(me.x - start.x, me.z - start.z) > 4, "should have walked");
assert.ok(Math.hypot(B.actors[a.you].x - me.x, B.actors[a.you].z - me.z) < 2, "both phones agree");
console.log("live squad: ok,", A.alive().length, "alive");

// 10 vs 10 with real connections; one side leaving (free match) hands over to bots.
const big = await open((c) => c.create("royale", { demoId: "p0", teamSize: 10, fee: 0 }));
const all = [big];
for (let i = 1; i < 20; i++) all.push(await open((c) => c.joinById(big.roomId, { demoId: `p${i}` })));
await assert.rejects(new Client(url).joinById(big.roomId, { demoId: "extra" }));
big.send("start");
const inits = await Promise.all(all.map((r) => r.init));
assert.equal(inits[0].roster.filter((p) => p.team === 0 && !p.bot).length, 10);
assert.equal(inits[0].roster.filter((p) => p.team === 1 && !p.bot).length, 10);
console.log("live 10v10: ok");
process.exit(0);
