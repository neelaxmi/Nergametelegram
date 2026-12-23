import assert from "node:assert";
import { fakeFirestore } from "./server/fake-firestore.js";
import { recordMatch } from "./server/src/economy.js";
import { ensurePlayer, runPlatform } from "./lib/platform.js";
import { tierOf } from "./lib/ranks.js";

const { db, store } = fakeFirestore();
const now = Date.now();
const run = (id: string, action: string, data: any = {}, extra: any = {}) => runPlatform(db, id, action, data, { now, ...extra });
const adm = (data: any, extra: any = {}) => run("9", "admin", data, { isAdmin: true, ...extra });
const coins = (id: string) => store.get(`players/${id}`).coins;
assert.equal(tierOf(1000), "Bronze"); assert.equal(tierOf(1700), "Legendary");

// referrals: 1 invites 2, 2 invites 3
for (const [id, ref] of [["1", ""], ["2", "1"], ["3", "2"], ["4", ""]]) await ensurePlayer(db, { id, first_name: "P" + id }, ref);
await ensurePlayer(db, { id: "4", first_name: "P4" }, "1");
assert.equal(store.get("players/4").referredBy, undefined, "existing players cannot gain a referrer");
assert.equal((await run("1", "referrals")).level1, 1);
assert.equal((await run("1", "referrals")).level2, 1);
assert.equal(coins("1"), 0, "no bonus for sign-up alone");

await adm({ op: "createTournament", title: "Week 1", prizes: [100, 50] });
const tid = (await run("3", "events")).tournaments[0].id;
await run("3", "joinTournament", { id: tid }); await run("4", "joinTournament", { id: tid });
const match = (matchId: string, extra: any = {}) => recordMatch({ matchId, winner: "3", reason: "knockout", rewarded: true, ranked: true, userIds: ["3", "4"], ...extra }, db, now);
await match("f", { reason: "forfeit" });
assert.equal(coins("2"), 0, "a forfeit pays no referral bonus");
await match("m1");
assert.equal(coins("2"), 50); assert.equal(coins("1"), 20);
await match("m2");
assert.equal(coins("2"), 50, "referral paid once");
const before = coins("3");
await match("m3");
assert.equal(coins("3"), before, "daily pair cap");
assert.equal(store.get("matches/m3").capped, true);
assert.equal(store.get(`tournamentEntries/${tid}_3`).points, 9);
await adm({ op: "finishTournament", id: tid });
assert.equal(coins("3"), before + 100);
await assert.rejects(adm({ op: "finishTournament", id: tid }));

await adm({ op: "createGiveaway", title: "Gift", coins: 25, winnerCount: 2 });
const gid = (await run("1", "events")).giveaways[0].id;
await assert.rejects(adm({ op: "draw", id: gid }));
for (const id of ["1", "2", "4", "4"]) await run(id, "joinGiveaway", { id: gid });
assert.equal((await adm({ op: "draw", id: gid })).winners.length, 2);
await assert.rejects(adm({ op: "draw", id: gid }));

await assert.rejects(run("1", "admin", { op: "stats" }), /Admin only/);
await assert.rejects(adm({ op: "toString" }));
assert.equal((await adm({ op: "stats" })).users, 4);
const c = coins("4");
await adm({ op: "coins", id: "4", amount: 10, requestId: "request-0001" });
await adm({ op: "coins", id: "4", amount: 10, requestId: "request-0001" });
assert.equal(coins("4"), c + 10);
await adm({ op: "ban", id: "4", banned: true });
const sent: string[] = [];
await adm({ op: "broadcast", text: "hi" }, { send: async (id: string) => sent.push(id) });
assert.equal(sent.length, 3);
await assert.rejects(adm({ op: "settings", values: { winCoins: -1 } }));
assert.equal((await adm({ op: "settings", values: { winCoins: 40 } })).settings.winCoins, 40);
for (const op of ["players", "battles", "transactions"]) await adm({ op });
assert.equal((await run("3", "rewards")).items.length, 1);
console.log("platform tests passed");
