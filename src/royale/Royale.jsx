import React, { useEffect, useRef, useState } from "react";
import { createMatch, applyBoost, BOOSTS, WEAPONS, CARS, ISLAND, SIZE } from "../../server/src/royale/sim.js";
import { createNetMatch } from "./net.js";
import Lobby, { url } from "./Lobby.jsx";
import { Client } from "colyseus.js";
import { createView } from "./view.js";
import { createAudio } from "./audio.js";
import { SKINS } from "./models.js";
import "./royale.css";

const LOOT = { medkit: "Medkit", armor: "Armor vest" };
const saved = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ } };
const lootName = (l) => (l.kind === "weapon" ? WEAPONS[l.type].name : l.kind === "ammo" ? `${l.type} ammo ×${l.amount}` : LOOT[l.kind]);

function drawIsland(world) {
  const c = document.createElement("canvas"); c.width = c.height = 200;
  const g = c.getContext("2d"), px = (v) => ((v + SIZE / 2) / SIZE) * 200;
  for (let i = 0; i < 100; i++) for (let j = 0; j < 100; j++) {
    const h = world.height((i + 0.5) * 6 - SIZE / 2, SIZE / 2 - (j + 0.5) * 6);
    g.fillStyle = h < 0 ? "#1b5f96" : h < 0.8 ? "#d9c58c" : h > 24 ? "#dfe4e8" : h > 9 ? "#8d8a86" : "#5f9440";
    g.fillRect(i * 2, j * 2, 2, 2);
  }
  g.strokeStyle = "#c39a68"; g.lineWidth = 2;
  for (const [a, b] of world.roads) { g.beginPath(); g.moveTo(px(a.x), px(-a.z)); g.lineTo(px(b.x), px(-b.z)); g.stroke(); }
  g.fillStyle = "#f4efe2"; for (const h of world.houses) g.fillRect(px(h.x) - 1.5, px(-h.z) - 1.5, 3, 3);
  return c;
}

/** Map centred on the player, or the whole island when `big`. North is up. */
function drawMap(canvas, island, match, big) {
  const g = canvas.getContext("2d"), me = match.actors[match.me ?? 0], w = canvas.width;
  const span = big ? SIZE : 190, scale = w / span, cx = big ? 0 : me.x, cz = big ? 0 : me.z;
  const X = (x) => (x - cx) * scale + w / 2, Y = (z) => (cz - z) * scale + w / 2;
  g.fillStyle = "#1b5f96"; g.fillRect(0, 0, w, w);
  g.drawImage(island, X(-SIZE / 2), Y(SIZE / 2), SIZE * scale, SIZE * scale);
  const circle = (x, z, r, color, width) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.arc(X(x), Y(z), r * scale, 0, 7); g.stroke(); };
  circle(match.zone.x, match.zone.z, match.zone.r, "#4f8dff", 2.5);
  circle(match.zone.nx, match.zone.nz, match.zone.nr, "#ffffff", 1.5);
  if (me.state === "plane") { const p = match.plane; g.strokeStyle = "#fff"; g.setLineDash([5, 5]); g.beginPath(); g.moveTo(X(p.x), Y(p.z)); g.lineTo(X(p.x + p.dx * 660), Y(p.z + p.dz * 660)); g.stroke(); g.setLineDash([]); }
  g.fillStyle = "#4ade80";
  for (const a of match.actors) if (a !== me && a.team === me.team && a.state !== "dead" && a.state !== "plane") { g.beginPath(); g.arc(X(a.x), Y(a.z), big ? 6 : 4, 0, 7); g.fill(); }
  g.save(); g.translate(X(me.x), Y(me.z)); g.rotate(me.yaw); g.fillStyle = "#ffd23f"; g.strokeStyle = "#000"; g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 6); g.lineTo(-5, 6); g.closePath(); g.fill(); g.stroke(); g.restore();
}

export default function Royale({ name, api, gems = 0, onSpent, botUsername, invite, onExit }) {
  const [round, setRound] = useState(0);
  const [started, setStarted] = useState(false);
  const [lobby, setLobby] = useState(!!invite);
  const [online, setOnline] = useState(null); // { room, init } of a server match
  const [squad, setSquad] = useState(1);
  const [lost, setLost] = useState(false);
  const [boost, setBoost] = useState("");
  const [buying, setBuying] = useState(false);
  const [problem, setProblem] = useState("");
  const paid = useRef(""); // a bought boost, used by the next match only
  const [hud, setHud] = useState(null);
  const [bigMap, setBigMap] = useState(false);
  const [skin, setSkin] = useState(() => saved("royale-skin", 0));
  const [high, setHigh] = useState(() => saved("royale-high", true));
  const canvasRef = useRef(null), mapRef = useRef(null), stickRef = useRef(null), knobRef = useRef(null);
  const game = useRef(null);

  useEffect(() => {
    const tg = window.Telegram?.WebApp;
    tg?.disableVerticalSwipes?.();
    if (tg?.initData) try { tg.requestFullscreen?.(); } catch { /* older Telegram */ }
    return () => { tg?.enableVerticalSwipes?.(); if (tg?.initData) try { tg.exitFullscreen?.(); } catch { /* older Telegram */ } };
  }, []);

  useEffect(() => {
    if (!started) return;
    const match = online ? createNetMatch(online.room, online.init) : createMatch({ seed: (Math.random() * 1e9) | 0, playerName: name || "You", teamSize: squad });
    const mine = online ? online.init.you : 0;
    if (!online && paid.current) { applyBoost(match.actors[0], paid.current); paid.current = ""; }
    const scene = createView(canvasRef.current, match, { skin, high }), audio = createAudio(), island = drawIsland(match.world);
    const input = { mx: 0, my: 0, fire: false, zoom: false, keys: new Set() };
    const g = (game.current = { match, scene, input, feed: [], banner: "", bannerUntil: 0, hitUntil: 0, hurtUntil: 0, big: false });
    scene.view.yaw = Math.atan2(match.plane.dx, match.plane.dz); scene.view.pitch = -0.35;
    let last = performance.now(), hudAt = 0, wasState = "plane";

    scene.engine.runRenderLoop(() => {
      const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
      const me = match.actors[mine], k = input.keys;
      let mx = input.mx + (k.has("d") ? 1 : 0) - (k.has("a") ? 1 : 0), my = input.my + (k.has("w") ? 1 : 0) - (k.has("s") ? 1 : 0);
      const human = { mx, my, yaw: scene.view.yaw, zoom: scene.view.zoom, fire: input.fire || k.has("j") };
      if (human.fire) human.aim = scene.aim(0.055);
      match.step(dt, human);
      // Falling players look down; on landing the view levels out.
      if (me.state !== wasState) { if (me.state === "ground") scene.view.pitch = -0.08; wasState = me.state; }
      if (me.car && Math.abs(me.car.speed) > 3 && !input.looking) { const d = Math.atan2(Math.sin(me.car.yaw - scene.view.yaw), Math.cos(me.car.yaw - scene.view.yaw)); scene.view.yaw += d * Math.min(1, dt * 3); }
      for (const e of match.events.splice(0)) {
        scene.event(e);
        const far = (id) => Math.hypot(match.actors[id].x - me.x, match.actors[id].z - me.z);
        if (e.type === "shot") { audio.shot(e.weapon, far(e.by)); if (e.by === mine) { scene.view.pitch += WEAPONS[e.weapon].recoil; scene.view.shake = WEAPONS[e.weapon].recoil; } }
        if (e.type === "hit" && e.by === mine) { g.damage = (now < g.damageUntil ? g.damage : 0) + e.amount; g.damageUntil = now + 700; g.hitUntil = now + 140; audio.tone(1400, 0.05); }
        if (e.type === "hit" && e.id === mine) { g.hurtUntil = now + 350; scene.view.shake = 0.03; }
        if (e.type === "pickup" && e.by === mine) audio.tone(880);
        if (e.type === "reload" && e.by === mine) audio.tone(320, 0.15);
        if (e.type === "explode") { audio.boom(Math.hypot(e.x - me.x, e.z - me.z)); scene.view.shake = 0.08; }
        if (e.type === "zone") { g.banner = e.text; g.bannerUntil = now + 3500; audio.tone(520, 0.4); }
        if (e.type === "kill") {
          g.feed = [...g.feed, { id: e.victim, text: e.by === null ? `${e.victimName} fell outside the zone` : `${e.byName} ▸ ${e.victimName} · ${e.how}`, mine: e.by === mine || e.victim === mine, until: now + 5000 }].slice(-4);
          if (e.by === mine) { g.banner = `You eliminated ${e.victimName}`; g.bannerUntil = now + 2200; audio.tone(660, 0.25); }
        }
      }
      audio.engine(me.car ? me.car.speed : null);
      scene.frame(dt);
      if (now - hudAt < 90) return;
      hudAt = now;
      drawMap(mapRef.current, island, match, g.big);
      const w = match.weapon(me), loot = me.state === "ground" ? match.nearestLoot(me) : null, car = me.state === "ground" ? match.nearestCar(me) : null;
      const z = match.zone;
      const mates = match.actors.filter((a) => a.team === me.team && a !== me), matesAlive = mates.filter((a) => a.state !== "dead").length;
      // The result shows when your whole team is out, or only one team is left.
      const over = match.over ? { place: match.over.team === me.team ? 1 : me.placement || 2, winner: match.over.team === me.team }
        : me.state === "dead" && !matesAlive ? { place: me.placement || match.alive().length + 1, winner: false } : null;
      setHud({
        spectating: me.state === "dead" && matesAlive > 0 && !over, team: mates.length ? matesAlive : null, teams: new Set(match.actors.map((a) => a.team)).size, fee: match.fee || 0,
        state: me.state, hp: Math.ceil(me.hp), armor: Math.ceil(me.armor), alive: match.alive().length, kills: me.kills, medkits: me.medkits,
        weapons: me.weapons.map((x) => x && { name: WEAPONS[x.type].name, rounds: x.rounds, spare: me.ammo[WEAPONS[x.type].ammo] }), slot: me.slot, hasGun: !!w,
        scoped: scene.view.zoom && !!w && WEAPONS[w.type].scope && me.state === "ground", zoom: scene.view.zoom, crouch: me.crouch, reloading: me.reloading > 0, healing: me.healing > 0,
        loot: loot && lootName(loot), car: car && CARS[car.type].name, driving: me.car ? { speed: Math.abs(Math.round(me.car.speed * 3.6)), hp: Math.max(0, Math.round((me.car.hp / CARS[me.car.type].hp) * 100)) } : null,
        height: me.state === "fall" || me.state === "chute" ? Math.round(me.y - match.world.height(me.x, me.z)) : null, canJump: me.state === "plane" && Math.hypot(me.x, me.z) < ISLAND,
        zoneText: `${z.shrinking ? "Shrinking" : "Zone in"} ${Math.floor(Math.max(0, z.left) / 60)}:${String(Math.floor(Math.max(0, z.left) % 60)).padStart(2, "0")}`,
        outside: me.state !== "plane" && me.state !== "dead" && Math.hypot(me.x - z.x, me.z - z.z) > z.r,
        heading: Math.round(((scene.view.yaw * 180) / Math.PI % 360 + 360) % 360), banner: now < g.bannerUntil ? g.banner : "", feed: g.feed.filter((f) => f.until > now),
        hit: now < g.hitUntil, damage: now < g.damageUntil ? Math.round(g.damage) : 0, indoors: !!match.world.inside(me.x, me.z), hurt: now < g.hurtUntil, over,
      });
    });

    const key = (down) => (e) => {
      const k = e.key.toLowerCase();
      if (down) input.keys.add(k); else input.keys.delete(k);
      if (!down || e.repeat) return;
      const me = match.actors[mine], action = { " ": "jump", f: "pickup", r: "reload", c: "crouch", e: "car", h: "heal" }[k];
      if (action) match.act(me, action);
      if (k === "1" || k === "2") match.act(me, "slot", +k - 1);
      if (k === "q") scene.view.zoom = !scene.view.zoom;
    };
    const down = key(true), up = key(false);
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); audio.engine(null); audio.close(); scene.dispose(); game.current = null; setHud(null); };
  }, [started, round, online]);
  // A dropped connection is picked up again; leaving the game leaves the server room too.
  useEffect(() => {
    if (!online) return;
    let active = true;
    const { room } = online;
    setLost(false);
    room.onLeave(async (code) => {
      if (!active || code === 1000) return;
      setLost(true);
      for (let attempt = 0; attempt < 5 && active; attempt++) {
        await new Promise((ok) => setTimeout(ok, 2000));
        try {
          const next = await new Client(url).reconnect(room.reconnectionToken);
          if (!active) return next.leave();
          next.onMessage("init", (init) => setOnline({ room: next, init }));
          next.send("sync");
          return;
        } catch { /* try again */ }
      }
    });
    return () => { active = false; room.leave(); };
  }, [online]);

  /* Touch: left side is a floating joystick, everywhere else turns the camera. */
  const pointers = useRef(new Map());
  function start(e, role) {
    const g = game.current; if (!g) return;
    e.stopPropagation(); e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    const stickBusy = [...pointers.current.values()].some((p) => p.role === "stick");
    if (role === "screen") role = !stickBusy && e.clientX < window.innerWidth * 0.42 && e.clientY > window.innerHeight * 0.4 ? "stick" : "look";
    if (role === "stick") Object.assign(stickRef.current.style, { left: `${e.clientX}px`, top: `${e.clientY}px`, bottom: "auto" });
    if (role === "fire") g.input.fire = true;
    if (role !== "stick") g.input.looking = true;
    pointers.current.set(e.pointerId, { role, x: e.clientX, y: e.clientY });
  }
  function drag(e) {
    const g = game.current, p = pointers.current.get(e.pointerId); if (!g || !p) return;
    e.stopPropagation();
    if (p.role === "stick") {
      let x = (e.clientX - p.x) / 52, y = (e.clientY - p.y) / 52; const len = Math.hypot(x, y); if (len > 1) { x /= len; y /= len; }
      g.input.mx = x; g.input.my = -y; knobRef.current.style.transform = `translate(${x * 38}px,${y * 38}px)`;
    } else {
      const v = g.scene.view, sense = (v.zoom ? 0.0022 : 0.0052);
      v.yaw += (e.clientX - p.x) * sense; v.pitch = Math.max(-1.25, Math.min(0.9, v.pitch - (e.clientY - p.y) * sense));
      p.x = e.clientX; p.y = e.clientY;
    }
  }
  function end(e) {
    const g = game.current, p = pointers.current.get(e.pointerId); if (!g || !p) return;
    e.stopPropagation(); pointers.current.delete(e.pointerId);
    if (p.role === "stick") { g.input.mx = g.input.my = 0; knobRef.current.style.transform = ""; }
    if (p.role === "fire") g.input.fire = false;
    g.input.looking = [...pointers.current.values()].some((x) => x.role !== "stick");
  }
  const touch = (role) => ({ onPointerDown: (e) => start(e, role), onPointerMove: drag, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: (e) => { if (e.target === e.currentTarget) end(e); } });
  const press = (fn) => ({ onPointerDown: (e) => { e.stopPropagation(); e.preventDefault(); const g = game.current; if (g) fn(g); } });
  const act = (name, value) => press((g) => g.match.act(g.match.actors[g.match.me ?? 0], name, value));
  const again = () => {
    pointers.current.clear();
    if (online) { setOnline(null); setStarted(false); setLobby(true); } else setRound((r) => r + 1);
  };

  async function playBots() {
    setProblem("");
    if (boost) {
      setBuying(true);
      try { await api("gemBoost", { boost, requestId: crypto.randomUUID() }); paid.current = boost; setBoost(""); onSpent?.(); }
      catch (e) { setProblem(e.message); setBuying(false); return; }
      setBuying(false);
    }
    setOnline(null); setStarted(true);
  }

  if (!started && lobby) return <Lobby gems={gems} onSpent={onSpent} botUsername={botUsername} invite={online === null ? invite : ""} onBack={() => setLobby(false)}
    onStart={(room, init) => { setOnline({ room, init }); setLobby(false); setStarted(true); }} />;

  if (!started) return <div className="royale menu">
    <h1>ISLAND <em>ROYALE</em></h1>
    <p>Jump from the plane, grab weapons, drive, stay inside the blue zone. Last one standing wins.</p>
    <ul>
      <li>🕹️ Left thumb: move. Push fully forward to sprint.</li>
      <li>👆 Drag anywhere else: look and aim.</li>
      <li>🔥 Hold the fire button and drag it to aim while shooting.</li>
      <li>🎒 Walk to an item and tap it to pick it up.</li>
    </ul>
    <div className="skins">{SKINS.map((k, i) => <button key={k.name} className={i === skin ? "on" : ""} style={{ "--c": k.accent }} onClick={() => { setSkin(i); save("royale-skin", i); }}><i style={{ background: k.shirt }} />{k.name}</button>)}</div>
    <button onClick={() => { setHigh(!high); save("royale-high", !high); }}>Graphics: {high ? "HIGH" : "LOW (smoother)"}</button>
    <p className="small">Your character has a name tag and a glowing ring. Bot matches are practice: they do not give coins or rank.</p>
    <div className="choice">{[[1, "Solo"], [2, "Duo"], [4, "Squad"]].map(([n, label]) => <button key={n} className={squad === n ? "on" : ""} onClick={() => setSquad(n)}>{label}</button>)}</div>
    <p className="small">Boost for one match · you have 💎 {gems}</p>
    <div className="choice">{Object.entries(BOOSTS).map(([id, b]) => <button key={id} className={boost === id ? "on" : ""} disabled={gems < b.gems} onClick={() => setBoost(boost === id ? "" : id)}>{b.name} · 💎{b.gems}</button>)}</div>
    <button className="go" disabled={buying} onClick={playBots}>PLAY WITH BOTS</button>
    {problem && <p>{problem}</p>}
    <button className="team-online" onClick={() => setLobby(true)}>👥 Team battle · play with friends</button>
    <button onClick={onExit}>Back</button>
  </div>;

  const h = hud, ground = h?.state === "ground";
  return <div className="royale" {...touch("screen")}>
    <canvas ref={canvasRef} />
    <canvas ref={mapRef} width={bigMap ? 600 : 240} height={bigMap ? 600 : 240} className={bigMap ? "map big" : "map"} {...press((g) => { g.big = !g.big; setBigMap(g.big); })} />
    <div className="stick" ref={stickRef}><div ref={knobRef} /></div>
    {!h && <div className="banner">Loading island…</div>}
    {lost && <div className="banner">Connection lost · reconnecting…</div>}
    {h && <>
      {h.hurt && <div className="hurt" />}
      {h.outside && <div className="outside" />}
      <div className="stats">{h.team !== null && <span>🟢 <b>{h.team}</b> mates</span>}<span>👤 <b>{h.alive}</b> alive</span><span>💀 <b>{h.kills}</b> kills</span></div>
      <div className="compass">{["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(h.heading / 45) % 8]} {h.heading}°</div>
      <div className={"zonetime" + (h.outside ? " bad" : "")}>{h.outside ? "⚠ Get inside the zone · " : ""}{h.zoneText}</div>
      <div className="feed">{h.feed.map((f) => <p key={f.id} className={f.mine ? "mine" : ""}>{f.text}</p>)}</div>
      {h.banner && <div className="banner">{h.banner}</div>}
      {h.spectating && <div className="spectating">You are out · watching your team</div>}
      {h.scoped ? <div className="scope" /> : h.state !== "plane" && h.state !== "dead" && <div className={"cross" + (h.hit ? " hit" : "")}>{h.hit ? "✕" : "+"}</div>}
      {h.damage > 0 && <div className="damage">-{h.damage}</div>}
      {h.height !== null && <div className="altitude"><b>{h.height} m</b><small>{h.state === "chute" ? "parachute open" : "free fall"}</small></div>}
      {h.state === "plane" && <button className="jump-plane" disabled={!h.canJump} {...act("jump")}>{h.canJump ? "🪂 JUMP" : "Wait for the island"}</button>}
      {h.state === "fall" && <button className="jump-plane" {...act("chute")}>Open parachute</button>}

      <div className="vitals">
        {h.driving && <span className="drive">{h.driving.speed} km/h · car {h.driving.hp}%</span>}
        <div className="bar armor"><i style={{ width: h.armor + "%" }} /></div>
        <div className={"bar health" + (h.hp < 35 ? " low" : "")}><i style={{ width: h.hp + "%" }} /><b>{h.hp}</b></div>
        {!h.driving && <div className="slots">{[0, 1].map((i) => <button key={i} className={h.slot === i ? "on" : ""} {...act("slot", h.slot === i ? -1 : i)}>
          {h.weapons[i] ? <><span>{h.weapons[i].name}</span><b>{h.weapons[i].rounds}<small>/{h.weapons[i].spare}</small></b></> : <span>empty</span>}
        </button>)}</div>}
        {(h.reloading || h.healing) && <span className="drive">{h.healing ? "Healing…" : "Reloading…"}</span>}
      </div>

      <div className="actions">
        {h.loot && <button className="context" {...act("pickup")}>✋ {h.loot}</button>}
        {h.car && <button className="context" {...act("car")}>🚗 Drive {h.car}</button>}
        {h.driving && <button className="context" {...act("car")}>⏏ Get out</button>}
      </div>
      {(ground || h.driving) && <div className="buttons">
        {ground && <>
          <button className="fire" {...touch("fire")}>{h.hasGun ? "🔥" : "👊"}</button>
          <button className="b-jump" {...act("jump")}>⤒</button>
          <button className={"b-crouch" + (h.crouch ? " on" : "")} {...act("crouch")}>⤓</button>
          {h.hasGun && <button className="b-reload" {...act("reload")}>⟳</button>}
          {h.hasGun && <button className={"b-zoom" + (h.zoom ? " on" : "")} {...press((g) => { g.scene.view.zoom = !g.scene.view.zoom; })}>◎</button>}
          <button className="b-heal" disabled={!h.medkits} {...act("heal")}>✚{h.medkits}</button>
        </>}
      </div>}
      {h.over && <div className="over" onPointerDown={(e) => e.stopPropagation()}>
        <h2>{h.over.winner ? "🏆 WINNER!" : "ELIMINATED"}</h2>
        <p>{h.teams < 30 ? "Team rank" : "Rank"} #{h.over.place} of {h.teams} · {h.kills} kills</p>
        {h.fee > 0 && <p>{h.over.winner ? `Your team wins: ${h.fee * 2} coins for you` : `Your ${h.fee} entry goes to the winning team (returned if nobody wins)`}</p>}
        <button className="go" onClick={again}>{online ? "Back to lobby" : "Play again"}</button>
        <button onClick={onExit}>Exit</button>
      </div>}
    </>}
    {(!h || !h.over) && <button className="leave" {...press(() => { if (window.confirm(h?.fee ? "Leave the match? Your entry coins will not be returned." : "Leave the match?")) onExit(); })}>✕</button>}
  </div>;
}
