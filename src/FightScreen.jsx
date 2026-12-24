import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./fight.css";

/* [action, icon, label, energy needed] */
const POWERS = [["light", "👊", "Strike", 7], ["heavy", "💥", "Heavy", 26], ["special", "⚡", "Special", 55], ["dodge", "💨", "Dodge", 15]];

/** The 1v1 fight fills the screen: the arena stays underneath and the controls sit on top of it. */
export default function FightScreen({ view, sessionId, flash, note, send, onLeave, arenaRef }) {
  const stick = useRef(null), dir = useRef(0), guard = useRef(false);
  const [knob, setKnob] = useState([0, 0]);
  const fighting = view.phase === "fighting";

  useEffect(() => {
    const tg = window.Telegram?.WebApp, inTelegram = !!tg?.initData;
    document.body.classList.add("arena-full");
    tg?.disableVerticalSwipes?.();
    if (inTelegram) try { tg.requestFullscreen?.(); } catch { /* older Telegram */ }
    const resize = () => arenaRef.current?.engine.resize();
    const frame = requestAnimationFrame(resize), later = setTimeout(resize, 400);
    return () => {
      cancelAnimationFrame(frame); clearTimeout(later);
      document.body.classList.remove("arena-full");
      tg?.enableVerticalSwipes?.();
      if (inTelegram) try { tg.exitFullscreen?.(); } catch { /* older Telegram */ }
      requestAnimationFrame(resize);
    };
  }, []);

  const move = (d) => { if (d !== dir.current) send("move", (dir.current = d)); };
  const block = (on) => { if (on !== guard.current) send("block", (guard.current = on)); };
  const drag = (e) => {
    if (stick.current !== e.pointerId) return;
    const box = e.currentTarget.getBoundingClientRect(), half = box.width / 2;
    let x = (e.clientX - box.left - half) / half, y = (e.clientY - box.top - half) / half;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    setKnob([x, y]);
    const down = y > 0.5 && y > Math.abs(x); // pull down to guard
    block(down); move(down || Math.abs(x) < 0.25 ? 0 : Math.sign(x));
  };
  const release = (e) => { if (stick.current !== e.pointerId) return; stick.current = null; setKnob([0, 0]); move(0); block(false); };
  const hold = (on, off) => ({
    onPointerDown: (e) => { e.currentTarget.setPointerCapture(e.pointerId); on(); },
    onPointerUp: off, onPointerCancel: off, onLostPointerCapture: off,
  });

  const fighters = [...view.players].sort((a, b) => a.slot - b.slot);
  const me = view.players.find((p) => p.id === sessionId);
  const won = me && view.winner === me.userId;

  return createPortal(<div className="fight-screen" onContextMenu={(e) => e.preventDefault()}>
    <div className="fight-top">
      {fighters.map((p) => <div key={p.id} className={`fight-fighter side-${p.slot}`}>
        <i>{p.name.slice(0, 1).toUpperCase()}</i>
        <div>
          <b>{p.name}{p.id === sessionId ? " (you)" : ""}</b>
          <span className="hp"><em style={{ width: p.hp + "%" }} /></span>
          <span className="energy"><em style={{ width: p.energy + "%" }} /></span>
        </div>
      </div>)}
      <strong className="fight-time">{view.time}</strong>
    </div>
    <button className="fight-exit" onClick={() => { if (!fighting || window.confirm("Leave the fight? You will lose it.")) onLeave(); }} aria-label="Leave">×</button>
    {flash.text && <div key={flash.id} className="fight-flash">{flash.text}</div>}
    {note && <div className="fight-note">{note}</div>}
    <p className="fight-turn">Turn your tablet sideways for a bigger view</p>

    {fighting && <>
      <div className="fight-stick" onPointerDown={(e) => { stick.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); drag(e); }} onPointerMove={drag} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}>
        <span className="left">◀</span><span className="right">▶</span><span className="down">🛡</span>
        <i style={{ transform: `translate(${knob[0] * 40}px, ${knob[1] * 40}px)` }} />
      </div>
      <div className="fight-powers">
        {POWERS.map(([id, icon, label, cost]) => <button key={id} className={`p-${id}${(me?.energy ?? 0) < cost ? " low" : ""}`} onPointerDown={(e) => { e.preventDefault(); send("action", id); }}>
          <span>{icon}</span><small>{label}</small>
        </button>)}
        <button className="p-guard" {...hold(() => block(true), () => block(false))}><span>🛡</span><small>Guard</small></button>
      </div>
    </>}
    {view.phase === "finished" && <div className="fight-result">
      <h2>{!view.winner ? "DRAW" : won ? "VICTORY" : "DEFEAT"}</h2>
      <p>{view.reason}</p>
      <button onClick={onLeave}>Back</button>
    </div>}
  </div>, document.body);
}
