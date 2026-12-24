import React, { useEffect, useRef, useState } from "react";
import { Client } from "colyseus.js";
import { BOOSTS } from "../../server/src/royale/sim.js";

export const url = import.meta.env.VITE_COLYSEUS_SERVER_URL || "ws://localhost:2567";
const demoId = Math.random().toString(36).slice(2, 10);
const login = () => ({ initData: window.Telegram?.WebApp?.initData || "", demoId });
export const TEAM_SIZES = [[1, "Solo"], [2, "Duo"], [4, "Squad"], [5, "5 players"], [10, "10 players"]];
const TEAM_COLORS = ["#4ade80", "#38bdf8", "#f472b6", "#fb923c", "#a78bfa"];

/** Create or join a team room. Calls `onStart(room, init)` when the server starts the match. */
export default function Lobby({ gems = 0, onSpent, botUsername, invite, onStart, onBack }) {
  const room = useRef(null), list = useRef(null), started = useRef(false), alive = useRef(true);
  const [size, setSize] = useState(4);
  const [versus, setVersus] = useState(false);
  const [fee, setFee] = useState(0);
  const [open, setOpen] = useState(true);
  const [code, setCode] = useState(invite || "");
  const [challenges, setChallenges] = useState([]);
  const [view, setView] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function join(how, id) {
    if (busy) return;
    setBusy(true); setNote("Connecting… (the server can take up to a minute to wake up)");
    try {
      const client = new Client(url);
      const r = how === "create"
        ? await client.create("royale", { ...login(), teamSize: size, versus: versus || Number(fee) > 0, fee: Number(fee), open })
        : await client.joinById(id.trim(), login());
      if (!alive.current) return r.leave();
      room.current = r; setNote("");
      const update = (s) => {
        if (!s?.players || started.current) return;
        setView({ code: r.roomId, me: r.sessionId, host: s.host === r.sessionId, phase: s.phase, size: s.teamSize, teams: s.teamCount, fee: s.fee, open: s.open,
          players: [...s.players.entries()].map(([pid, p]) => ({ id: pid, name: p.nickname, team: p.team, ready: p.ready, boost: p.boost })) });
      };
      r.onStateChange(update);
      r.onMessage("note", setNote);
      r.onMessage("init", (init) => { if (!started.current) { started.current = true; onStart(r, init); setTimeout(() => onSpent?.(), 1500); } });
      r.onLeave(() => { if (!started.current && room.current === r) { room.current = null; setView(null); setNote("Left the room"); } });
    } catch (e) { setNote(e.message || "Could not connect to the game server"); }
    setBusy(false);
  }

  useEffect(() => {
    alive.current = true;
    let timer;
    new Client(url).joinOrCreate("royale_list", {}).then((r) => {
      if (!alive.current) return r.leave();
      list.current = r; r.onMessage("list", setChallenges); r.send("list");
      timer = setInterval(() => r.send("list"), 4000);
    }).catch(() => setNote("The game server is not reachable yet. Try again in a minute."));
    if (invite) join("code", invite);
    return () => { alive.current = false; clearInterval(timer); list.current?.leave(); if (!started.current) room.current?.leave(); };
  }, []);

  const send = (type, value) => { setNote(""); room.current?.send(type, value); };
  const leave = () => { const r = room.current; room.current = null; r?.leave(); setView(null); setNote(""); };
  const me = view?.players.find((p) => p.id === view.me);
  const teams = view ? Array.from({ length: view.teams }, (_, t) => t) : [];
  const share = () => {
    const link = `https://t.me/${botUsername}?start=team_${view.code}`;
    const target = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent("Join my team in Island Royale!")}`;
    const tg = window.Telegram?.WebApp;
    if (tg?.openTelegramLink) tg.openTelegramLink(target); else window.open(target, "_blank");
  };

  return <div className="royale menu lobby">
    <h1>TEAM <em>BATTLE</em></h1>
    {!view && <>
      <div className="choice">{TEAM_SIZES.map(([n, label]) => <button key={n} className={size === n ? "on" : ""} onClick={() => setSize(n)}>{label}</button>)}</div>
      <div className="choice">
        <button className={!versus && size !== 10 && !(fee > 0) ? "on" : ""} onClick={() => { setVersus(false); setFee(0); }}>Battle royale</button>
        <button className={versus || size === 10 || fee > 0 ? "on" : ""} onClick={() => setVersus(true)}>Team vs team</button>
      </div>
      <label>Entry coins each (0 = free with bots)<input type="number" min="0" max="500" value={fee} onChange={(e) => setFee(e.target.value)} /></label>
      <label className="check"><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /> Open challenge: anyone can see and join</label>
      <button className="go" disabled={busy} onClick={() => join("create")}>Create room</button>
      <div className="joinrow"><input placeholder="Room code" value={code} onChange={(e) => setCode(e.target.value)} /><button disabled={busy || !code.trim()} onClick={() => join("code", code)}>Join</button></div>
      <h3>Open challenges</h3>
      {challenges.length === 0 && <p className="small">None right now. Create one.</p>}
      {challenges.map((c) => <button key={c.id} className="challenge" disabled={busy} onClick={() => join("code", c.id)}>
        <b>{c.host}</b> · {c.teamCount === 2 ? `${c.teamSize} vs ${c.teamSize}` : `teams of ${c.teamSize}`} · {c.fee ? `${c.fee} coins` : "free"} · {c.joined}/{c.capacity}
      </button>)}
      <p className="small">Coins are free game points with no money value.</p>
    </>}
    {view && <>
      <p>{view.teams === 2 ? `${view.size} vs ${view.size}` : `${view.teams} teams of ${view.size}`} · {view.fee ? `Entry ${view.fee} · winners get ${view.fee * 2} each` : "Free · empty places become bots"}</p>
      <p>Room code <b>{view.code}</b> {botUsername && <button onClick={share}>Invite friends</button>}</p>
      <div className="teams">
        {teams.map((t) => <div key={t} style={{ borderColor: TEAM_COLORS[t % 5] }}>
          <b>Team {t + 1} · {view.players.filter((p) => p.team === t).length}/{view.size}</b>
          {view.players.filter((p) => p.team === t).map((p) => <p key={p.id}>{view.fee ? (p.ready ? "✅ " : "⏳ ") : ""}{p.name}{p.id === view.me ? " (you)" : ""}</p>)}
          {me && me.team !== t && <button onClick={() => send("team", t)}>Move here</button>}
        </div>)}
      </div>
      {view.fee === 0 && <><p className="small">Boost for this match · you have 💎 {gems}</p>
        <div className="choice">{Object.entries(BOOSTS).map(([id, b]) => <button key={id} className={me?.boost === id ? "on" : ""} disabled={gems < b.gems} onClick={() => send("boost", me?.boost === id ? "" : id)}>{b.name} · 💎{b.gems}</button>)}</div></>}
      {view.fee > 0
        ? <><button className="go" disabled={view.phase !== "lobby"} onClick={() => send("ready", !me?.ready)}>{me?.ready ? "Not ready" : `Ready · pay ${view.fee} at start`}</button>
          <p className="small">Starts when both teams are full and everyone is ready. No bots in coin matches.</p></>
        : view.host ? <button className="go" disabled={view.phase !== "lobby"} onClick={() => send("start")}>Start match</button>
          : <p>Waiting for the host to start…</p>}
      <button onClick={leave}>Leave room</button>
    </>}
    {note && <p className="note">{note}</p>}
    <button onClick={onBack}>Back</button>
  </div>;
}
