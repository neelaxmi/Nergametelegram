/**
 * Gems are bought with Telegram Stars and spent on match boosts. They are used up when spent:
 * they can never be staked, won, turned into coins, sent to another player or withdrawn.
 */
import { BOOSTS } from "../server/src/royale/sim.js";
import { UserError } from "./platform.js";

export const GEMS_PER_STAR = 3, MIN_STARS = 10, MAX_STARS = 2500;
const validStars = (n) => Number.isInteger(n) && n >= MIN_STARS && n <= MAX_STARS;

async function telegram(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${(process.env.TELEGRAM_BOT_TOKEN || "").trim()}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!data.ok) throw new Error(`${method} failed: ${data.description || r.status}`);
  return data.result;
}

export async function createGemInvoice(userId, stars, call = telegram) {
  if (!validStars(stars)) throw new UserError(`Choose ${MIN_STARS} to ${MAX_STARS} Stars`);
  const gems = stars * GEMS_PER_STAR;
  return { link: await call("createInvoiceLink", {
    title: `${gems} Gems`, description: `${gems} Gems for match boosts. Gems cannot be withdrawn or transferred.`,
    payload: `gems:${userId}:${stars}`, provider_token: "", currency: "XTR", prices: [{ label: `${gems} Gems`, amount: stars }],
  }) };
}

/** Telegram asks this just before taking the Stars. */
export async function answerCheckout(q, call = telegram) {
  const [kind, userId, stars] = String(q.invoice_payload || "").split(":");
  const ok = q.currency === "XTR" && kind === "gems" && userId === String(q.from?.id) && validStars(q.total_amount) && Number(stars) === q.total_amount;
  await call("answerPreCheckoutQuery", { pre_checkout_query_id: q.id, ok, ...(ok ? {} : { error_message: "This order is not valid. Please start again from the game." }) });
  return ok;
}

const chargeKey = (id) => String(id).replace(/[^\w-]/g, "_").slice(0, 200);

/** Adds the Gems for a payment once, however many times Telegram reports it. */
export async function creditPurchase(db, userId, payment) {
  if (payment.currency !== "XTR" || !Number.isInteger(payment.total_amount) || !String(payment.invoice_payload).startsWith("gems:")) return 0;
  const gems = payment.total_amount * GEMS_PER_STAR;
  const purchase = db.collection("gemPurchases").doc(chargeKey(payment.telegram_payment_charge_id));
  const player = db.collection("players").doc(userId);
  return db.runTransaction(async (tx) => {
    if ((await tx.get(purchase)).exists) return 0;
    const balance = Number((await tx.get(player)).data()?.gems || 0) + gems;
    tx.set(player, { gems: balance }, { merge: true });
    tx.create(purchase, { userId, stars: payment.total_amount, gems, chargeId: payment.telegram_payment_charge_id, refunded: false, createdAt: new Date() });
    return gems;
  });
}

/** Admin refund: returns the Stars through Telegram and takes the Gems back. */
export async function refundPurchase(db, userId, chargeId, call = telegram) {
  const purchase = db.collection("gemPurchases").doc(chargeKey(chargeId)), player = db.collection("players").doc(userId);
  const found = (await purchase.get()).data();
  if (!found || found.userId !== userId || found.refunded) throw new UserError("No refundable payment with that ID for that player");
  await call("refundStarPayment", { user_id: Number(userId), telegram_payment_charge_id: chargeId });
  await db.runTransaction(async (tx) => {
    if ((await tx.get(purchase)).data().refunded) return;
    const balance = Number((await tx.get(player)).data()?.gems || 0) - found.gems; // may go below zero if already spent
    tx.set(player, { gems: balance }, { merge: true });
    tx.set(purchase, { refunded: true }, { merge: true });
  });
}

/** `requestId` comes from the client, so a retried request cannot charge twice. */
export async function buyBoost(db, userId, boost, requestId) {
  if (!Object.hasOwn(BOOSTS, boost)) throw new UserError("Unknown boost");
  if (typeof requestId !== "string" || !/^[\w-]{8,40}$/.test(requestId)) throw new UserError("Bad request");
  const player = db.collection("players").doc(userId), used = db.collection("gemSpends").doc(`${userId}_${requestId}`);
  return db.runTransaction(async (tx) => {
    const done = await tx.get(used), gems = Number((await tx.get(player)).data()?.gems || 0);
    if (done.exists) return { gems };
    const price = BOOSTS[boost].gems;
    if (gems < price) throw new UserError("Not enough Gems");
    tx.set(player, { gems: gems - price }, { merge: true });
    tx.create(used, { userId, boost, gems: price, createdAt: new Date() });
    return { gems: gems - price };
  });
}
