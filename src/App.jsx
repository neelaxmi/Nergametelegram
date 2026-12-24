import React, { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Swords, Trophy, Coins, Gift, UserRound, Crown } from "lucide-react";
import { createArena } from "./game/arena";
import LivePvp from "./LivePvp";
import Events from "./Events";
import { Me, Ranks } from "./Dashboard";
import Admin from "./Admin";

const Royale = lazy(() => import("./royale/Royale"));
const tg = window.Telegram?.WebApp;
const initData = tg?.initData || "";

async function api(action, data = {}) {
  const response = await fetch(`/api/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Telegram-Init-Data": initData },
    body: JSON.stringify({ action, data })
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "API request failed");
  return result;
}

export default function App() {
  const canvasRef = useRef(null);
  const arenaRef = useRef(null);
  const [tab, setTab] = useState(() => (new URLSearchParams(location.search).get("tab") === "me" ? "me" : "battle"));
  const [invite] = useState(() => new URLSearchParams(location.search).get("team") || "");
  const [royale, setRoyale] = useState(!!invite);
  const [account, setAccount] = useState(null);
  const [message, setMessage] = useState("Connecting to arena…");

  const refresh = () => api("bootstrap")
    .then((data) => { setAccount(data); setMessage(""); })
    .catch((err) => setMessage(initData ? err.message : "Preview mode · open through your Telegram bot for your account"));

  useEffect(() => {
    tg?.ready(); tg?.expand(); tg?.setHeaderColor?.("#090611");
    refresh();
  }, []);

  useEffect(() => {
    arenaRef.current = createArena(canvasRef.current);
    return () => { arenaRef.current?.dispose(); arenaRef.current = null; };
  }, []);

  // The 3D canvas has no size while hidden.
  useEffect(() => { if (tab === "battle") arenaRef.current?.engine.resize(); else refresh(); }, [tab]);

  const player = account?.player;
  const tabs = [["battle", "Battle", Swords], ["events", "Events", Gift], ["ranks", "Ranks", Trophy], ["me", "Me", UserRound], ...(account?.isAdmin ? [["admin", "Admin", Crown]] : [])];

  return <>
    {royale && <Suspense fallback={<p className="notice">Loading…</p>}><Royale name={player?.nickname} api={api} gems={player?.gems ?? 0} onSpent={refresh} botUsername={account?.botUsername} invite={invite} onExit={() => { setRoyale(false); refresh(); }} /></Suspense>}
    <main className="app-shell" hidden={royale}>
    <header className="topbar">
      <div className="brand"><div className="brand-mark">⚔</div><div><strong>CRYPTO <span>BATTLE</span></strong><small>ARENA</small></div></div>
      <div className="top-actions">{player && <span className={`tier tier-${player.tier}`}>{player.tier}</span>}<div className="coin-pill">💎 {player?.gems ?? 0}</div><div className="coin-pill"><Coins size={16} /> {player?.coins ?? 0}</div></div>
    </header>
    {message && <p className="notice">{message}</p>}

    {/* Stays mounted so that a running fight is not dropped when the tab changes. */}
    <div hidden={tab !== "battle"}>
      <button className="royale-card" onClick={() => setRoyale(true)}><b>🪂 ISLAND ROYALE</b><span>Squads · bots · open team challenges · guns · vehicles</span></button>
      <section className="battle-card">
        <div className="canvas-wrap"><canvas ref={canvasRef} /></div>
      </section>
      <LivePvp arenaRef={arenaRef} botUsername={account?.botUsername} onFinished={() => setTimeout(refresh, 2500)} />
    </div>
    {tab === "events" && <Events api={api} />}
    {tab === "ranks" && <Ranks api={api} />}
    {tab === "me" && <Me api={api} account={account} onBought={refresh} />}
    {tab === "admin" && <Admin api={api} />}

    <footer>Coins are free and cannot be bought · Gems are for boosts only · nothing can be cashed out
      <p className="credits">Developer: <b>Saksham</b> · Owner: <b>Neelaxmi Edtech</b><br />
        <a href="https://neelaxmi.vercel.app" target="_blank" rel="noreferrer" onClick={(e) => { if (tg?.initData && tg.openLink) { e.preventDefault(); tg.openLink("https://neelaxmi.vercel.app"); } }}>neelaxmi.vercel.app</a></p>
    </footer>
    <nav className="tabbar">
      {tabs.map(([id, label, Icon]) => <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}><Icon size={19} /><span>{label}</span></button>)}
    </nav>
  </main>
  </>;
}
