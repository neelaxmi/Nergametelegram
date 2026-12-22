import assert from "node:assert";
import { recordMatch } from "./src/economy.js";

const store = new Map<string, any>();
const db = {
  collection: (c: string) => ({ doc: (d: string) => `${c}/${d}` }),
  runTransaction: async (fn: any) => fn({
    get: async (k: string) => ({ exists: store.has(k), data: () => store.get(k) }),
    set: (k: string, v: any) => store.set(k, { ...store.get(k), ...v }),
  }),
};
const m = { matchId: "m1", winner: "a", reason: "knockout", rewarded: true, userIds: ["a", "b"] };
assert.equal(await recordMatch(m, db), true);
assert.equal(await recordMatch(m, db), false);
assert.equal(store.get("wallets/a").coins, 20);
assert.equal(store.get("wallets/b").coins, 5);
assert.equal(store.get("players/a").wins, 1);
await recordMatch({ ...m, matchId: "m2", rewarded: false }, db);
assert.equal(store.get("wallets/a").coins, 20);
await recordMatch({ ...m, matchId: "m3", ranked: true }, db);
assert.equal(store.get("players/a").rating, 1016);
assert.equal(store.get("players/b").rating, 984);
console.log("economy tests passed");
