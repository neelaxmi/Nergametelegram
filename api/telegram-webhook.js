import crypto from "node:crypto";
import { getFirestore } from "./firebase.js";
import { ensurePlayer, runPlatform } from "../lib/platform.js";
import { runQuery } from "../lib/queries.js";
import { tierOf } from "../lib/ranks.js";
import { sendMessage } from "../lib/telegram.js";

const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const HELP = "Commands:\n/start - open the game\n/profile - your stats and Gaming ID\n/leaderboard - top players\n/referral - your invite link";

async function answer(user, command, arg) {
  const appUrl = process.env.APP_URL || "";
  const play = (label, query = "") => (appUrl ? { reply_markup: { inline_keyboard: [[{ text: label, web_app: { url: appUrl + query } }]] } } : {});
  let db = null, player = null;
  try { db = getFirestore(); player = await ensurePlayer(db, user, arg.startsWith("ref_") ? arg.slice(4) : ""); }
  catch (error) { console.error("Webhook database error:", error.message); }
  if (player?.banned) return ["Your account is banned."];
  if (command === "/start") {
    const room = /^room_([\w-]{4,32})$/.exec(arg)?.[1];
    const team = /^team_([\w-]{4,32})$/.exec(arg)?.[1];
    if (team) return ["🛡 Your team is waiting! Tap to join the team battle.", play("Join team battle", `?team=${team}`)];
    return room ? ["⚔️ You have been challenged! Tap to enter the battle.", play("Accept battle", `?room=${room}`)]
      : [`⚔️ Welcome to Crypto Battle Arena, ${user.first_name}!\nFight, climb the ranks and win virtual coins.\n\n${HELP}`, play("▶️ Play")];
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
  return [HELP, play("▶️ Play")];
}

export default async function handler(req, res) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET || "";
  if (!secret || !same(String(req.headers["x-telegram-bot-api-secret-token"] || ""), secret)) return res.status(401).end();
  const msg = req.body?.message;
  if (msg?.text?.startsWith("/") && msg.chat?.type === "private" && msg.from) {
    const [command, arg = ""] = msg.text.split(/\s+/);
    const user = { id: String(msg.from.id), username: msg.from.username || "", first_name: msg.from.first_name || "Player" };
    try { await sendMessage(msg.chat.id, ...(await answer(user, command.split("@")[0], arg))); }
    catch (error) { console.error("Webhook error:", error); }
  }
  // Always 200 after authentication, so Telegram does not retry the same update forever.
  res.status(200).json({ ok: true });
}
