/** Real Colyseus server and clients with signed Telegram data; only Firestore is faked. */
import assert from "node:assert";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import admin from "firebase-admin";
import { fakeFirestore } from "./fake-firestore.js";

const TOKEN = "1:test-token", PORT = 2598;
const { db, store } = fakeFirestore();
const firestore = Object.assign(() => db, { FieldValue: { serverTimestamp: () => Date.now() } });
Object.defineProperty(admin, "firestore", { value: firestore });
Object.defineProperty(admin, "database", { value: () => ({}) });
Object.defineProperty(admin, "apps", { value: [{}] });
Object.assign(process.env, { TELEGRAM_BOT_TOKEN: TOKEN, PORT: String(PORT), ALLOW_DEMO_MODE: "false",
  FIREBASE_SERVICE_ACCOUNT_JSON: "{}", FIREBASE_DATABASE_URL: "https://example.invalid" });
await import("./src/index.js");
// The browser client lives in the frontend's node_modules.
const { Client } = createRequire(new URL("../package.json", import.meta.url))("colyseus.js");

function initData(id: number, name: string) {
  const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id, first_name: name }) });
  const data = [...p].sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("\n");
  const key = crypto.createHmac("sha256", "WebAppData").update(TOKEN).digest();
  p.set("hash", crypto.createHmac("sha256", key).update(data).digest("hex"));
  return p.toString();
}
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
async function until(test: () => any, label: string) {
  for (let i = 0; i < 200; i++) { if (test()) return; await wait(50); }
  throw new Error("Timed out: " + label);
}
async function player(id: number, name: string) {
  store.set(`players/${id}`, { coins: 100 });
  const options = { initData: initData(id, name) };
  const client = new Client(`ws://localhost:${PORT}`);
  const lobby = await client.joinOrCreate("challenge_lobby", options);
  const me = { client, lobby, options, list: null as any, problem: "" };
  lobby.onMessage("list", (l: any) => (me.list = l));
  lobby.onMessage("problem", (m: string) => (me.problem = m));
  return me;
}
const listen = (room: any) => { room.onMessage("fx", () => {}); return room; };

const ann = await player(1, "Ann"), bob = await player(2, "Bob"), eve = await player(3, "Eve");
await assert.rejects(new Client(`ws://localhost:${PORT}`).joinOrCreate("challenge_lobby", { demoId: "x" }), /Telegram/);

ann.lobby.send("create", { stake: 40, requestId: "live-test-1" });
await until(() => ann.list?.mine.length === 1, "create");
const id = ann.list.mine[0].id;
bob.lobby.send("accept", { id });
await until(() => bob.list?.mine[0]?.status === "active", "accept");
assert.deepEqual([store.get("wallets/1").coins, store.get("wallets/2").coins], [60, 60]);

await assert.rejects(eve.client.joinOrCreate("challenge_duel", { ...eve.options, challengeId: id }), /cannot enter/);
const r1 = listen(await ann.client.joinOrCreate("challenge_duel", { ...ann.options, challengeId: id }));
const r2 = listen(await bob.client.joinOrCreate("challenge_duel", { ...bob.options, challengeId: id }));
assert.equal(r1.roomId, r2.roomId, "both players must land in one room");
await until(() => r1.state.phase === "fighting", "fight start");
assert.equal(store.get(`challenges/${id}`).status, "fighting");

await r2.leave(); // leaving on purpose forfeits
await until(() => store.get(`challenges/${id}`).status === "settled", "settlement");
assert.deepEqual([store.get("wallets/1").coins, store.get("wallets/2").coins], [140, 60]);
await until(() => store.get("players/1").wins === 1, "history");
assert.equal(store.get("players/1").coins, 140);
await r1.leave();

await wait(1100); // lobby rate limit window
ann.lobby.send("create", { stake: 40, requestId: "live-test-2" });
await until(() => ann.list.mine[0]?.status === "open" && ann.list.mine[0].id !== id, "second create");
ann.lobby.send("cancel", { id: ann.list.mine[0].id });
await until(() => ann.list.mine.length === 0, "cancel");
assert.equal(store.get("wallets/1").coins, 140);
// A server restart during a fight must refund both, not award a forfeit.
const { matchMaker } = await import("@colyseus/core");
await wait(1100);
ann.lobby.send("create", { stake: 40, requestId: "live-test-3" });
await until(() => ann.list.mine[0]?.status === "open", "third create");
const id3 = ann.list.mine[0].id;
bob.lobby.send("accept", { id: id3 });
await until(() => store.get(`challenges/${id3}`).status === "active", "third accept");
const s1 = listen(await ann.client.joinOrCreate("challenge_duel", { ...ann.options, challengeId: id3 }));
const s2 = listen(await bob.client.joinOrCreate("challenge_duel", { ...bob.options, challengeId: id3 }));
await until(() => s1.state.phase === "fighting", "third fight");
(matchMaker.getLocalRoomById(s2.roomId) as any).onBeforeShutdown();
await until(() => store.get(`challenges/${id3}`).status === "refunded", "shutdown refund");
assert.deepEqual([store.get("wallets/1").coins, store.get("wallets/2").coins], [140, 60]);
console.log("live challenge test passed");
process.exit(0);
