import crypto from "node:crypto";
import { getFirestore } from "./firebase.js";
import { ensurePlayer, runPlatform } from "../lib/platform.js";
import { runQuery } from "../lib/queries.js";
import { tierOf } from "../lib/ranks.js";
import { sendMessage } from "../lib/telegram.js";
import { answerCheckout, creditPurchase, refundPurchase } from "../lib/gems.js";

const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const HELP = "Commands:\n/start - main menu\n/developer - about the game\n/profile - your stats and Gaming ID\n/leaderboard - top players\n/referral - your invite link\n/terms - Gem purchase terms\n/paysupport - help with a payment";
const TERMS = "Gems are bought with Telegram Stars and used only for match boosts in this game. A spent Gem is used up. Gems and coins have no money value and cannot be withdrawn, sold or transferred. For payment problems send /paysupport followed by your message.";
const SITE = "https://neelaxmi.vercel.app";
const ABOUT = `👨‍💻 <b>Developer:</b> Saksham\n🏢 <b>Owner:</b> Neelaxmi Edtech\n🌐 <b>Website:</b> ${SITE}`;
const ADMIN_HELP = "Admin commands:\n/setup - publish the bot menu\n/flags - suspected cheaters\n/ban <player id>\n/unban <player id>\n/refund <player id> <payment id>";
const COMMANDS = [["start", "Main menu"], ["profile", "My stats and Gaming ID"], ["leaderboard", "Top players"], ["referral", "Invite friends"], ["developer", "Developer and owner"], ["help", "All commands"], ["terms", "Gem purchase terms"], ["paysupport", "Help with a payment"]];
const HTML = { parse_mode: "HTML" };
const escape = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const webApp = (text, query = "") => ({ text, web_app: { url: (process.env.APP_URL || "") + query } });
const site = { text: "🌐 Website", url: SITE };
const keyboard = (...rows) => ({ reply_markup: { inline_keyboard: rows.map((r) => r.filter((b) => b.url || b.callback_data || b.web_app?.url.startsWith("https://"))).filter((r) => r.length) } });

function mainMenu(firstName) {
  return [`⚔️ <b>CRYPTO BATTLE ARENA</b>\n\nWelcome, <b>${escape(firstName)}</b>!\n\n🪂 <b>Island Royale</b> · squads, bots, open challenges\n🥊 <b>1v1 Arena</b> · live fights and ranked matches\n🏆 Ranks from Bronze to Legendary\n🎁 Tournaments, giveaways and referral rewards\n\n<i>A Neelaxmi Edtech game</i>`,
    { ...HTML, ...keyboard(
      [webApp("🎮 PLAY NOW")],
      [{ text: "👤 My Profile", callback_data: "profile" }, { text: "🏆 Leaderboard", callback_data: "leaderboard" }],
      [{ text: "👥 Invite Friends", callback_data: "referral" }, webApp("💎 Gem Shop", "?tab=me")],
      [{ text: "👨‍💻 Developer", callback_data: "developer" }, { text: "ℹ️ Help", callback_data: "help" }],
      [site],
    ) }];
}

async function telegram(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${(process.env.TELEGRAM_BOT_TOKEN || "").trim()}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!data.ok) throw new Error(`${method}: ${data.description || r.status}`);
}

/** Sets the "/" command list, the bot description and the Play button beside the message box. */
async function setup() {
  await telegram("setMyCommands", { commands: COMMANDS.map(([command, description]) => ({ command, description })) });
  await telegram("setMyShortDescription", { short_description: "Island Royale and 1v1 battles. By Neelaxmi Edtech." });
  await telegram("setMyDescription", { description: "Crypto Battle Arena: squad battle royale, live 1v1 fights, ranks and rewards.\n\nDeveloper: Saksham\nOwner: Neelaxmi Edtech\nneelaxmi.vercel.app" });
  if (process.env.APP_URL) await telegram("setChatMenuButton", { menu_button: { type: "web_app", text: "Play", web_app: { url: process.env.APP_URL } } });
}

async function moderate(db, adminId, command, arg) {
  if (command === "/setup") {
    try { await setup(); return ["Bot menu, commands and description are updated."]; }
    catch (error) { return [`Setup failed: ${error.message}`]; }
  }
  if (!db) return ["The database is not available."];
  if (command === "/flags") {
    const snap = await db.collection("cheatFlags").orderBy("updatedAt", "desc").limit(15).get();
    const lines = snap.docs.map((d) => `${d.id} · ${d.data().count}× · ${d.data().reason}`);
    return [lines.length ? `Suspected cheating (check before banning):\n${lines.join("\n")}` : "No flags."];
  }
  try {
    await runPlatform(db, adminId, "admin", { op: "ban", id: arg.trim(), banned: command === "/ban" }, { isAdmin: true });
    return [command === "/ban" ? "Player banned." : "Player unbanned."];
  } catch (error) { return [error.message]; }
}

const admins = () => (process.env.ADMIN_USER_IDS || "").split(",").map((x) => x.trim()).filter(Boolean);

async function answer(user, command, arg) {
  const appUrl = process.env.APP_URL || "";
  const play = (label, query = "") => (appUrl ? { reply_markup: { inline_keyboard: [[{ text: label, web_app: { url: appUrl + query } }]] } } : {});
  let db = null, player = null;
  try { db = getFirestore(); player = await ensurePlayer(db, user, arg.startsWith("ref_") ? arg.slice(4) : ""); }
  catch (error) { console.error("Webhook database error:", error.message); }
  if (command === "/terms") return [TERMS];
  if (command === "/developer") return [ABOUT, { ...HTML, ...keyboard([site], [webApp("🎮 PLAY NOW")]) }];
  if (command === "/paysupport") {
    if (!arg) return ["Send /paysupport followed by your problem and the Payment ID, for example:\n/paysupport Gems not added, ID abc123"];
    const sent = await Promise.all(admins().map((id) => sendMessage(id, `Payment help from ${user.first_name} (ID ${user.id}):\n${arg}`)));
    return [sent.some(Boolean) ? "Your message was sent to the game team." : "Support is not set up yet. Please try again later."];
  }
  if (player?.banned) return ["Your account is banned."];
  if (["/setup", "/flags", "/ban", "/unban"].includes(command) && admins().includes(user.id)) return moderate(db, user.id, command, arg);
  if (command === "/refund" && admins().includes(user.id)) {
    const [target = "", chargeId = ""] = arg.split(" ");
    if (!db || !/^\d+$/.test(target) || !chargeId) return ["Use: /refund <player id> <payment id>"];
    try { await refundPurchase(db, target, chargeId); return ["Refunded. The Gems were removed."]; }
    catch (error) { return [`Refund failed: ${error.message}`]; }
  }
  if (command === "/start") {
    const room = /^room_([\w-]{4,32})$/.exec(arg)?.[1];
    const team = /^team_([\w-]{4,32})$/.exec(arg)?.[1];
    if (team) return ["🛡 Your team is waiting! Tap to join the team battle.", play("Join team battle", `?team=${team}`)];
    return room ? ["⚔️ You have been challenged! Tap to enter the battle.", play("Accept battle", `?room=${room}`)]
      : mainMenu(user.first_name);
  }
  if (!db) return ["This feature is not available yet.", play("▶️ Play")];
  if (command === "/profile") return [`👤 ${player.displayName}\nGaming ID: ${user.id}\nRank: ${tierOf(player.rating ?? 1000)} (${player.rating ?? 1000})\nCoins: ${player.coins || 0}\nWins ${player.wins || 0} · Losses ${player.losses || 0}`, play("Open dashboard")];
  if (command === "/leaderboard") {
    const { items } = await runQuery(db, user.id, "leaderboard", { limit: 10 });
    return [`🏆 Top players\n${items.map((p, i) => `${i + 1}. ${p.displayName} · ${tierOf(p.rating)} ${p.rating}`).join("\n") || "No players yet."}`];
  }
  if (command === "/referral") {
    const r = await runPlatform(db, user.id, "referrals");
    return [`👥 Your invite link:\nhttps://t.me/${process.env.BOT_USERNAME}?start=ref_${user.id}\n\nLevel 1: ${r.level1} · Level 2: ${r.level2} · Earned: ${r.earned} coins\nBonus is paid after your friend finishes a real match.`];
  }
  return [admins().includes(user.id) ? `${HELP}\n\n${ADMIN_HELP}` : HELP, keyboard([webApp("🎮 PLAY NOW")], [site])];
}

export default async function handler(req, res) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET || "";
  if (!secret || !same(String(req.headers["x-telegram-bot-api-secret-token"] || ""), secret)) return res.status(401).end();
  const msg = req.body?.message, checkout = req.body?.pre_checkout_query;
  const tap = req.body?.callback_query;
  if (tap?.from && ["profile", "leaderboard", "referral", "developer", "help"].includes(tap.data)) {
    const user = { id: String(tap.from.id), username: tap.from.username || "", first_name: tap.from.first_name || "Player" };
    try {
      await telegram("answerCallbackQuery", { callback_query_id: tap.id }).catch((error) => console.error(error.message));
      if (tap.message?.chat?.type === "private") await sendMessage(tap.message.chat.id, ...(await answer(user, `/${tap.data}`, "")));
    } catch (error) { console.error("Menu button error:", error); }
  }
  if (checkout) {
    try { await answerCheckout(checkout); } catch (error) { console.error("Checkout error:", error); }
  }
  if (msg?.successful_payment && msg.from) {
    const userId = String(msg.from.id), payment = msg.successful_payment;
    try {
      const db = getFirestore();
      await ensurePlayer(db, { id: userId, username: msg.from.username || "", first_name: msg.from.first_name || "Player" });
      const gems = await creditPurchase(db, userId, payment);
      if (gems) await sendMessage(msg.chat.id, `✅ ${gems} Gems added.\nPayment ID: ${payment.telegram_payment_charge_id}`);
    } catch (error) {
      // An error status makes Telegram send the payment again, so paid Gems are not lost.
      console.error("Gem credit failed:", payment.telegram_payment_charge_id, error);
      return res.status(500).json({ ok: false });
    }
  }
  if (msg?.text?.startsWith("/") && msg.chat?.type === "private" && msg.from) {
    const [command, ...rest] = msg.text.split(/\s+/), arg = rest.join(" ");
    const user = { id: String(msg.from.id), username: msg.from.username || "", first_name: msg.from.first_name || "Player" };
    try { await sendMessage(msg.chat.id, ...(await answer(user, command.split("@")[0], arg))); }
    catch (error) { console.error("Webhook error:", error); }
  }
  // Always 200 after authentication, so Telegram does not retry the same update forever.
  res.status(200).json({ ok: true });
}
