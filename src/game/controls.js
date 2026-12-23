// Gestures on the arena and keyboard keys. Left half: drag to move, drag down to guard.
// Right half: tap = light, swipe sideways = heavy, swipe up = special, swipe down = dodge.
export function bindControls(canvas, send) {
  const touches = new Map(), keys = new Set();
  let dir = 0, guard = false;
  const move = (d) => { if (d !== dir) send("move", (dir = d)); };
  const block = (on) => { if (on !== guard) send("block", (guard = on)); };
  const attack = (k) => send("action", k);
  const down = (e) => {
    const r = canvas.getBoundingClientRect();
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY, left: e.clientX - r.left < r.width / 2 });
  };
  const drag = (e) => {
    const t = touches.get(e.pointerId);
    if (!t?.left) return;
    const dx = e.clientX - t.x, dy = e.clientY - t.y, guarding = dy > 30 && dy > Math.abs(dx);
    block(guarding); move(guarding || Math.abs(dx) < 18 ? 0 : Math.sign(dx));
  };
  const up = (e) => {
    const t = touches.get(e.pointerId);
    if (!t) return;
    touches.delete(e.pointerId);
    if (t.left) { move(0); block(false); return; }
    if (e.type === "pointercancel") return;
    const dx = e.clientX - t.x, dy = e.clientY - t.y;
    attack(Math.hypot(dx, dy) < 25 ? "light" : Math.abs(dx) > Math.abs(dy) ? "heavy" : dy < 0 ? "special" : "dodge");
  };
  const ACT = { KeyJ: "light", KeyK: "heavy", KeyL: "special", Space: "dodge" };
  const sync = () => {
    block(keys.has("KeyS") || keys.has("ArrowDown"));
    move((keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0));
  };
  const keydown = (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || !canvas.clientWidth) return;
    if (ACT[e.code]) { e.preventDefault(); if (!e.repeat) attack(ACT[e.code]); return; }
    if (/^(Key[ADS]|Arrow(Left|Right|Down))$/.test(e.code)) { e.preventDefault(); keys.add(e.code); sync(); }
  };
  const keyup = (e) => { if (keys.delete(e.code)) sync(); };
  const blur = () => { keys.clear(); touches.clear(); move(0); block(false); };
  const on = [[canvas, "pointerdown", down], [canvas, "pointermove", drag], [canvas, "pointerup", up], [canvas, "pointercancel", up], [window, "keydown", keydown], [window, "keyup", keyup], [window, "blur", blur]];
  on.forEach(([el, n, f]) => el.addEventListener(n, f));
  canvas.style.touchAction = "none";
  return () => { on.forEach(([el, n, f]) => el.removeEventListener(n, f)); canvas.style.touchAction = ""; };
}
