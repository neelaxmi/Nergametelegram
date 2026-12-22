import React, { useEffect, useRef, useState } from "react";
import { Client } from "colyseus.js";
import Challenges from "./Challenges";

const url = import.meta.env.VITE_COLYSEUS_SERVER_URL || "ws://localhost:2567";
const demoId = Math.random().toString(36).slice(2, 10);

export default function LivePvp({ arenaRef }) {
  const room = useRef(null);
  const [view, setView] = useState(null);
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");

  function attach(r) {
    room.current = r;
    r.onStateChange((s) => {
      const players = [...s.players.entries()].map(([id, f]) => ({ id, slot: f.slot, x: f.x, name: f.nickname, userId: f.userId, hp: f.hp, energy: Math.floor(f.energy) }));
      players.forEach((p) => { const m = p.slot ? arenaRef.current?.p2 : arenaRef.current?.p1; if (m) m.root.position.x = p.x; });
      setView({ phase: s.phase, time: Math.ceil(s.timeLeft), winner: s.winner, reason: s.reason, players });
    });
    r.onMessage("fx", ({ by }) => {
      const a = arenaRef.current, slot = r.state.players.get(by)?.slot;
      if (a) a.punch(slot ? a.p2 : a.p1, slot ? a.p1 : a.p2);
    });
    r.onLeave(async (c) => {
      if (c === 1000 || room.current !== r) return;
      setNote("Reconnecting…");
      try { await new Promise((ok) => setTimeout(ok, 1500)); attach(await new Client(url).reconnect(r.reconnectionToken)); setNote(""); }
      catch { setNote("Connection lost"); setView(null); }
    });
  }

  async function join(mode, challengeId) {
    leave(); setNote("Connecting…");
    const c = new Client(url);
    const o = { initData: window.Telegram?.WebApp?.initData || "", demoId };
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

  function leave() { const r = room.current; room.current = null; r?.leave(); setView(null); setNote(""); }
  useEffect(() => () => { room.current?.leave(); }, []);

  const send = (t, v) => room.current?.send(t, v);
  const hold = (t, on, off) => ({ onPointerDown: () => send(t, on), onPointerUp: () => send(t, off), onPointerLeave: () => send(t, off), onPointerCancel: () => send(t, off) });

  return <div className="panel">
    <div className="panel-title">LIVE PVP</div>
    <button onClick={() => join("quick")}>Quick Match</button> <button onClick={() => join("ranked")}>Ranked</button> <button onClick={() => join("create")}>Create Private</button>{" "}
    <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Room code" /> <button onClick={() => join("code")}>Join</button>
    <p>{note}</p>
    {!view && note.startsWith("Searching") && <button onClick={leave}>Cancel</button>}
    {view && <>
      <p>{view.phase === "waiting" ? "Waiting for opponent…" : `${view.phase} · ${view.time}s`}</p>
      {view.players.map((p) => <p key={p.id}>{p.name}{p.id === room.current?.sessionId ? " (you)" : ""}: HP {p.hp} · Energy {p.energy}</p>)}
      {view.phase === "fighting" && <div>
        <button {...hold("move", -1, 0)}>◀</button> <button {...hold("move", 1, 0)}>▶</button> <button {...hold("block", true, false)}>Block</button>{" "}
        {["light", "heavy", "special", "dodge"].map((k) => <button key={k} onClick={() => send("action", k)}>{k}</button>)}
      </div>}
      {view.phase === "finished" && view.reason !== "unavailable" && <p>{!view.winner ? "Draw" : view.players.find((p) => p.userId === view.winner)?.id === room.current?.sessionId ? "Victory" : "Defeat"} ({view.reason})</p>}
      {view.reason === "unavailable" && <p>This challenge could not start.</p>}
      <button onClick={leave}>Leave</button>
    </>}
    <Challenges url={url} onFight={(id) => join("challenge", id)} />
  </div>;
}
