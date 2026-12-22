import assert from "node:assert";
import * as ch from "./src/challenges.js";
import { fakeFirestore } from "./fake-firestore.js";

const { db, store } = fakeFirestore();
const a = { id: "1", name: "Ann" }, b = { id: "2", name: "Bob" }, c = { id: "3", name: "Cat" };
const coins = (id: string) => store.get(`wallets/${id}`)?.coins ?? store.get(`players/${id}`)?.coins;
const reset = () => { store.clear(); for (const u of [a, b, c]) store.set(`players/${u.id}`, { coins: 100 }); };
const now = 1_000_000;
const create = (u = a, stake = 30, key = "request-" + Math.random().toString(36).slice(2)) => ch.createChallenge(u, stake, key, now, db);
const fight = async () => {
  const id = await create();
  await ch.acceptChallenge(b, id, now, db);
  assert.equal(await ch.startChallenge(id, "room", ["1", "2"], now, db), true);
  return id;
};

// Creating holds the stake once, even if the request is retried.
reset();
const id = await create(a, 30, "same-request");
assert.equal(await create(a, 30, "same-request"), id);
assert.equal(coins("1"), 70);
for (const bad of [9, 501, 10.5, -20, "30", NaN]) await assert.rejects(create(a, bad as number), /Stake must/);
await assert.rejects(create(a, 500), /Not enough/);
assert.equal(coins("1"), 70);

// Only one opponent, never yourself.
await assert.rejects(ch.acceptChallenge(a, id, now, db), /your own/);
const results = await Promise.allSettled([ch.acceptChallenge(b, id, now, db), ch.acceptChallenge(c, id, now, db)]);
assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected"]);
assert.deepEqual([coins("2"), coins("3")], [70, 100]);
await assert.rejects(ch.cancelChallenge("1", id, db), /Only an open/);

// Only the two players, one room, one payout.
assert.equal(await ch.startChallenge(id, "r1", ["1", "3"], now, db), false);
assert.equal(await ch.startChallenge(id, "r1", ["1", "2"], now, db), true);
assert.equal(await ch.startChallenge(id, "r2", ["1", "2"], now, db), false);
assert.equal(await ch.settleChallenge(id, "r2", "2", db), false);
assert.equal(await ch.settleChallenge(id, "r1", "3", db), false);
const paid = await Promise.all([ch.settleChallenge(id, "r1", "1", db), ch.settleChallenge(id, "r1", "1", db)]);
assert.deepEqual(paid, [true, false]);
assert.deepEqual([coins("1"), coins("2")], [130, 70]);
assert.equal(await ch.expireChallenges(now + 10 * ch.FIGHT_MS, db), 0);

// Draw refunds both.
reset();
await ch.settleChallenge(await fight(), "room", "", db);
assert.deepEqual([coins("1"), coins("2")], [100, 100]);

// Cancel refunds once, and only the creator can do it.
reset();
const open = await create();
await assert.rejects(ch.cancelChallenge("2", open, db), /not found/);
await ch.cancelChallenge("1", open, db);
await ch.cancelChallenge("1", open, db);
assert.equal(coins("1"), 100);

// Expiry: open, accepted-but-never-started, and a fight lost to a server crash.
reset();
await create();
assert.equal(await ch.expireChallenges(now + ch.OPEN_MS - 1, db), 0);
assert.equal(await ch.expireChallenges(now + ch.OPEN_MS, db), 1);
const accepted = await create();
await ch.acceptChallenge(b, accepted, now, db);
assert.equal(await ch.expireChallenges(now + ch.ACTIVE_MS, db), 1);
const crashed = await fight();
assert.equal(await ch.expireChallenges(now + ch.FIGHT_MS, db), 1);
assert.equal(await ch.settleChallenge(crashed, "room", "1", db), false);
assert.deepEqual([coins("1"), coins("2")], [100, 100]);

// Accepting a stale challenge refunds it instead.
const stale = await create();
await assert.rejects(ch.acceptChallenge(b, stale, now + ch.OPEN_MS, db), /expired/);
assert.deepEqual([coins("1"), coins("2")], [100, 100]);

// Limit on challenges in progress; lists do not leak Telegram IDs.
for (let i = 0; i < ch.MAX_LIVE; i++) await create(a, 10);
await assert.rejects(create(a, 10), /already have/);
const list = await ch.listChallenges("2", now, db);
assert.equal(list.open.length, ch.MAX_LIVE);
assert.ok(!("creatorId" in list.open[0]));
console.log("challenge tests passed");
