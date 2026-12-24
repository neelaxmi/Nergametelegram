import assert from "node:assert";
import * as t from "./src/teams.js";
import { fakeFirestore } from "./fake-firestore.js";

const { db, store } = fakeFirestore();
const coins = (id: string) => store.get(`wallets/${id}`)?.coins ?? store.get(`players/${id}`)?.coins;
const ids = Array.from({ length: 20 }, (_, i) => String(i + 1));
const A = ids.slice(0, 10), B = ids.slice(10);
const reset = () => { store.clear(); for (const id of ids) store.set(`players/${id}`, { coins: 100 }); };
const now = 1_000_000;
const total = () => ids.reduce((s, id) => s + coins(id), 0);

// 10 v 10: everyone pays once, winners share the pot equally, one payout only.
reset();
assert.deepEqual(await t.startTeamMatch("m1", 50, [A, B], now, db), { ok: true, short: [] });
assert.equal(total(), 1000);
assert.equal((await t.startTeamMatch("m1", 50, [A, B], now, db)).ok, false);
assert.equal(total(), 1000);
const paid = await Promise.all([t.settleTeamMatch("m1", 0, db), t.settleTeamMatch("m1", 0, db)]);
assert.deepEqual(paid, [true, false]);
assert.ok(A.every((id) => coins(id) === 150) && B.every((id) => coins(id) === 50));
assert.equal(total(), 2000);

// One player short: nobody is charged.
reset(); store.set("players/20", { coins: 5 });
assert.deepEqual(await t.startTeamMatch("m2", 50, [A, B], now, db), { ok: false, short: ["20"] });
assert.ok(A.every((id) => coins(id) === 100));

// Unequal teams, repeated players and bad fees are refused.
reset();
for (const [fee, teams] of [[50, [["1", "2"], ["3"]]], [50, [["1"], ["1"]]], [50, [[], []]], [9, [["1"], ["2"]]], [501, [["1"], ["2"]]]] as any[])
  assert.equal((await t.startTeamMatch("bad", fee, teams, now, db)).ok, false);
assert.equal(total(), 2000);

// Draw and crash both refund.
await t.startTeamMatch("m3", 40, [A, B], now, db);
await t.settleTeamMatch("m3", -1, db);
assert.equal(total(), 2000);
await t.startTeamMatch("m4", 40, [A, B], now, db);
assert.equal(await t.expireTeamMatches(now + 1000, db), 0);
assert.equal(await t.expireTeamMatches(now + t.TEAM_FIGHT_MS + 1, db), 1);
assert.equal(await t.expireTeamMatches(now + 2 * t.TEAM_FIGHT_MS, db), 0);
assert.ok(ids.every((id) => coins(id) === 100));
assert.equal(await t.settleTeamMatch("m4", 0, db), false);

console.log("team tests passed");
