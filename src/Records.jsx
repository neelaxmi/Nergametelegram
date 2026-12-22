import React, { useState } from "react";

const TABS = ["profile", "history", "wallet", "leaderboard"];

export default function Records({ api }) {
  const [tab, setTab] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function load(next, cursor) {
    setTab(next); setError(""); setLoading(true);
    if (!cursor) setData(null);
    try {
      const res = await api(next, { cursor });
      setData((old) => (cursor ? { ...res, items: [...old.items, ...res.items] } : res));
    } catch (e) { setError(e.message); }
    setLoading(false);
  }

  const line = (i) => tab === "history" ? `${i.result} · +${i.coins} coins · +${i.xp} XP`
    : tab === "wallet" ? `${i.amount > 0 ? "+" : ""}${i.amount} coins · balance ${i.balanceAfter}`
    : `${i.displayName} · rating ${i.rating} · ${i.wins}W ${i.losses}L`;
  const p = data?.profile;

  return <div className="panel">
    <div className="panel-title">RECORDS</div>
    {TABS.map((t) => <button key={t} disabled={loading} onClick={() => load(t)}>{t}</button>)}
    {loading && <p>Loading…</p>}
    {error && <p>{error}</p>}
    {p && <p>{p.name}: rating {p.rating} · {p.coins} coins · {p.xp} XP · {p.wins}W {p.losses}L ({p.winRate}%)</p>}
    {data?.items && (data.items.length ? data.items.map((i) => <p key={i.id}>{line(i)}</p>) : <p>Nothing here yet.</p>)}
    {data?.nextCursor && <button disabled={loading} onClick={() => load(tab, data.nextCursor)}>More</button>}
  </div>;
}
