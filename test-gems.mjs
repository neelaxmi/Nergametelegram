import assert from "node:assert";
import * as g from "./lib/gems.js";
import { createMatch, applyBoost } from "./server/src/royale/sim.js";
import { fakeFirestore } from "./server/fake-firestore.js";

const { db, store } = fakeFirestore();
const gems = () => store.get("players/7")?.gems || 0;
const calls = [], call = async (method, body) => (calls.push([method, body]), "https://t.me/$invoice");
store.set("players/7", { coins: 40 });

// 1 Star = 3 Gems, minimum 10 Stars.
for (const bad of [9, 0, 10.5, "10", 2501]) await assert.rejects(g.createGemInvoice("7", bad, call), /Choose 10/);
await g.createGemInvoice("7", 10, call);
assert.deepEqual([calls[0][1].currency, calls[0][1].prices[0].amount, calls[0][1].title], ["XTR", 10, "30 Gems"]);

const q = { id: "q", from: { id: 7 }, currency: "XTR", total_amount: 10, invoice_payload: "gems:7:10" };
assert.equal(await g.answerCheckout(q, call), true);
assert.equal(await g.answerCheckout({ ...q, from: { id: 8 } }, call), false);
assert.equal(await g.answerCheckout({ ...q, total_amount: 5, invoice_payload: "gems:7:5" }, call), false);

// A payment reported twice is credited once, and coins are untouched.
const payment = { currency: "XTR", total_amount: 10, invoice_payload: "gems:7:10", telegram_payment_charge_id: "abc/1" };
await Promise.all([g.creditPurchase(db, "7", payment), g.creditPurchase(db, "7", payment)]);
assert.equal(gems(), 30); assert.equal(store.get("players/7").coins, 40);

await assert.rejects(g.buyBoost(db, "7", "rifle", "request-1"), /Not enough/);
await g.buyBoost(db, "7", "armor", "request-2");
await g.buyBoost(db, "7", "armor", "request-2");
assert.equal(gems(), 0);
await assert.rejects(g.buyBoost(db, "7", "nothing", "request-3"), /Unknown/);

await g.refundPurchase(db, "7", "abc/1", call);
assert.equal(gems(), -30);
await assert.rejects(g.refundPurchase(db, "7", "abc/1", call), /No refundable/);

const actor = createMatch({ seed: 1, players: 2 }).actors[0];
applyBoost(actor, "rifle"); assert.equal(actor.weapons[0].type, "rifle"); assert.equal(actor.ammo.medium, 60);
console.log("gem tests passed");
