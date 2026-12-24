import { Engine, Scene, Vector3, Color3, Color4, FreeCamera, HemisphericLight, DirectionalLight, PointLight, MeshBuilder, StandardMaterial, TransformNode, GlowLayer } from "@babylonjs/core";

const rgb = (hex) => Color3.FromHexString(hex);

/*
 * Arm and leg angles are in radians around the side axis: 0 points down, PI/2 forward, PI up.
 * sw/ew = weapon shoulder and elbow, blade = where the sword points, ss/es = shield arm,
 * f/fk = front hip and knee, b/bk = back hip and knee, lean = torso (negative is forward),
 * step = forward offset, spin = whole body turn, fall = knocked over.
 */
const GUARD = { sw: 0.35, ew: 1.2, blade: 2.45, ss: 0.55, es: 1.15, f: 0.42, fk: -0.45, b: -0.38, bk: -0.25, lean: -0.1, hip: 1.02, step: 0, spin: 0, fall: 0 };
const pose = (p) => ({ ...GUARD, ...p });
const BLOCK = pose({ ss: 1.35, es: 1.35, sw: -0.2, ew: 1.4, blade: 2.9, f: 0.7, fk: -0.9, b: -0.55, bk: -0.55, hip: 0.9, lean: 0.05 });
const KO = pose({ fall: 1, sw: 2.6, ew: 0.3, blade: 3.4, ss: 2.4, es: 0.2, f: 0.5, fk: -0.3, b: 0.1, bk: -0.1, lean: 0.15 });
const WIN = pose({ sw: 2.9, ew: 0.2, blade: 3.14, ss: 0.3, es: 0.6, f: 0.15, fk: -0.05, b: -0.15, bk: -0.05, hip: 1.08, lean: 0.05 });

// Each move: [duration in seconds, [[time 0..1, pose], ...]]
const MOVES = {
  light: [0.42, [[0, GUARD], [0.3, pose({ sw: -0.3, ew: 2, blade: 3.7, lean: 0.08 })], [0.55, pose({ sw: 1.55, ew: 0.1, blade: 1.45, lean: -0.3, step: 0.35, f: 0.75, fk: -0.7 })], [1, GUARD]]],
  heavy: [0.75, [[0, GUARD], [0.4, pose({ sw: 2.9, ew: 0.7, blade: 4.3, lean: 0.25, hip: 1.08, ss: 1.2, es: 0.6 })], [0.6, pose({ sw: 0.9, ew: 0.1, blade: 0.55, lean: -0.55, step: 0.6, f: 1, fk: -1.1, b: -0.75, hip: 0.86 })], [0.78, pose({ sw: 0.8, ew: 0.1, blade: 0.45, lean: -0.5, step: 0.55, f: 1, fk: -1.1, b: -0.75, hip: 0.86 })], [1, GUARD]]],
  special: [0.95, [[0, GUARD], [0.25, pose({ hip: 0.82, f: 0.9, fk: -1.3, b: -0.5, bk: -0.9, sw: -0.6, ew: 0.8, blade: 4.6 })], [0.6, pose({ sw: 1.57, ew: 0, blade: 1.57, spin: Math.PI * 2, step: 0.7, hip: 1.25, f: 0.9, fk: -1.4, b: -0.3, bk: -1.2 })], [0.8, pose({ sw: 1.1, ew: 0.1, blade: 0.9, spin: Math.PI * 2, step: 0.7, hip: 0.88, lean: -0.4 })], [1, pose({ spin: Math.PI * 2 })]]],
  dodge: [0.5, [[0, GUARD], [0.45, pose({ step: -0.8, lean: 0.5, hip: 0.9, f: 0.9, fk: -0.9, b: -0.2, bk: -1, sw: -0.4, ss: 0.2 })], [1, GUARD]]],
  hit: [0.35, [[0, GUARD], [0.3, pose({ step: -0.28, lean: 0.45, sw: -0.2, ew: 0.7, blade: 1.9, ss: 0, es: 0.6, f: 0.2 })], [1, GUARD]]],
};

function blend(a, b, t) { const o = {}; for (const k in a) o[k] = a[k] + (b[k] - a[k]) * t; return o; }

export function createArena(canvas) {
  const engine = new Engine(canvas, true, { antialias: true, adaptToDeviceRatio: false });
  engine.setHardwareScalingLevel(1 / Math.min(2, window.devicePixelRatio || 1));
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.03, 0.012, 0.06, 1);
  scene.fogMode = Scene.FOGMODE_LINEAR; scene.fogStart = 14; scene.fogEnd = 30; scene.fogColor = new Color3(0.03, 0.012, 0.06);

  const camera = new FreeCamera("camera", new Vector3(0, 2.4, -8), scene);
  new HemisphericLight("ambient", new Vector3(0, 1, -0.3), scene).intensity = 0.65;
  new DirectionalLight("key", new Vector3(0.3, -0.7, 0.65), scene).intensity = 0.9;
  for (const [x, c] of [[-4.5, "#a020ff"], [4.5, "#10c8ff"]]) {
    const l = new PointLight("rim" + x, new Vector3(x, 3, 1.5), scene);
    l.diffuse = rgb(c); l.intensity = 0.8; l.range = 9;
  }
  new GlowLayer("glow", scene, { blurKernelSize: 32 }).intensity = 0.55;

  const materials = new Map();
  function mat(color, { glow = false, shine = 0.15, alpha = 1 } = {}) {
    const key = [color, glow, shine, alpha].join();
    if (!materials.has(key)) {
      const m = new StandardMaterial(key, scene);
      if (glow) { m.emissiveColor = rgb(color); m.diffuseColor = Color3.Black(); m.disableLighting = true; }
      else { m.diffuseColor = rgb(color); m.specularColor = new Color3(shine, shine, shine); m.specularPower = 48; }
      m.alpha = alpha;
      materials.set(key, m);
    }
    return materials.get(key);
  }
  const node = (parent, x = 0, y = 0, z = 0) => { const n = new TransformNode("n", scene); n.parent = parent; n.position.set(x, y, z); return n; };
  function add(mesh, material, parent, x = 0, y = 0, z = 0) { mesh.material = material; mesh.parent = parent; mesh.position.set(x, y, z); return mesh; }
  const box = (w, h, d, ...rest) => add(MeshBuilder.CreateBox("b", { width: w, height: h, depth: d }, scene), ...rest);
  const ball = (size, ...rest) => add(MeshBuilder.CreateSphere("s", { diameter: size, segments: 12 }, scene), ...rest);
  const tube = (h, top, bottom, ...rest) => add(MeshBuilder.CreateCylinder("c", { height: h, diameterTop: top, diameterBottom: bottom, tessellation: 14 }, scene), ...rest);
  const ring = (size, thickness, ...rest) => add(MeshBuilder.CreateTorus("t", { diameter: size, thickness, tessellation: 64 }, scene), ...rest);

  /* ---------- the ring ---------- */
  tube(0.5, 11, 11.6, mat("#1c1530", { shine: 0.3 }), null, 0, -0.25, 0).scaling.z = 0.62;
  tube(0.04, 9.6, 9.6, mat("#2a2142"), null, 0, 0.01, 0).scaling.z = 0.62;
  for (const [size, color] of [[9.7, "#9d3cff"], [6.4, "#4b2a7a"], [2.2, "#9d3cff"]]) ring(size, 0.05, mat(color, { glow: true }), null, 0, 0.05, 0).scaling.z = 0.62;
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; box(2.1, 0.012, 0.025, mat("#4b2a7a", { glow: true }), null, Math.cos(a) * 2.15, 0.04, Math.sin(a) * 1.33).rotation.y = -Math.atan2(Math.sin(a) * 0.62, Math.cos(a)); }
  // posts and ropes at the back
  const posts = [-5, -2.5, 0, 2.5, 5];
  posts.forEach((x) => { tube(1.5, 0.14, 0.2, mat("#3b2d5c", { shine: 0.5 }), null, x, 0.75, 2.9); ball(0.24, mat(x < 0 ? "#b14dff" : "#28d7ff", { glow: true }), null, x, 1.6, 2.9); });
  [0.55, 0.95, 1.35].forEach((y, i) => box(10, 0.04, 0.04, mat(i === 1 ? "#28d7ff" : "#b14dff", { glow: true }), null, 0, y, 2.9));
  // stone arches, braziers and a crowd
  const flames = [];
  for (let x = -9; x <= 9; x += 3) {
    box(0.6, 6, 0.6, mat("#211a35"), null, x, 2.6, 7.5);
    box(2.8, 0.45, 0.6, mat("#2b2245"), null, x + 1.5, 4.6, 7.5);
    box(0.08, 2.4, 0.08, mat(x % 2 ? "#7a2cc9" : "#1a8fb5", { glow: true }), null, x, 3.2, 7.15);
  }
  for (const x of [-5.6, 5.6]) {
    tube(1.6, 0.25, 0.45, mat("#3b2d5c"), null, x, 0.8, 1.2);
    tube(0.3, 0.7, 0.35, mat("#57437a", { shine: 0.5 }), null, x, 1.7, 1.2);
    for (let i = 0; i < 3; i++) flames.push(tube(0.6 - i * 0.12, 0, 0.42 - i * 0.1, mat(["#ff4d1c", "#ff9a1f", "#ffe36b"][i], { glow: true }), null, x + (i - 1) * 0.09, 2.1 - i * 0.04, 1.2 - i * 0.03));
  }
  const crowd = [];
  for (let row = 0; row < 3; row++) for (let i = 0; i < 26; i++) {
    const x = -8.5 + i * 0.68 + (row % 2) * 0.3, y = 0.3 + row * 0.55, z = 4.6 + row * 0.8;
    const fan = node(null, x, y, z);
    tube(0.45, 0.22, 0.34, mat(["#2d2147", "#1d2b47", "#3a1d44"][(i + row) % 3]), fan);
    ball(0.22, mat("#4a3a5e"), fan, 0, 0.34, 0);
    crowd.push(fan);
  }

  /* ---------- fighters ---------- */
  function fighter(slot, look) {
    const root = node(null, slot ? 1.5 : -1.5);
    root.rotation.y = slot ? Math.PI : 0;
    const shadow = tube(0.01, 1.3, 1.3, mat("#000000", { alpha: 0.45 }), root, 0, 0.045, 0);
    shadow.scaling.z = 0.6;
    const body = node(root), hips = node(body, 0, 1.02, 0);
    const armor = mat(look.armor, { shine: 0.7 }), dark = mat(look.dark), skin = mat(look.skin), trim = mat(look.trim, { glow: true }), steel = mat("#d8dee9", { shine: 1 }), leather = mat("#3a2418");
    const near = slot ? 1 : -1; // local side that faces the camera

    function limb(parent, z, upper, lower, width, upperMat, lowerMat) {
      const top = node(parent, 0, 0, z);
      ball(width * 1.25, upperMat, top);
      tube(upper, width, width * 0.8, upperMat, top, 0, -upper / 2, 0);
      const joint = node(top, 0, -upper, 0);
      ball(width * 0.95, armor, joint);
      tube(lower, width * 0.82, width * 0.6, lowerMat, joint, 0, -lower / 2, 0);
      return { top, joint, end: node(joint, 0, -lower, 0) };
    }
    const legs = [near, -near].map((side) => {
      const leg = limb(hips, side * 0.17, 0.5, 0.48, 0.25, dark, armor);
      box(0.4, 0.14, 0.22, leather, leg.end, 0.09, 0.02, 0);
      box(0.05, 0.3, 0.16, trim, leg.joint, 0.11, -0.2, 0);
      return leg;
    });
    // pelvis, belt and tabard
    tube(0.22, 0.46, 0.4, dark, hips, 0, 0.02, 0);
    ring(0.46, 0.08, leather, hips, 0, 0.12, 0);
    box(0.06, 0.5, 0.24, mat(look.cloth), hips, 0.2, -0.18, 0);
    const torso = node(hips, 0, 0.12, 0);
    tube(0.34, 0.5, 0.4, dark, torso, 0, 0.17, 0);
    const chest = tube(0.42, 0.62, 0.48, armor, torso, 0, 0.53, 0);
    chest.scaling.x = 0.75;
    box(0.06, 0.2, 0.2, trim, torso, 0.23, 0.55, 0).rotation.x = Math.PI / 4;
    // head, helmet, visor, crest
    const head = node(torso, 0, 0.98, 0);
    tube(0.12, 0.16, 0.18, skin, head, 0, -0.16, 0);
    ball(0.34, skin, head);
    ball(0.39, armor, head, -0.03, 0.05, 0);
    box(0.08, 0.07, 0.27, trim, head, 0.17, 0.02, 0);
    box(0.06, 0.16, 0.2, dark, head, 0.15, -0.09, 0);
    if (look.horns) for (const s of [-1, 1]) { const h = tube(0.34, 0, 0.1, steel, head, -0.02, 0.24, s * 0.17); h.rotation.x = s * 0.6; }
    else for (let i = 0; i < 5; i++) box(0.09, 0.2 - i * 0.02, 0.07, trim, head, 0.1 - i * 0.08, 0.27 - i * 0.015, 0).rotation.z = 0.2 * i;
    // cape
    const cape = node(torso, -0.22, 0.74, 0);
    const cloth = box(0.04, 1.15, 0.6, mat(look.cloth), cape, -0.04, -0.56, 0);
    cloth.scaling.z = 0.95;
    // arms
    const arms = [near, -near].map((side) => {
      const arm = limb(torso, side * 0.4, 0.4, 0.38, 0.2, skin, armor);
      arm.top.position.y = 0.66;
      ball(0.34, armor, arm.top, 0, 0.03, side * 0.02).scaling.y = 0.75;
      ring(0.3, 0.04, trim, arm.top, 0, -0.04, side * 0.02);
      ball(0.15, leather, arm.end);
      return arm;
    });
    // Weapon kits share the same grip so server-selected gear is visible in the arena.
    const hand = node(arms[0].end);
    const kit = { sword: node(hand), axe: node(hand), spear: node(hand) };
    tube(1.15, 0.08, 0.08, leather, kit.axe, 0, -0.4, 0);
    for (const s of [-1, 1]) { tube(0.05, 0.52, 0.52, steel, kit.axe, s * 0.2, -0.86, 0).rotation.x = Math.PI / 2; box(0.03, 0.4, 0.07, trim, kit.axe, s * 0.45, -0.86, 0); }
    tube(0.28, 0.1, 0, steel, kit.axe, 0, -1.12, 0);
    tube(1.9, 0.06, 0.06, leather, kit.spear, 0, -0.5, 0);
    tube(0.45, 0.2, 0, steel, kit.spear, 0, -1.67, 0).scaling.z = 0.3;
    tube(0.2, 0.07, 0.24, mat(look.cloth), kit.spear, 0, -1.36, 0);
    ring(0.14, 0.05, trim, kit.spear, 0, -1.46, 0);
    for (const arm of arms) { tube(0.24, 0, 0.13, steel, arm.top, 0, 0.21, 0); ring(0.19, 0.05, trim, arm.joint, 0, -0.28, 0); }
    box(0.08, 0.13, 0.13, trim, hips, 0.23, 0.12, 0);
    tube(0.26, 0.07, 0.07, leather, kit.sword);
    ball(0.11, trim, kit.sword, 0, 0.16, 0);
    box(0.34, 0.07, 0.12, steel, kit.sword, 0, -0.14, 0);
    box(0.11, 0.95, 0.035, steel, kit.sword, 0, -0.65, 0);
    tube(0.2, 0.11, 0, steel, kit.sword, 0, -1.22, 0).scaling.z = 0.32;
    box(0.025, 0.85, 0.045, trim, kit.sword, 0, -0.62, 0);
    const shield = node(arms[1].end);
    const disc = tube(0.08, 0.72, 0.72, armor, shield, 0.14, 0, 0); disc.rotation.z = Math.PI / 2;
    const rim = ring(0.72, 0.06, trim, shield, 0.17, 0, 0); rim.rotation.z = Math.PI / 2;
    ball(0.18, steel, shield, 0.19, 0, 0).scaling.x = 0.6;
    const equip = (w) => { for (const k in kit) kit[k].setEnabled(k === w); };
    equip(slot ? "spear" : "axe");

    // swipe trail and special shockwave
    const trail = add(MeshBuilder.CreateTorus("trail", { diameter: 2.2, thickness: 0.09, tessellation: 48 }, scene), mat(look.trim, { glow: true, alpha: 0.6 }), root, 0.35, 1.35, near * 0.3);
    trail.rotation.x = Math.PI / 2; trail.scaling.x = 0.8; trail.setEnabled(false);
    const wave = ring(1, 0.08, mat(look.trim, { glow: true, alpha: 0.8 }), root, 0.7, 0.12, 0);
    wave.setEnabled(false);

    return { slot, equip, root, body, hips, torso, cape, legs, arms, hand, shield, trail, wave, current: { ...GUARD }, move: null, x: slot ? 1.5 : -1.5, blocking: false, result: "", walk: 0, moving: 0 };
  }

  const fighters = [
    fighter(0, { armor: "#6d28d9", dark: "#241338", cloth: "#4c0f6b", trim: "#d58bff", skin: "#d9a07a", horns: true }),
    fighter(1, { armor: "#0e7490", dark: "#0c2433", cloth: "#0b3f66", trim: "#4fe6ff", skin: "#b97f5d", horns: false }),
  ];

  const sparks = [];
  function burst(f, color, count) {
    for (let i = 0; i < count; i++) {
      const s = ball(0.09, mat(color, { glow: true }), null, f.root.position.x, 1.5, -0.3);
      sparks.push({ s, v: new Vector3((Math.random() - 0.5) * 5, Math.random() * 4, -Math.random() * 2), life: 0.45 });
    }
  }

  let time = 0, shake = 0, demo = true, nextDemo = 1;
  function play(f, kind) { if (MOVES[kind] && !f.result) f.move = { kind, t: 0 }; }
  function act(slot, kind) { play(fighters[slot], kind); }
  function impact(slot, result) {
    const f = fighters[slot], big = result === "combo" || result === "parry";
    if (result === "block") burst(f, "#ffffff", 6);
    else { play(f, "hit"); burst(f, result === "parry" ? "#7dffb0" : big ? "#ffd166" : "#ff5d7a", big ? 20 : 9); }
    shake = big ? 0.2 : 0.08;
  }

  function animate(f, dt) {
    let target = f.result === "ko" ? KO : f.result === "win" ? WIN : f.blocking ? BLOCK : GUARD;
    let speed = 12;
    if (f.move) {
      const [duration, frames] = MOVES[f.move.kind];
      f.move.t += dt / duration;
      const t = Math.min(1, f.move.t);
      const i = Math.max(1, frames.findIndex(([at]) => at >= t));
      const [t0, a] = frames[i - 1], [t1, b] = frames[i];
      target = blend(a, b, (t - t0) / (t1 - t0 || 1));
      speed = 40;
      const swinging = f.move.kind !== "dodge" && f.move.kind !== "hit" && t > 0.4 && t < 0.75;
      f.trail.setEnabled(swinging);
      f.trail.rotation.z = -t * 2;
      if (f.move.kind === "special" && t > 0.55) {
        f.wave.setEnabled(true);
        const s = 0.5 + (t - 0.55) * 9; f.wave.scaling.set(s, 1, s * 0.6);
      }
      if (f.move.t >= 1) { f.move = null; f.trail.setEnabled(false); f.wave.setEnabled(false); f.current.spin = 0; }
    } else if (f.result === "ko") speed = 5;
    const c = (f.current = blend(f.current, target, Math.min(1, dt * speed)));

    // walk toward the server position
    const before = f.root.position.x;
    f.root.position.x += (f.x - before) * Math.min(1, dt * 14);
    const moved = f.root.position.x - before;
    f.moving += ((Math.abs(moved) > 0.004 ? 1 : 0) - f.moving) * Math.min(1, dt * 10);
    f.walk += moved * 5.5 * (f.slot ? -1 : 1);
    const stride = Math.sin(f.walk) * 0.45 * f.moving, breathe = Math.sin(time * 2.4 + f.slot * 2);
    const still = f.result === "ko" ? 0 : 1;

    f.body.position.x = c.step;
    f.body.position.y = c.fall * 0.28;
    f.body.rotation.z = c.fall * (Math.PI / 2);
    f.body.rotation.y = c.spin;
    f.hips.position.y = c.hip + breathe * 0.012 * still;
    f.torso.rotation.z = c.lean + breathe * 0.015 * still;
    f.cape.rotation.z = -0.12 - f.moving * 0.35 - Math.abs(c.step) * 0.6 + breathe * 0.04;
    const [front, back] = f.legs;
    front.top.rotation.z = c.f + stride; front.joint.rotation.z = c.fk - Math.max(0, -stride) * 0.6;
    back.top.rotation.z = c.b - stride; back.joint.rotation.z = c.bk - Math.max(0, stride) * 0.6;
    const [sword, guard] = f.arms;
    // arm angles are given in world terms, so remove the torso lean
    sword.top.rotation.z = c.sw - c.lean; sword.joint.rotation.z = c.ew;
    guard.top.rotation.z = c.ss - c.lean; guard.joint.rotation.z = c.es;
    f.hand.rotation.z = c.blade - c.sw - c.ew;
    f.shield.rotation.z = -(c.ss + c.es);
  }

  scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(0.05, engine.getDeltaTime() / 1000);
    time += dt;
    // A sparring show while nobody is in a match.
    if (demo && time > nextDemo) {
      const kind = ["light", "light", "heavy", "special", "dodge"][Math.floor(Math.random() * 5)];
      const slot = Math.random() < 0.5 ? 0 : 1;
      act(slot, kind);
      if (kind !== "dodge") fighters[1 - slot].pending = { in: { light: 0.22, heavy: 0.42, special: 0.6 }[kind], big: kind !== "light" };
      nextDemo = time + 1.5;
    }
    for (const f of fighters) {
      if (f.pending && (f.pending.in -= dt) <= 0) {
        const { big } = f.pending; f.pending = null;
        if (f.blocking) burst(f, "#ffffff", 5);
        else { play(f, "hit"); burst(f, big ? "#ffd166" : "#ff5d7a", big ? 14 : 7); }
        shake = big ? 0.14 : 0.06;
      }
      animate(f, dt);
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.life -= dt; p.v.y -= 11 * dt; p.s.position.addInPlace(p.v.scale(dt)); p.s.scaling.setAll(Math.max(0, p.life * 2));
      if (p.life <= 0) { p.s.dispose(); sparks.splice(i, 1); }
    }
    flames.forEach((m, i) => { m.scaling.y = 1 + Math.sin(time * 11 + i * 2) * 0.22; m.rotation.z = Math.sin(time * 7 + i) * 0.12; });
    crowd.forEach((c, i) => { c.position.y = 0.3 + Math.floor(i / 26) * 0.55 + Math.max(0, Math.sin(time * 3 + i * 1.7)) * 0.05; });

    // keep both fighters in frame on narrow and wide screens
    // a fallen fighter lies behind where they stood
    const [a, b] = fighters.map((f) => f.root.position.x + (f.result === "ko" ? (f.slot ? 1.7 : -1.7) : 0));
    const aspect = engine.getRenderWidth() / Math.max(1, engine.getRenderHeight());
    const half = Math.abs(b - a) / 2 + 1.4, distance = Math.max(6, half / (Math.tan(camera.fov / 2) * aspect));
    const mid = (a + b) / 2;
    shake *= Math.pow(0.001, dt);
    camera.position.x += (mid - camera.position.x) * Math.min(1, dt * 5);
    camera.position.y = 2.35 + (Math.random() - 0.5) * shake;
    camera.position.z += (-distance - camera.position.z) * Math.min(1, dt * 4);
    camera.setTarget(new Vector3(camera.position.x + (Math.random() - 0.5) * shake, 1.3, 0));
  });

  engine.runRenderLoop(() => { if (canvas.clientWidth) scene.render(); });
  const resize = () => engine.resize();
  window.addEventListener("resize", resize);

  return {
    engine,
    act,
    impact,
    set(slot, { x, blocking, weapon }) { if (weapon) fighters[slot].equip(weapon); fighters[slot].x = x; fighters[slot].blocking = blocking; },
    /** winnerSlot is 0, 1 or -1 for a draw. */
    end(winnerSlot) { if (winnerSlot < 0) return; fighters.forEach((f) => { f.result = f.slot === winnerSlot ? "win" : "ko"; f.move = null; f.trail.setEnabled(false); f.wave.setEnabled(false); }); },
    /** true: sparring show between matches. false: the server controls the fighters. */
    demo(on) {
      demo = on; nextDemo = time + 1;
      fighters.forEach((f) => { f.result = ""; f.move = null; f.pending = null; f.blocking = false; f.trail.setEnabled(false); f.wave.setEnabled(false); if (on) f.x = f.slot ? 1.5 : -1.5; });
    },
    dispose() { window.removeEventListener("resize", resize); scene.dispose(); engine.dispose(); },
  };
}
