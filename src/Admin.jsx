import React, { useState } from "react";
import useData from "./useData";
import { TIERS } from "../lib/ranks.js";

const SECTIONS = ["overview", "players", "events", "messages", "battles", "transactions", "settings"];
const LABELS = { winCoins: "Coins for a win", drawCoins: "Coins for a draw", lossCoins: "Coins for a loss", pairDailyCap: "Paid matches per pair per day", referralL1: "Referral bonus, level 1", referralL2: "Referral bonus, level 2", maintenance: "Maintenance mode (0 off, 1 on)" };

export default function Admin({ api }) {
  const [section, setSection] = useState("overview");
  const [note, setNote] = useState("");
  const run = async (op, data = {}, done = "Done") => {
    setNote("Working…");
    try { const r = await api("admin", { op, ...data }); setNote(done); return r; }
    catch (e) { setNote(e.message); return null; }
  };
  const Section = { overview: Overview, players: Players, events: ManageEvents, messages: Messages, battles: Lines, transactions: Lines, settings: Settings }[section];
  return <>
    <div className="chips">{SECTIONS.map((s) => <button key={s} className={section === s ? "on" : ""} onClick={() => { setSection(s); setNote(""); }}>{s}</button>)}</div>
    {note && <p className="notice">{note}</p>}
    <Section key={section} api={api} run={run} op={section} />
  </>;
}

function Overview({ api }) {
  const [d, error] = useData(api, "admin", { op: "stats" }, 30_000);
  return <div className="panel"><div className="panel-title">OVERVIEW</div>{error && <p>{error}</p>}
    {d && <div className="stat-grid"><div><small>TOTAL USERS</small><b>{d.users}</b></div><div><small>ACTIVE 24H</small><b>{d.active24h}</b></div><div><small>MATCHES</small><b>{d.matches}</b></div><div><small>BANNED</small><b>{d.banned}</b></div></div>}
  </div>;
}

function Players({ run }) {
  const [search, setSearch] = useState("");
  const [items, setItems] = useState(null);
  const load = async () => { const r = await run("players", { search }, ""); if (r) setItems(r.items); };
  const change = async (op, data) => { if (await run(op, data)) load(); };
  const ask = (label, value) => { const v = window.prompt(label, value); return v === null || v.trim() === "" ? null : Number(v); };
  return <div className="panel"><div className="panel-title">MANAGE PLAYERS</div>
    <input placeholder="Gaming ID or username" value={search} onChange={(e) => setSearch(e.target.value)} /> <button onClick={load}>{search ? "Search" : "Show recent"}</button>
    {items?.map((p) => <div className="event" key={p.id}>
      <b>{p.name}</b> <span className="tag">{p.id}{p.banned ? " · BANNED" : ""}</span>
      <p>{p.tier} {p.rating} · {p.coins} coins · {p.wins}W {p.losses}L</p>
      <button onClick={() => change("ban", { id: p.id, banned: !p.banned })}>{p.banned ? "Unban" : "Ban"}</button>{" "}
      <button onClick={() => { const amount = ask("Coins to add (use - to remove)", "50"); if (amount !== null) change("coins", { id: p.id, amount, requestId: crypto.randomUUID() }); }}>Coins</button>{" "}
      <button onClick={() => { const rating = ask("New rating", p.rating); if (rating !== null) change("rating", { id: p.id, rating }); }}>Rating</button>
    </div>)}
    {items && !items.length && <p>No player found.</p>}
  </div>;
}

function ManageEvents({ api, run }) {
  const [data, error, reload] = useData(api, "events");
  const [t, setT] = useState({ title: "", period: "weekly", minTier: "Bronze", prizes: "100,60,30" });
  const [g, setG] = useState({ title: "", coins: 50, winnerCount: 3 });
  const act = async (op, payload) => { if (await run(op, payload)) reload(); };
  const open = (list) => list?.filter((x) => x.status === "open") || [];
  return <>
    <div className="panel form"><div className="panel-title">NEW TOURNAMENT</div>
      <input placeholder="Title" value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} />
      <select value={t.period} onChange={(e) => setT({ ...t, period: e.target.value })}><option value="weekly">Weekly (7 days)</option><option value="monthly">Monthly (30 days)</option></select>
      <select value={t.minTier} onChange={(e) => setT({ ...t, minTier: e.target.value })}>{TIERS.map(([n]) => <option key={n} value={n}>{n} and above</option>)}</select>
      <label>Prizes for 1st, 2nd, 3rd…<input value={t.prizes} onChange={(e) => setT({ ...t, prizes: e.target.value })} /></label>
      <button onClick={() => act("createTournament", { ...t, prizes: t.prizes.split(",").map(Number) })}>Create tournament</button>
      {open(data?.tournaments).map((x) => <div className="row" key={x.id}><span className="grow">{x.title}</span>
        <button onClick={() => window.confirm("End now and pay prizes?") && act("finishTournament", { id: x.id })}>Finish</button>
        <button onClick={() => window.confirm("Cancel without prizes?") && act("cancelEvent", { id: x.id, kind: "tournament" })}>Cancel</button></div>)}
    </div>
    <div className="panel form"><div className="panel-title">NEW GIVEAWAY</div>
      <input placeholder="Title" value={g.title} onChange={(e) => setG({ ...g, title: e.target.value })} />
      <label>Coins for each winner<input type="number" value={g.coins} onChange={(e) => setG({ ...g, coins: e.target.value })} /></label>
      <label>Number of winners<input type="number" value={g.winnerCount} onChange={(e) => setG({ ...g, winnerCount: e.target.value })} /></label>
      <button onClick={() => act("createGiveaway", { title: g.title, coins: Number(g.coins), winnerCount: Number(g.winnerCount) })}>Start giveaway</button>
      {open(data?.giveaways).map((x) => <div className="row" key={x.id}><span className="grow">{x.title}</span>
        <button onClick={() => window.confirm("Pick winners now?") && act("draw", { id: x.id })}>Draw winners</button>
        <button onClick={() => window.confirm("Cancel this giveaway?") && act("cancelEvent", { id: x.id, kind: "giveaway" })}>Cancel</button></div>)}
      {error && <p>{error}</p>}
    </div>
  </>;
}

function Messages({ run }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const broadcast = async () => {
    if (!window.confirm("Send this message to every player in Telegram?")) return;
    setSending(true);
    let cursor, sent = 0;
    do {
      const r = await run("broadcast", { text, cursor }, "Sending…");
      if (!r) break;
      sent += r.sent; cursor = r.nextCursor;
      if (!cursor) await run("settings", {}, `Sent to ${sent} players`);
    } while (cursor);
    setSending(false);
  };
  return <div className="panel form"><div className="panel-title">ANNOUNCEMENTS</div>
    <textarea rows="4" maxLength="500" placeholder="Message" value={text} onChange={(e) => setText(e.target.value)} />
    <button onClick={() => run("announce", { text }, "Posted in the Events tab")}>Post in app</button>
    <button disabled={sending} onClick={broadcast}>Send in Telegram</button>
  </div>;
}

function Lines({ api, op }) {
  const [d, error] = useData(api, "admin", { op });
  return <div className="panel"><div className="panel-title">{op === "battles" ? "CHALLENGES AND RECENT MATCHES" : "RECENT TRANSACTIONS"}</div>
    {error && <p>{error}</p>}
    {d?.items.map((i) => <div className="row code" key={i.id}>{i.line}</div>)}
    {d && !d.items.length && <p>Nothing here yet.</p>}
  </div>;
}

function Settings({ api, run }) {
  const [d, error, reload] = useData(api, "admin", { op: "settings" });
  const [edit, setEdit] = useState({});
  const save = async () => {
    if (await run("settings", { values: Object.fromEntries(Object.entries(edit).map(([k, v]) => [k, Number(v)])) }, "Saved")) { setEdit({}); reload(); }
  };
  return <div className="panel form"><div className="panel-title">GAME SETTINGS AND REWARDS</div>
    {error && <p>{error}</p>}
    {d && Object.keys(LABELS).map((k) => <label key={k}>{LABELS[k]}<input type="number" min="0" value={edit[k] ?? d.settings[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></label>)}
    <button onClick={save}>Save</button>
  </div>;
}
