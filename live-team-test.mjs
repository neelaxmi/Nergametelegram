// Needs the game server running locally: PORT=2599 ALLOW_DEMO_MODE=true node server/dist/index.js
import assert from "node:assert";
import { Client } from "colyseus.js";
const url = "ws://localhost:2599";
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const quiet = (r) => { for (const t of ["fx", "hit", "note", "paid"]) r.onMessage(t, () => {}); return r; };

// Demo users cannot open a paid room.
await assert.rejects(new Client(url).create("team_battle", { demoId: "x", size: 2, fee: 20 }), /Telegram/);
await assert.rejects(new Client(url).create("team_battle", { demoId: "x", size: 11, fee: 0 }), /Team size/);

// 10 v 10 with twenty real connections.
const host = quiet(await new Client(url).create("team_battle", { demoId: "p0", size: 10, fee: 0 }));
const rooms = [host];
for (let i = 1; i < 20; i++) rooms.push(quiet(await new Client(url).joinById(host.roomId, { demoId: `p${i}` })));
await assert.rejects(new Client(url).joinById(host.roomId, { demoId: "late" }));
await wait(300);
const teams = [...host.state.players.values()].map((p) => p.team);
assert.equal(teams.filter((t) => t === 0).length, 10);
rooms.slice(0, 19).forEach((r) => r.send("ready", true));
await wait(300);
assert.equal(host.state.phase, "lobby"); // one player is not ready
rooms[19].send("ready", true);
await wait(500);
assert.equal(host.state.phase, "fighting");
const before = host.state.players.get(host.sessionId).x;
host.send("move", { x: 1, y: 0 });
await wait(600);
assert.ok(host.state.players.get(host.sessionId).x > before + 1);
// One whole team leaves: the other wins.
for (const r of rooms) if (host.state.players.get(r.sessionId).team === 1) r.leave();
await wait(600);
assert.equal(host.state.phase, "finished");
assert.equal(host.state.winner, 0);
console.log("live 10v10: ok");

// Free practice with bots runs to a result.
const solo = quiet(await new Client(url).create("team_battle", { demoId: "solo", size: 3, fee: 0 }));
solo.send("bots"); await wait(200);
solo.send("ready", true); await wait(500);
assert.equal(solo.state.players.size, 6);
for (let i = 0; i < 260 && solo.state.phase !== "finished"; i++) await wait(500);
assert.equal(solo.state.phase, "finished");
console.log("live bots: ok, winner", solo.state.winner, solo.state.reason);
process.exit(0);
