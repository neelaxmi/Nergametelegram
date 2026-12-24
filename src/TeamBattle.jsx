import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Client } from "colyseus.js";
import { share } from "./Dashboard";
import { createField } from "./game/field";
import "./team.css";

const demoId = Math.random().toString(36).slice(2, 10);
const invited = new URLSearchParams(location.search).get("team") || "";
const WEAPON_LABELS = [["sword", "🗡 Sword"], ["axe", "🪓 Axe"], ["spear", "🔱 Spear"]];
const TEAM_NAMES = ["Purple team", "Blue team"];

const snapshot = (s, sessionId) => ({
  phase: s.phase, size: s.size, fee: s.fee, time: Math.ceil(s.timeLeft), winner: s.winner, reason: s.reason, host: s.host === sessionId,
  players: [...s.players.entries()].map(([id, p]) => ({ id, name: p.nickname, team: p.team, ready: p.ready, hp: p.hp, energy: Math.floor(p.energy), kills: p.kills, weapon: p.weapon, bot: p.bot })),
});

export default function TeamBattle({ url, botUsername, onFinished }) {
  const room = useRef(null);
  const [view, setView] = useState(null);
  const [size, setSize] = useState(5);
  const [fee, setFee] = useState(20);
  const [code, setCode] = useState(invited);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const connection = useRef(0); // a reconnect needs fresh listeners on the fight screen

  function attach(r) {
    room.current = r;
    const link = ++connection.current;
    let reported = false;
    const update = (s) => {
      if (!s?.players) return;
      setView({ ...snapshot(s, r.sessionId), code: r.roomId, me: r.sessionId, link });
      if (s.phase === "finished" && !reported) { reported = true; onFinished?.(); }
    };
    r.onStateChange(update);
    r.onMessage("note", setNote);
    r.onMessage("paid", () => onFinished?.());
    r.onMessage("fx", () => {});
    r.onMessage("hit", () => {});
    r.onLeave(async (c) => {
      if (c === 1000 || room.current !== r) return;
      setNote("Reconnecting…");
      try { await new Promise((ok) => setTimeout(ok, 1500)); attach(await new Client(url).reconnect(r.reconnectionToken)); setNote(""); }
      catch { room.current = null; setView(null); setNote("Connection lost"); }
    });
  }

  async function join(create) {
    if (busy) return;
    setBusy(true); setNote("Connecting…");
    const options = { initData: window.Telegram?.WebApp?.initData || "", demoId };
    try {
      const c = new Client(url);
      attach(create ? await c.create("team_battle", { ...options, size: Number(size), fee: Number(fee) }) : await c.joinById(code.trim(), options));
      setNote("");
    } catch (e) { setNote(e.message || "Could not connect"); }
    setBusy(false);
  }

  function leave() { const r = room.current; room.current = null; r?.leave(); setView(null); setNote(""); }
  useEffect(() => () => { const r = room.current; room.current = null; r?.leave(); }, []);
  useEffect(() => { if (invited) join(false); }, []);

  const send = (type, value) => { setNote(""); room.current?.send(type, value); };
  const me = view?.players.find((p) => p.id === view.me);
  const arena = view && (view.phase === "fighting" || view.phase === "finished");

  return <div>
    <div className="panel-title">TEAM BATTLE <span>UP TO 10 VS 10</span></div>
    {!view && <>
      <div className="team-form">
        <label>Players per team<select value={size} onChange={(e) => setSize(e.target.value)}>{[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n} vs {n}</option>)}</select></label>
        <label>Entry coins each<input type="number" min="0" max="500" value={fee} onChange={(e) => setFee(e.target.value)} /></label>
      </div>
      <button className="primary" disabled={busy} onClick={() => join(true)}>🛡 Create team room</button>
      <div className="join"><input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Team room code" /> <button disabled={busy} onClick={() => join(false)}>Join</button></div>
      <p><small>Everyone pays the same entry. The winning team shares the whole pot equally. Entry 0 is free practice (bots allowed). Coins are free game points with no money value.</small></p>
    </>}
    {view && (view.phase === "lobby" || view.phase === "starting") && <>
      <p className="phase">{view.size} vs {view.size} · Entry {view.fee} · Winners get {view.fee * 2} each</p>
      <p>Room code: <b>{view.code}</b> {botUsername && <button onClick={() => share(`https://t.me/${botUsername}?start=team_${view.code}`, `Join my ${view.size} vs ${view.size} team battle! Entry ${view.fee} coins.`)}>Invite friends</button>}</p>
      <div className="team-columns">
        {[0, 1].map((t) => <div key={t} className={`team-column team-${t}`}>
          <b>{TEAM_NAMES[t]} {view.players.filter((p) => p.team === t).length}/{view.size}</b>
          {view.players.filter((p) => p.team === t).map((p) => <p key={p.id}>{p.ready ? "✅" : "⏳"} {p.name}{p.id === view.me ? " (you)" : ""}</p>)}
          {me && me.team !== t && <button onClick={() => send("team", t)}>Move here</button>}
        </div>)}
      </div>
      <div className="modes">{WEAPON_LABELS.map(([id, label]) => <button key={id} className={me?.weapon === id ? "primary" : ""} onClick={() => send("weapon", id)}>{label}</button>)}</div>
      {view.host && view.fee === 0 && <button onClick={() => send("bots")}>🤖 Fill empty places with bots</button>}
      <button className="primary" disabled={view.phase === "starting"} onClick={() => send("ready", !me?.ready)}>{me?.ready ? "Not ready" : view.fee ? `Ready · pay ${view.fee} when the match starts` : "Ready"}</button>
      <p><small>Starts when both teams are full and everyone is ready.</small></p>
      <button onClick={leave}>Leave</button>
    </>}
    {note && !arena && <p>{note}</p>}
    {arena && createPortal(<Fight key={view.link} room={room} view={view} note={note} onLeave={leave} />, document.body)}
  </div>;
}

function Fight({ room, view, note, onLeave }) {
  const canvas = useRef(null);
  const stick = useRef(null);
  const [knob, setKnob] = useState([0, 0]);
  const me = view.players.find((p) => p.id === view.me);
  const send = (type, value) => room.current?.send(type, value);

  useEffect(() => {
    const r = room.current;
    const field = createField(canvas.current, () => room.current?.state, view.me);
    const offFx = r.onMessage("fx", ({ by, kind }) => { if (kind !== "dodge") field.swing(by); });
    const offHit = r.onMessage("hit", ({ to, damage }) => { field.hit(to, damage); if (to === view.me) window.Telegram?.WebApp?.HapticFeedback?.impactOccurred("medium"); });
    const keys = new Set();
    const sync = () => send("move", { x: (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0), y: (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) - (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) });
    const down = (e) => {
      const action = { KeyJ: "light", KeyK: "heavy", KeyL: "special", Space: "dodge" }[e.code];
      if (action) { e.preventDefault(); if (!e.repeat) send("action", action); }
      else if (/^(Key[WASD]|Arrow)/.test(e.code)) { e.preventDefault(); keys.add(e.code); sync(); }
    };
    const up = (e) => { if (keys.delete(e.code)) sync(); };
    const blur = () => { keys.clear(); send("move", { x: 0, y: 0 }); send("block", false); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", blur);
    return () => { offFx(); offHit(); field.dispose(); window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, []);

  const drag = (e) => {
    if (stick.current !== e.pointerId) return;
    const box = e.currentTarget.getBoundingClientRect(), half = box.width / 2;
    let x = (e.clientX - box.left - half) / half, y = (e.clientY - box.top - half) / half;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    setKnob([x, y]); send("move", len < 0.15 ? { x: 0, y: 0 } : { x, y });
  };
  const release = (e) => { if (stick.current !== e.pointerId) return; stick.current = null; setKnob([0, 0]); send("move", { x: 0, y: 0 }); };
  const tap = (kind) => ({ onPointerDown: (e) => { e.preventDefault(); send("action", kind); } });
  const guard = { onPointerDown: (e) => { e.currentTarget.setPointerCapture(e.pointerId); send("block", true); }, onPointerUp: () => send("block", false), onPointerCancel: () => send("block", false), onLostPointerCapture: () => send("block", false) };

  const alive = (t) => view.players.filter((p) => p.team === t && p.hp > 0).length;
  const won = me && view.winner === me.team;

  return <div className="team-fight" onContextMenu={(e) => e.preventDefault()}>
    <canvas ref={canvas} />
    <div className="team-hud">
      <span className="team-0">● {alive(0)}</span><b>{view.time}s</b><span className="team-1">{alive(1)} ●</span>
      <button onClick={onLeave} aria-label="Leave">×</button>
    </div>
    <div className="team-info">
    {me && <div className="team-status">You: {TEAM_NAMES[me.team]} · HP {me.hp} · Energy {me.energy} · Kills {me.kills}{me.hp <= 0 ? " · watching your team" : ""}</div>}
    {note && <div className="team-status">{note}</div>}
    </div>
    {view.phase === "fighting" && me?.hp > 0 && <>
      <div className="team-stick" onPointerDown={(e) => { stick.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); drag(e); }} onPointerMove={drag} onPointerUp={release} onPointerCancel={release}>
        <i style={{ transform: `translate(${knob[0] * 38}px, ${knob[1] * 38}px)` }} />
      </div>
      <div className="team-buttons">
        <button {...tap("special")}>⚡</button><button {...tap("heavy")}>💥</button>
        <button {...guard}>🛡</button><button className="big" {...tap("light")}>⚔️</button><button {...tap("dodge")}>💨</button>
      </div>
    </>}
    {view.phase === "finished" && <div className="team-result">
      <h2>{view.winner < 0 ? "DRAW" : won ? "VICTORY" : "DEFEAT"}</h2>
      <p>{TEAM_NAMES[view.winner] ? `${TEAM_NAMES[view.winner]} wins` : "No winner"} ({view.reason})</p>
      {view.fee > 0 && <p>{view.winner < 0 ? `Your ${view.fee} coins are returned` : won ? `You get ${view.fee * 2} coins` : `You lost ${view.fee} coins`}</p>}
      <button className="primary" onClick={onLeave}>Back</button>
    </div>}
  </div>;
}
