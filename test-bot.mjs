// The bot webhook and anti-cheat, with Telegram faked and no database.
import assert from "node:assert";
import { Watch, KICK_AT, suspiciousAim, flag } from "./server/src/anticheat.js";
import { fakeFirestore } from "./server/fake-firestore.js";

const sent = [];
globalThis.fetch = async (url, o) => { sent.push([url.split("/").pop(), JSON.parse(o.body)]); return { ok: true, json: async () => ({ ok: true }) }; };
Object.assign(process.env, { TELEGRAM_WEBHOOK_SECRET: "s", TELEGRAM_BOT_TOKEN: "t", APP_URL: "https://game.example", ADMIN_USER_IDS: "1" });
const handler = (await import("./api/telegram-webhook.js")).default;
const res = { status() { return this; }, json() { return this; }, end() { return this; } };
const say = async (body) => { sent.length = 0; await handler({ headers: { "x-telegram-bot-api-secret-token": "s" }, body }, res); return sent; };
const message = (id, text) => ({ message: { text, chat: { id, type: "private" }, from: { id, first_name: "<Neel>" } } });
console.error = () => {}; // the missing database is expected here

let [[, start]] = await say(message(5, "/start"));
const buttons = start.reply_markup.inline_keyboard.flat();
assert.equal(start.parse_mode, "HTML");
assert.ok(start.text.includes("&lt;Neel&gt;"));
for (const label of ["PLAY NOW", "Profile", "Leaderboard", "Invite", "Gem Shop", "Developer", "Website"]) assert.ok(buttons.some((b) => b.text.includes(label)), label);

const tapped = await say({ callback_query: { id: "q", data: "developer", from: { id: 5 }, message: { chat: { id: 5, type: "private" } } } });
assert.equal(tapped[0][0], "answerCallbackQuery");
for (const part of ["Saksham", "Neelaxmi Edtech", "neelaxmi.vercel.app"]) assert.ok(tapped[1][1].text.includes(part));

assert.deepEqual((await say(message(1, "/setup"))).map(([m]) => m), ["setMyCommands", "setMyShortDescription", "setMyDescription", "setChatMenuButton", "sendMessage"]);
assert.deepEqual((await say(message(5, "/setup"))).map(([m]) => m), ["sendMessage"]); // not an admin

let left = 0; const watch = new Watch(), client = { sessionId: "a", leave: () => left++ };
for (let i = 0; i < KICK_AT + 5; i++) watch.strike(client, "demo-x", "test");
assert.equal(left, 1); assert.ok(watch.kicked.has("a"));
assert.equal(suspiciousAim(30, 25), true); assert.equal(suspiciousAim(10, 10), false);
const { db, store } = fakeFirestore();
await flag("9", "a", db); await flag("9", "b", db);
assert.equal(store.get("cheatFlags/9").count, 2);
console.log("bot and anti-cheat tests passed");
