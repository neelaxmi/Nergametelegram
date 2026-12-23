import { Client } from "colyseus.js";
const c = new Client("ws://localhost:2599");
const play = async (demoId) => {
  const q = await c.joinOrCreate("ranked_queue", { demoId });
  const seat = await new Promise((ok) => q.onMessage("seat", ok));
  const r = await c.consumeSeatReservation(seat);
  q.leave();
  return r;
};
const [a, b] = await Promise.all([play("one"), play("two")]);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
await wait(500);
console.log("phase", a.state.phase, "same room", a.roomId === b.roomId);
a.send("move", 1); b.send("move", -1); await wait(1500);
a.send("action", "heavy"); await wait(700);
console.log("hp", [...a.state.players.values()].map((p) => p.hp));
await c.joinOrCreate("ranked_duel", { demoId: "x" }).then(() => console.log("BAD: direct join"), (e) => console.log("direct join refused:", e.message));
process.exit(0);
