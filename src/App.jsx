import React, { useEffect, useRef, useState } from "react";
import { Swords, Shield, Zap, Trophy, Coins, UserRound, RefreshCw, Wifi, Menu } from "lucide-react";
import { createArena } from "./game/arena";
import LivePvp from "./LivePvp";
import Records from "./Records";

const tg = window.Telegram?.WebApp;
const initData = tg?.initData || "";
const demo = !initData;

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
  const [player, setPlayer] = useState({ nickname: tg?.initDataUnsafe?.user?.first_name || "Joker", coins: 250, xp: 0, wins: 0, losses: 0 });
  const [enemy, setEnemy] = useState({ nickname: "Empress", hp: 100, max: 100 });
  const [hp, setHp] = useState(100);
  const [round, setRound] = useState(1);
  const [status, setStatus] = useState("READY TO FIGHT");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(demo ? "Preview mode · open through Telegram for account sync" : "Connecting to arena...");
  const [history, setHistory] = useState([]);
  const [winner, setWinner] = useState("");

  useEffect(() => {
    tg?.ready();
    tg?.expand();
    if (tg) tg.setHeaderColor?.("#090611");
    api("bootstrap").then(data => {
      if (data.player) setPlayer(p => ({ ...p, ...data.player }));
      setMessage("Account connected");
    }).catch(err => setMessage(err.message));
    return () => arenaRef.current?.dispose();
  }, []);

  useEffect(() => {
    if (!canvasRef.current || arenaRef.current) return;
    arenaRef.current = createArena(canvasRef.current);
  }, []);

  const finish = async (won) => {
    const result = won ? "VICTORY" : "DEFEAT";
    setWinner(result);
    setStatus(result);
    setBusy(false);
    const record = { result, round, opponent: enemy.nickname, createdAt: new Date().toISOString() };
    setHistory(h => [record, ...h].slice(0, 5));
    const next = { ...player, wins: player.wins + (won ? 1 : 0), losses: player.losses + (won ? 0 : 1), xp: player.xp + (won ? 30 : 10), coins: player.coins + (won ? 20 : 5) };
    setPlayer(next);
    try { await api("saveMatch", { ...record, xp: won ? 30 : 10, coins: won ? 20 : 5 }); }
    catch (e) { setMessage("Match shown locally; sync failed: " + e.message); }
  };

  const attack = (kind) => {
    if (busy || winner) return;
    setBusy(true);
    setStatus(kind === "heavy" ? "HEAVY ATTACK!" : kind === "special" ? "SPECIAL ATTACK!" : kind === "block" ? "DEFENDING" : kind === "dodge" ? "DODGING" : "ATTACKING");
    if (kind === "block" || kind === "dodge") {
      setTimeout(() => { setStatus("FIGHT!"); setBusy(false); }, 450);
      return;
    }
    const damage = kind === "heavy" ? 24 : kind === "special" ? 34 : 14;
    arenaRef.current?.punch(arenaRef.current.p1, arenaRef.current.p2);
    const newHp = Math.max(0, enemy.hp - damage);
    setEnemy(e => ({ ...e, hp: newHp }));
    setTimeout(() => {
      if (newHp <= 0) finish(true);
      else {
        const retaliation = Math.random() < 0.28 ? 17 : 9;
        setHp(old => {
          const n = Math.max(0, old - retaliation);
          if (n <= 0) setTimeout(() => finish(false), 20);
          return n;
        });
        setBusy(false);
        setStatus("FIGHT!");
      }
    }, 550);
  };

  const reset = () => {
    setHp(100); setEnemy(e => ({ ...e, hp: 100 })); setRound(1); setWinner(""); setBusy(false); setStatus("FIGHT!");
  };

  return <main className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-mark">⚔</div><div><strong>CRYPTO <span>BATTLE</span></strong><small>ARENA / SEASON 01</small></div></div>
      <div className="top-actions"><div className="coin-pill"><Coins size={16}/> {player.coins}</div><div className="avatar">J</div></div>
    </header>

    <section className="hero">
      <div className="hero-copy"><div className="eyebrow"><span className="pulse"/> LIVE COMBAT PROTOTYPE</div><h1>ENTER THE<br/><em>BATTLE ARENA</em></h1><p>Prove your skill. Earn your rank. Claim your legacy.</p></div>
      <div className="hero-stats"><div><small>YOUR RANK</small><b>BRONZE III</b></div><div><small>PLAYER ID</small><b>#{String(player.nickname).slice(0,4).toUpperCase()}024</b></div><div><small>EXPERIENCE</small><b>{player.xp} XP</b></div></div>
    </section>

    <section className="battle-card">
      <div className="battle-head"><div><span className="live-dot"/> ARENA 01 <small>· NEON DISTRICT</small></div><div className="round-tag">ROUND {round} / 3</div></div>
      <div className="fighter-hud">
        <div className="fighter-info"><div className="fighter-avatar purple">J</div><div><b>{player.nickname}</b><small>JOKER · PLAYER 01</small></div></div>
        <div className="fighter-info right"><div><b>{enemy.nickname}</b><small>EMPRESS · CPU OPPONENT</small></div><div className="fighter-avatar cyan">E</div></div>
      </div>
      <div className="health-row"><div className="health-track"><div className="health-fill purple-fill" style={{width: hp+"%"}}/></div><b>{hp}</b><div className="health-track enemy-track"><div className="health-fill cyan-fill" style={{width: enemy.hp+"%"}}/></div><b>{enemy.hp}</b></div>
      <div className="canvas-wrap"><canvas ref={canvasRef}/><div className="arena-overlay"><span>NEON DISTRICT</span><b>{winner || status}</b><small>{demo ? "LOCAL DEMO MATCH" : "TELEGRAM PLAYER SESSION"}</small></div></div>
      <div className="controls">
        <div className="control-hint"><span>COMBAT CONTROLS</span><small>Choose your move</small></div>
        <button className="action-btn primary" disabled={busy || !!winner} onClick={() => attack("light")}><Swords/><b>ATTACK</b><small>14 DMG</small></button>
        <button className="action-btn" disabled={busy || !!winner} onClick={() => attack("heavy")}><Zap/><b>HEAVY</b><small>24 DMG</small></button>
        <button className="action-btn" disabled={busy || !!winner} onClick={() => attack("block")}><Shield/><b>BLOCK</b><small>DEFEND</small></button>
        <button className="action-btn" disabled={busy || !!winner} onClick={() => attack("dodge")}><RefreshCw/><b>DODGE</b><small>EVADE</small></button>
        <button className="action-btn special" disabled={busy || !!winner} onClick={() => attack("special")}><Zap/><b>SPECIAL</b><small>34 DMG</small></button>
      </div>
      {winner && <div className="result-strip"><div><Trophy/><b>{winner}</b><small>{winner === "VICTORY" ? "+30 XP · +20 COINS" : "+10 XP · +5 COINS"}</small></div><button onClick={reset}>FIGHT AGAIN</button></div>}
    </section>

    <LivePvp arenaRef={arenaRef} />

    <Records api={api} />

    <section className="bottom-grid">
      <div className="panel profile-panel"><div className="panel-title"><UserRound/> PLAYER PROFILE <span>YOUR STATS</span></div><div className="profile-main"><div className="profile-avatar">J</div><div><b>{player.nickname}</b><small>BRONZE III · ROOKIE</small></div></div><div className="stat-grid"><div><small>WINS</small><b>{player.wins}</b></div><div><small>LOSSES</small><b>{player.losses}</b></div><div><small>WIN RATE</small><b>{player.wins+player.losses ? Math.round(player.wins/(player.wins+player.losses)*100) : 0}%</b></div></div></div>
      <div className="panel history-panel"><div className="panel-title"><Trophy/> BATTLE HISTORY <span>RECENT</span></div>{history.length ? history.map((h,i)=><div className="history-item" key={i}><b className={h.result === "VICTORY" ? "win" : "loss"}>{h.result}</b><span>vs {h.opponent}</span><small>{new Date(h.createdAt).toLocaleTimeString()}</small></div>) : <div className="empty">Your completed matches will appear here.</div>}</div>
      <div className="panel wallet-panel"><div className="panel-title"><Coins/> VIRTUAL WALLET <span>DEMO</span></div><div className="wallet-balance">{player.coins} <small>COINS</small></div><p>Virtual rewards only. No deposits or withdrawals.</p><div className="sync"><Wifi size={13}/> {message}</div></div>
    </section>
    <footer>CRYPTO BATTLE ARENA <span>·</span> MVP PROTOTYPE <span>·</span> COMBAT RESULTS IN THIS BUILD ARE DEMO ONLY</footer>
  </main>;
}