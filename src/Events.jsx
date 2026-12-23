import React, { useState } from "react";
import useData from "./useData";

const STATUS = { open: "OPEN", finished: "FINISHED", cancelled: "CANCELLED" };

export default function Events({ api }) {
  const [data, error, reload] = useData(api, "events", {}, 30_000);
  const [note, setNote] = useState("");
  const join = (action, id) => api(action, { id }).then(() => { setNote("Joined"); reload(); }).catch((e) => setNote(e.message));
  if (!data) return <div className="panel"><p>{error || "Loading…"}</p></div>;
  return <>
    {note && <p className="notice">{note}</p>}
    {data.announcements.length > 0 && <div className="panel"><div className="panel-title">ANNOUNCEMENTS</div>{data.announcements.map((a) => <div className="row" key={a.id}>{a.text}</div>)}</div>}
    <div className="panel">
      <div className="panel-title">TOURNAMENTS <span>WIN RANKED MATCHES: 3 PTS · DRAW: 1</span></div>
      {!data.tournaments.length && <p>No tournaments yet.</p>}
      {data.tournaments.map((t) => <div className="event" key={t.id}>
        <b>{t.title}</b> <span className="tag">{t.period} · {STATUS[t.status]}</span>
        <p>{t.minTier}+ · Prizes: {t.prizes.join(" / ")} coins{t.status === "open" ? ` · ends ${new Date(t.endsAt).toLocaleDateString()}` : ""}</p>
        {t.top.map((e, i) => <div className="row" key={i}><b className="place">{i + 1}</b><span className="grow">{e.name}</span><span>{e.points} pts</span></div>)}
        {t.winners?.map((w, i) => <div className="row" key={i}>🏆 {w.name} · {w.prize} coins</div>)}
        {t.status === "open" && (t.joined ? <p>Joined · your points: {t.myPoints}</p> : <button onClick={() => join("joinTournament", t.id)}>Join</button>)}
      </div>)}
    </div>
    <div className="panel">
      <div className="panel-title">GIVEAWAYS</div>
      {!data.giveaways.length && <p>No giveaways yet.</p>}
      {data.giveaways.map((g) => <div className="event" key={g.id}>
        <b>{g.title}</b> <span className="tag">{STATUS[g.status]}</span>
        <p>{g.winnerCount} winner(s) · {g.coins} coins each</p>
        {g.winners && <p>Winners: {g.winners.join(", ")}</p>}
        {g.status === "open" && (g.joined ? <p>You are in.</p> : <button onClick={() => join("joinGiveaway", g.id)}>Enter giveaway</button>)}
      </div>)}
    </div>
  </>;
}
