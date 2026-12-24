import React, { useState } from "react";

const PACKS = [10, 50, 100, 500];

/** Buys Gems with Telegram Stars. The Gems are added by the bot once Telegram confirms payment. */
export default function GemShop({ api, account, onBought }) {
  const [stars, setStars] = useState(10);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function buy() {
    const tg = window.Telegram?.WebApp;
    if (!tg?.initData || !tg.openInvoice) return setNote("Open the game inside Telegram to buy with Stars.");
    setBusy(true); setNote("");
    try {
      const { link } = await api("gemInvoice", { stars: Number(stars) });
      tg.openInvoice(link, (status) => {
        setBusy(false);
        if (status === "paid") { setNote("Payment received. Your Gems arrive in a few seconds."); setTimeout(onBought, 3000); }
        else if (status === "failed") setNote("Payment failed.");
      });
    } catch (e) { setNote(e.message); setBusy(false); }
  }

  return <div className="panel">
    <div className="panel-title">GEM SHOP <span>💎 {account.player.gems}</span></div>
    <div className="chips">{PACKS.map((n) => <button key={n} className={Number(stars) === n ? "on" : ""} onClick={() => setStars(n)}>⭐ {n} = 💎 {n * 3}</button>)}</div>
    <input type="number" min="10" max="2500" value={stars} onChange={(e) => setStars(e.target.value)} aria-label="Stars" />{" "}
    <button className="primary" disabled={busy || stars < 10} onClick={buy}>Buy 💎 {Math.max(0, Math.floor(stars) * 3)} for ⭐ {stars}</button>
    <p><small>1 Star = 3 Gems, minimum 10 Stars. Gems are for Island Royale match boosts. They cannot be withdrawn or transferred.</small></p>
    {note && <p>{note}</p>}
  </div>;
}
