import React, { useEffect, useRef, useState } from "react";
import { Client } from "colyseus.js";

export default function Challenges({ url, onFight }) {
  const lobby = useRef(null);
  const [list, setList] = useState(null);
  const [stake, setStake] = useState(20);
  const [note, setNote] = useState("");

  async function open() {
    setNote("Connecting…");
    try {
      const r = await new Client(url).joinOrCreate("challenge_lobby", { initData: window.Telegram?.WebApp?.initData || "" });
      lobby.current = r;
      r.onMessage("list", (data) => { setList(data); setNote((n) => (n === "Connecting…" ? "" : n)); });
      r.onMessage("problem", setNote);
      r.onLeave(() => { if (lobby.current === r) { lobby.current = null; setList(null); } });
      r.send("list");
    } catch (e) { setNote(e.message || "Could not connect"); }
  }
  useEffect(() => () => { const r = lobby.current; lobby.current = null; r?.leave(); }, []);

  // Shows accepted or finished challenges without pressing Refresh.
  useEffect(() => {
    const timer = setInterval(() => lobby.current?.send("list"), 10_000);
    return () => clearInterval(timer);
  }, []);

  const send = (type, message) => { setNote(""); lobby.current?.send(type, message); };
  const create = () => send("create", { stake: Number(stake), requestId: crypto.randomUUID() });

  return <div>
    <div className="panel-title">PRIZE CHALLENGES <span>VIRTUAL COINS</span></div>
    {!list ? <button onClick={open}>Open challenges</button> : <>
      <input type="number" min="10" max="500" value={stake} onChange={(e) => setStake(e.target.value)} /> <button onClick={create}>Create</button> <button onClick={() => send("list")}>Refresh</button>
      <p>Each player stakes the same amount. The winner takes both; a draw refunds both.</p>
      <b>Yours</b>
      {list.mine.length === 0 && <p>None in progress.</p>}
      {list.mine.map((c) => <p key={c.id}>
        {c.stake} coins · {c.status}{c.opponent ? ` · ${c.creator} vs ${c.opponent}` : ""}{" "}
        {c.status === "open" && <button onClick={() => send("cancel", { id: c.id })}>Cancel</button>}
        {c.status === "active" && <button onClick={() => onFight(c.id)}>Enter fight</button>}
      </p>)}
      <b>Open</b>
      {list.open.length === 0 && <p>No open challenges.</p>}
      {list.open.map((c) => <p key={c.id}>{c.creator} · {c.stake} coins <button onClick={() => send("accept", { id: c.id })}>Accept for {c.stake}</button></p>)}
    </>}
    <p>{note}</p>
  </div>;
}
