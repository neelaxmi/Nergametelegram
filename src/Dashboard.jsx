import React, { useState } from "react";
import useData from "./useData";
import { tierOf, TIERS } from "../lib/ranks.js";
import GemShop from "./GemShop";

export function share(url, text) {
  const link = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  const tg = window.Telegram?.WebApp;
  if (tg?.initData) tg.openTelegramLink(link); else window.open(link, "_blank");
}

export function Ranks({ api }) {
  const [data, error] = useData(api, "leaderboard", { limit: 30 }, 20_000);
  return <>
    <div className="panel">
      <div className="panel-title">LIVE LEADERBOARD <span>UPDATES EVERY 20 S</span></div>
      {error && <p>{error}</p>}
      {data?.items.map((p, i) => <div className="row" key={p.id}><b className="place">{i + 1}</b><span className="grow">{p.displayName}</span><span className={`tier tier-${tierOf(p.rating)}`}>{tierOf(p.rating)}</span><b>{p.rating}</b></div>)}
      {data && !data.items.length && <p>No players yet.</p>}
    </div>
    <div className="panel">
      <div className="panel-title">RANK TIERS</div>
      {TIERS.map(([name, min]) => <div className="row" key={name}><span className={`tier tier-${name}`}>{name}</span><span className="grow" /><span>{min}+ rating</span></div>)}
      <p>Ranked matches raise your rating when you win and lower it when you lose.</p>
    </div>
  </>;
}

const LINES = {
  history: (i) => `${i.result.toUpperCase()} · +${i.coins} coins · +${i.xp} XP`,
  wallet: (i) => `${i.amount > 0 ? "+" : ""}${i.amount} coins · ${i.type.replaceAll("_", " ")} · balance ${i.balanceAfter}`,
  rewards: (i) => `+${i.coins} coins · ${i.title}`,
};

function Feed({ api, action, title }) {
  const [data, error] = useData(api, action);
  return <div className="panel">
    <div className="panel-title">{title}</div>
    {error && <p>{error}</p>}
    {data?.items.map((i) => <div className="row" key={i.id}>{LINES[action](i)}</div>)}
    {data && !data.items.length && <p>Nothing here yet.</p>}
  </div>;
}

function Referrals({ api, account }) {
  const [data, error] = useData(api, "referrals");
  const [copied, setCopied] = useState(false);
  const link = account.botUsername ? `https://t.me/${account.botUsername}?start=ref_${account.player.id}` : "";
  return <div className="panel">
    <div className="panel-title">MY REFERRALS</div>
    {error && <p>{error}</p>}
    {data && <div className="stat-grid"><div><small>LEVEL 1</small><b>{data.level1}</b></div><div><small>LEVEL 2</small><b>{data.level2}</b></div><div><small>EARNED</small><b>{data.earned}</b></div></div>}
    {data && <p>Bonus is paid after your friend finishes a real match: {data.bonus1} coins (level 1), {data.bonus2} coins (level 2).</p>}
    {link ? <>
      <p className="code">{link}</p>
      <button onClick={() => share(link, "Fight me in Crypto Battle Arena ⚔️")}>Share link</button>{" "}
      <button onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
    </> : <p>The invite link needs BOT_USERNAME to be set on the server.</p>}
  </div>;
}

export function Me({ api, account, onBought }) {
  const [view, setView] = useState("history");
  if (!account) return <div className="panel"><p>Open the game from your Telegram bot to see your profile.</p></div>;
  const p = account.player, games = p.wins + p.losses;
  return <>
    <div className="panel">
      <div className="panel-title">MY PROFILE <span>GAMING ID {p.id}</span></div>
      <div className="profile-main"><div className="profile-avatar">{p.nickname.slice(0, 1).toUpperCase()}</div><div><b>{p.nickname}</b><small><span className={`tier tier-${p.tier}`}>{p.tier}</span> {p.rating} rating{p.next ? ` · ${p.next.need} to ${p.next.name}` : ""}</small></div></div>
      <div className="stat-grid"><div><small>COINS</small><b>{p.coins}</b></div><div><small>XP</small><b>{p.xp}</b></div><div><small>WINS / LOSSES</small><b>{p.wins}/{p.losses}</b></div><div><small>WIN RATE</small><b>{games ? Math.round((p.wins / games) * 100) : 0}%</b></div></div>
    </div>
    <GemShop api={api} account={account} onBought={onBought} />
    <div className="chips">{[["history", "Battles"], ["wallet", "Wallet"], ["rewards", "Rewards"], ["referrals", "Referrals"]].map(([id, label]) => <button key={id} className={view === id ? "on" : ""} onClick={() => setView(id)}>{label}</button>)}</div>
    {view === "referrals" ? <Referrals api={api} account={account} /> : <Feed key={view} api={api} action={view} title={{ history: "BATTLE HISTORY", wallet: "WALLET TRANSACTIONS", rewards: "MY REWARDS" }[view]} />}
  </>;
}
