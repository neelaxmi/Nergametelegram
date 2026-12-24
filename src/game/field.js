// Top-down drawing of the team battle. The server owns every position; this only smooths and draws.
export const FIELD_W = 30, FIELD_H = 20;
const TEAM = ["#a855f7", "#22d3ee"];

export function createField(canvas, getState, myId) {
  const g = canvas.getContext("2d");
  const shown = new Map(), effects = [];
  const grass = Array.from({ length: 220 }, (_, i) => [((i * 73.13) % FIELD_W), ((i * 41.77) % FIELD_H), i % 3]);
  let frame = 0, last = performance.now();

  function draw(now) {
    frame = requestAnimationFrame(draw);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const s = getState();
    if (!s) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); }
    g.setTransform(ratio, 0, 0, ratio, 0, 0);

    s.players.forEach((p, id) => {
      const v = shown.get(id) || { x: p.x, y: p.y, face: p.face, swing: 0 };
      const k = Math.min(1, dt * 16);
      v.x += (p.x - v.x) * k; v.y += (p.y - v.y) * k; v.face = p.face; v.swing = Math.max(0, v.swing - dt);
      shown.set(id, v);
    });

    // About 16 metres across; the camera follows you, or a living team mate after you fall.
    const unit = Math.max(20, Math.min(w, h) / 13);
    const me = s.players.get(myId);
    let follow = me && me.hp > 0 ? shown.get(myId) : null;
    if (!follow) s.players.forEach((p, id) => { if (!follow && p.hp > 0 && (!me || p.team === me.team)) follow = shown.get(id); });
    follow = follow || { x: FIELD_W / 2, y: FIELD_H / 2 };
    const clampCam = (c, size, view) => (view >= size + 2 ? size / 2 : Math.max(view / 2 - 1, Math.min(size - view / 2 + 1, c)));
    const cx = clampCam(follow.x, FIELD_W, w / unit), cy = clampCam(follow.y, FIELD_H, h / unit);

    g.fillStyle = "#0b0814"; g.fillRect(0, 0, w, h);
    g.save(); g.translate(w / 2 - cx * unit, h / 2 - cy * unit); g.scale(unit, unit);
    g.fillStyle = "#1f3b2a"; g.fillRect(0, 0, FIELD_W, FIELD_H);
    for (const [x, y, shade] of grass) { g.fillStyle = ["#27492f", "#2d5436", "#1b3425"][shade]; g.beginPath(); g.arc(x, y, 0.25 + shade * 0.08, 0, 7); g.fill(); }
    g.lineWidth = 0.08; g.strokeStyle = "#ffffff30";
    g.beginPath(); g.moveTo(FIELD_W / 2, 0); g.lineTo(FIELD_W / 2, FIELD_H); g.stroke();
    g.beginPath(); g.arc(FIELD_W / 2, FIELD_H / 2, 3, 0, 7); g.stroke();
    g.lineWidth = 0.25;
    g.strokeStyle = TEAM[0]; g.beginPath(); g.moveTo(0, FIELD_H); g.lineTo(0, 0); g.lineTo(FIELD_W / 2, 0); g.stroke(); g.beginPath(); g.moveTo(0, FIELD_H); g.lineTo(FIELD_W / 2, FIELD_H); g.stroke();
    g.strokeStyle = TEAM[1]; g.beginPath(); g.moveTo(FIELD_W / 2, 0); g.lineTo(FIELD_W, 0); g.lineTo(FIELD_W, FIELD_H); g.lineTo(FIELD_W / 2, FIELD_H); g.stroke();

    // fallen fighters first, so the living are drawn on top
    const list = [...s.players.entries()].sort((a, b) => (a[1].hp > 0) - (b[1].hp > 0));
    for (const [id, p] of list) {
      const v = shown.get(id), mine = id === myId;
      g.save(); g.translate(v.x, v.y);
      if (p.hp <= 0) { g.globalAlpha = 0.35; g.strokeStyle = TEAM[p.team]; g.lineWidth = 0.18; g.beginPath(); g.moveTo(-0.35, -0.35); g.lineTo(0.35, 0.35); g.moveTo(0.35, -0.35); g.lineTo(-0.35, 0.35); g.stroke(); g.restore(); continue; }
      g.fillStyle = "#0006"; g.beginPath(); g.ellipse(0.1, 0.18, 0.55, 0.45, 0, 0, 7); g.fill();
      if (mine) { g.strokeStyle = "#ffe14d"; g.lineWidth = 0.12; g.beginPath(); g.arc(0, 0, 0.82, 0, 7); g.stroke(); }
      g.save(); g.rotate(v.face);
      // weapon, swinging while an attack is under way
      g.save(); g.rotate(v.swing > 0 ? (v.swing / 0.35) * 2.2 - 1.1 : 0.55);
      const length = p.weapon === "spear" ? 1.35 : p.weapon === "axe" ? 0.85 : 1;
      g.strokeStyle = p.weapon === "sword" ? "#e5e9f0" : "#8a5a32"; g.lineWidth = 0.13; g.beginPath(); g.moveTo(0.25, 0); g.lineTo(length, 0); g.stroke();
      g.fillStyle = "#e5e9f0";
      if (p.weapon === "axe") { g.beginPath(); g.moveTo(length - 0.2, -0.05); g.lineTo(length + 0.1, -0.4); g.lineTo(length + 0.15, 0.3); g.closePath(); g.fill(); }
      if (p.weapon === "spear") { g.beginPath(); g.moveTo(length + 0.3, 0); g.lineTo(length - 0.05, -0.17); g.lineTo(length - 0.05, 0.17); g.closePath(); g.fill(); }
      g.restore();
      // shoulders, hands, head
      g.fillStyle = TEAM[p.team]; g.beginPath(); g.ellipse(0, 0, 0.35, 0.55, 0, 0, 7); g.fill();
      g.fillStyle = "#d9a07a"; for (const y of [-0.42, 0.42]) { g.beginPath(); g.arc(0.3, y, 0.14, 0, 7); g.fill(); }
      g.beginPath(); g.arc(0.06, 0, 0.29, 0, 7); g.fill();
      g.fillStyle = p.team ? "#0e4f63" : "#3b1a6b"; g.beginPath(); g.arc(-0.02, 0, 0.29, Math.PI * 0.35, Math.PI * 1.65); g.fill();
      if (p.blocking) { g.strokeStyle = "#fff"; g.lineWidth = 0.14; g.beginPath(); g.arc(0, 0, 0.72, -0.9, 0.9); g.stroke(); }
      g.restore();
      g.fillStyle = "#000a"; g.fillRect(-0.6, -1.08, 1.2, 0.16);
      g.fillStyle = p.hp > 35 ? "#4ade80" : "#f87171"; g.fillRect(-0.58, -1.06, 1.16 * (p.hp / 100), 0.12);
      g.restore();
      g.font = `${mine ? 700 : 500} 11px sans-serif`; g.textAlign = "center";
      // text is drawn in screen pixels so it stays sharp
      g.save(); g.translate(v.x, v.y - 1.2); g.scale(1 / unit, 1 / unit); g.fillStyle = mine ? "#ffe14d" : "#fff"; g.fillText(mine ? "YOU" : p.nickname, 0, 0); g.restore();
    }
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i], v = shown.get(e.id);
      if (!v || (e.life -= dt) <= 0) { effects.splice(i, 1); continue; }
      g.save(); g.translate(v.x, v.y - (0.7 - e.life) - 0.5); g.scale(1 / unit, 1 / unit);
      g.globalAlpha = Math.min(1, e.life * 2); g.fillStyle = "#ffd166"; g.font = "800 17px sans-serif"; g.textAlign = "center"; g.fillText(e.text, 0, 0); g.restore();
    }
    g.restore();
  }
  frame = requestAnimationFrame(draw);

  return {
    swing(id) { const v = shown.get(id); if (v) v.swing = 0.35; },
    hit(id, damage) { effects.push({ id, text: `-${damage}`, life: 0.7 }); },
    dispose() { cancelAnimationFrame(frame); },
  };
}
