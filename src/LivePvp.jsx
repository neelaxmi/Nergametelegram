import React, { useEffect, useRef, useState } from "react";
import { Client } from "colyseus.js";
import Challenges from "./Challenges";
import TeamBattle from "./TeamBattle";
import { share } from "./Dashboard";
import { bindControls } from "./game/controls";

const url = import.meta.env.VITE_COLYSEUS_SERVER_URL || "ws://localhost:2567";
const demoId = Math.random().toString(36).slice(2, 10);

const invited = new URLSearchParams(location.search).get("room") || "";

export default function LivePvp({ arenaRef, botUsername, onFinished }) {
  const room = useRef(null);
  const [view, setView] = useState(null);
  const [code, setCode] = useState(invited);
  const [note, setNote] = useState("");
  const [weapon, setWeapon] = useState("sword");
  const [flash, setFlash] = useState("");
  const fighting = view?.phase === "fighting";
  useEffect(() => {
    const canvas = document.querySelector(".canvas-wrap canvas");
    if (fighting && canvas) return bindControls(canvas, (t, v) => room.current?.send(t, v));
  }, [fighting]);

  function attach(r) {
    let reported = false, ended = false;
    arenaRef.current?.demo(false);
    room.current = r;
    r.onStateChange((s) => {
      const players = [...s.players.entries()].map(([id, f]) => ({ id, slot: f.slot, x: f.x, blocking: f.blocking, weapon: f.weapon, name: f.nickname, userId: f.userId, hp: f.hp, energy: Math.floor(f.energy) }));
      players.forEach((p) => arenaRef.current?.set(p.slot, p));
      if (s.phase === "finished" && !ended && s.reason !== "unavailable") { ended = true; arenaRef.current?.end(players.find((p) => p.userId === s.winner)?.slot ?? -1); }
      if (s.phase === "finished" && !reported) { reported = true; onFinished?.(); }
      setView({ phase: s.phase, time: Math.ceil(s.timeLeft), winner: s.winner, reason: s.reason, players });
    });
    r.onMessage("fx", ({ by, kind }) => {
      const slot = r.state.players.get(by)?.slot;
      if (slot !== undefined) arenaRef.current?.act(slot, kind);
    });
    r.onMessage("hit", ({ to, result, damage }) => {
      const slot = r.state.players.get(to)?.slot;
      if (slot === undefined) return;
      arenaRef.current?.impact(slot, result);
      setFlash(result === "parry" ? "PARRY!" : result === "combo" ? `COMBO −${damage}` : `−${damage}`);
      if (to === r.sessionId) window.Telegram?.WebApp?.HapticFeedback?.impactOccurred(result === "hit" ? "medium" : "heavy");
    });
    r.onLeave(async (c) => {
      if (c === 1000 || room.current !== r) return;
      setNote("Reconnecting…");
      try { await new Promise((ok) => setTimeout(ok, 1500)); attach(await new Client(url).reconnect(r.reconnectionToken)); setNote(""); }
      catch { setNote("Connection lost"); setView(null); arenaRef.current?.demo(true); }
    });
  }

  async function join(mode, challengeId) {
    leave(); setNote("Connecting…");
    const c = new Client(url);
    const o = { initData: window.Telegram?.WebApp?.initData || "", demoId, weapon };
    try {
      if (mode === "ranked") {
        const q = await c.joinOrCreate("ranked_queue", o);
        room.current = q;
        q.onMessage("seat", async (seat) => {
          const r = await c.consumeSeatReservation(seat);
          if (room.current !== q) return r.leave();
          q.leave(); attach(r); setNote("");
        });
        setNote("Searching for a ranked opponent…");
        return;
      }
      const r = mode === "challenge" ? await c.joinOrCreate("challenge_duel", { ...o, challengeId })
        : mode === "create" ? await c.create("private_duel", { ...o, private: true })
        : mode === "code" ? await c.joinById(code.trim(), o)
        : await c.joinOrCreate("casual_duel", o);
      attach(r);
      setNote(mode === "create" ? `Room code: ${r.roomId}` : "");
    } catch (e) { setNote(e.message || "Could not connect"); }
  }

  function leave() { const r = room.current; room.current = null; r?.leave(); arenaRef.current?.demo(true); setView(null); setNote(""); }
  useEffect(() => () => { room.current?.leave(); }, []);
  // Opened from a friend's invite.
  useEffect(() => { if (invited) join("code"); }, []);
  const roomCode = note.startsWith("Room code: ") ? note.slice(11) : "";

  const send = (t, v) => room.current?.send(t, v);
  const hold = (t, on, off) => ({ onPointerDown: () => send(t, on), onPointerUp: () => send(t, off), onPointerLeave: () => send(t, off), onPointerCancel: () => send(t, off) });

  const mine = (p) => p.id === room.current?.sessionId;
  return <>
    <div className="panel">
      <div className="panel-title">ONLINE 1V1 <span>FREE BATTLE</span></div>
      {!view && <>
        <div className="modes">
          {[[ "sword", "🗡 Sword · balanced" ], [ "axe", "🪓 Axe · heavy hits" ], [ "spear", "🔱 Spear · long reach" ]].map(([id, label]) =>
            <button key={id} className={weapon === id ? "primary" : ""} onClick={() => setWeapon(id)}>{label}</button>)}
        </div>
        <div className="modes">
          <button className="primary" onClick={() => join("quick")}>⚡ Quick Match</button>
          <button className="primary" onClick={() => join("ranked")}>🏆 Ranked</button>
          <button onClick={() => join("create")}>⚔️ Challenge a friend</button>
        </div>
        <div className="join"><input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Room code" /> <button onClick={() => join("code")}>Join</button></div>
      </>}
      {note && <p>{note}</p>}
      {!view && note.startsWith("Searching") && <button onClick={leave}>Cancel</button>}
      {roomCode && botUsername && <button onClick={() => share(`https://t.me/${botUsername}?start=room_${roomCode}`, "I challenge you! ⚔️")}>Send challenge in Telegram</button>}
      {view && <>
        <p className="phase">{view.phase === "waiting" ? "Waiting for opponent…" : `${view.phase} · ${view.time}s`}</p>
        {view.players.map((p) => <div className="fighter" key={p.id}>
          <div className="row"><b className="grow">{p.name}{mine(p) ? " (you)" : ""}</b><span>HP {p.hp} · Energy {p.energy}</span></div>
          <div className="health-track"><div className={`health-fill ${p.slot ? "cyan-fill" : "purple-fill"}`} style={{ width: p.hp + "%" }} /></div>
        </div>)}
        {fighting && <p><b>{flash}</b><br /><small>On the arena: left side drag to move, drag down to guard. Right side tap = light, swipe sideways = heavy, up = special, down = dodge. Keys: A D S, J K L, Space. Guard just before a hit to parry; 3 quick lights make a combo.</small></p>}
        {view.phase === "fighting" && <div className="pad">
          <button {...hold("move", -1, 0)}>◀</button><button {...hold("block", true, false)}>🛡 Block</button><button {...hold("move", 1, 0)}>▶</button>
          <button onClick={() => send("action", "light")}>👊 Light</button><button onClick={() => send("action", "heavy")}>💥 Heavy</button><button onClick={() => send("action", "dodge")}>💨 Dodge</button>
          <button className="primary wide" onClick={() => send("action", "special")}>⚡ Special</button>
        </div>}
        {view.phase === "finished" && view.reason !== "unavailable" && <p className="result">{!view.winner ? "DRAW" : view.players.some((p) => p.userId === view.winner && mine(p)) ? "VICTORY" : "DEFEAT"} <small>({view.reason})</small></p>}
        {view.reason === "unavailable" && <p>This challenge could not start.</p>}
        <button onClick={leave}>Leave</button>
      </>}
    </div>
    <div className="panel"><TeamBattle url={url} botUsername={botUsername} onFinished={onFinished} /></div>
    <div className="panel"><Challenges url={url} onFight={(id) => join("challenge", id)} /></div>
  </>;
}
