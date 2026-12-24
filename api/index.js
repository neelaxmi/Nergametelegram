import crypto from "node:crypto";
import { getFirestore } from "./firebase.js";
import { ACTIONS, runQuery } from "../lib/queries.js";
import { PLATFORM_ACTIONS, UserError, ensurePlayer, getSettings, runPlatform } from "../lib/platform.js";
import { tierOf, nextTier } from "../lib/ranks.js";
import { sendMessage } from "../lib/telegram.js";
import { buyBoost, createGemInvoice } from "../lib/gems.js";

const hits = new Map();
// Best effort only: each serverless instance keeps its own count.
function limited(id) {
  const now = Date.now(), recent = (hits.get(id) || []).filter((t) => now - t < 60000);
  recent.push(now); hits.set(id, recent);
  return recent.length > 60;
}

function verifyTelegramInitData(initData, botToken) {
  if (!initData || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const authDate = Number(params.get("auth_date") || 0);
  if (!authDate || Math.abs(Date.now() / 1000 - authDate) > 86400) return null;
  const dataCheckString = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join("\n");
  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const calculated = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  const a = Buffer.from(calculated, "hex"), b = Buffer.from(hash, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const user = JSON.parse(params.get("user") || "{}");
    if (!user.id) return null;
    return { id: String(user.id), username: user.username || "", first_name: user.first_name || "Player", last_name: user.last_name || "" };
  } catch { return null; }
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST required" });
  const action = String(req.query.action || req.body?.action || "bootstrap");
  if (!["bootstrap", "saveMatch", "gemInvoice", "gemBoost", ...ACTIONS, ...PLATFORM_ACTIONS].includes(action)) return res.status(400).json({ error: "Unknown action" });

  const user = verifyTelegramInitData(req.headers["x-telegram-init-data"] || "", process.env.TELEGRAM_BOT_TOKEN);
  const demoAllowed = process.env.ALLOW_DEMO_MODE === "true";
  const identity = user || (demoAllowed ? { id: "demo-player", username: "demo", first_name: "Demo Player", last_name: "" } : null);
  if (!identity) return res.status(401).json({ error: "Open this app through the Telegram bot. Telegram authentication could not be verified." });

  if (limited(identity.id)) return res.status(429).json({ error: "Too many requests. Try again in a minute." });

  // Client-submitted results are never trusted. The authoritative game server will write these.
  if (action === "saveMatch") return res.status(409).json({ error: "Client-submitted match rewards are disabled. Match results must come from the authoritative Colyseus server." });

  try {
    const db = getFirestore();
    // Admin rights need a real Telegram login; the demo user never gets them.
    const isAdmin = !!user && (process.env.ADMIN_USER_IDS || "").split(",").map((x) => x.trim()).includes(user.id);
    const existing = (await db.collection("players").doc(identity.id).get()).data();
    if (existing?.banned) return res.status(403).json({ error: "Your account is banned." });
    if (!isAdmin && (await getSettings(db)).maintenance) return res.status(503).json({ error: "The arena is under maintenance. Try again later." });
    if (action === "bootstrap") {
      const data = await ensurePlayer(db, identity);
      const rating = Number(data.rating ?? 1000);
      return res.status(200).json({ ok: true, isAdmin, botUsername: process.env.BOT_USERNAME || "", player: { id: identity.id, nickname: data.displayName, coins: Number(data.coins || 0), gems: Number(data.gems || 0), xp: Number(data.xp || 0), wins: Number(data.wins || 0), losses: Number(data.losses || 0), rating, tier: tierOf(rating), next: nextTier(rating) } });
    }
    const body = req.body?.data || {};
    // Buying and spending Gems needs a real Telegram account.
    if ((action === "gemInvoice" || action === "gemBoost") && !user) return res.status(401).json({ error: "Open through Telegram to use Gems" });
    const result = action === "gemInvoice" ? await createGemInvoice(identity.id, body.stars)
      : action === "gemBoost" ? await buyBoost(db, identity.id, body.boost, body.requestId)
      : ACTIONS.includes(action)
      ? await runQuery(db, identity.id, action, body)
      : await runPlatform(db, identity.id, action, body, { isAdmin, send: sendMessage });
    return res.status(200).json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof UserError) return res.status(400).json({ error: error.message });
    console.error("API error:", error);
    return res.status(503).json({ error: "Firebase backend unavailable or not configured." });
  }
}
