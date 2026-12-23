/** Draws a match from sim.js. It reads the match and never changes the rules. */
import { Engine, Scene, Vector3, Color3, Color4, FreeCamera, HemisphericLight, DirectionalLight, Mesh, MeshBuilder, StandardMaterial, TransformNode, VertexData, VertexBuffer, Matrix, Quaternion } from "@babylonjs/core";
import { SIZE, STEP, N, ISLAND, WEAPONS } from "./sim.js";

const hex = (h) => Color3.FromHexString(h);

export function createView(canvas, match) {
  const { world } = match;
  const engine = new Engine(canvas, true, { antialias: true });
  engine.setHardwareScalingLevel(1 / Math.min(1.5, window.devicePixelRatio || 1));
  const scene = new Scene(engine);
  scene.skipPointerMovePicking = true;
  scene.clearColor = Color4.FromHexString("#7db8ecff");
  scene.fogMode = Scene.FOGMODE_LINEAR; scene.fogStart = 130; scene.fogEnd = 520; scene.fogColor = hex("#a9cdea");
  const camera = new FreeCamera("cam", new Vector3(0, 150, -300), scene);
  camera.minZ = 0.2; camera.maxZ = 900;
  const sky = new HemisphericLight("sky", new Vector3(0, 1, 0), scene); sky.intensity = 0.75; sky.groundColor = hex("#5b5348");
  new DirectionalLight("sun", new Vector3(-0.5, -0.8, 0.35), scene).intensity = 0.7;

  const solid = new StandardMaterial("solid", scene); solid.specularColor = new Color3(0.06, 0.06, 0.06); solid.backFaceCulling = false;
  const glowMat = (color, alpha = 1) => { const m = new StandardMaterial("g" + color + alpha, scene); m.emissiveColor = hex(color); m.disableLighting = true; m.alpha = alpha; m.backFaceCulling = false; return m; };

  /* Every solid object uses vertex colours and one material, so parts can be merged. */
  function paint(mesh, color) {
    const c = hex(color), count = mesh.getTotalVertices(), data = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) data.set([c.r, c.g, c.b, 1], i * 4);
    mesh.setVerticesData(VertexBuffer.ColorKind, data);
    return mesh;
  }
  function at(mesh, x, y, z, rx = 0, ry = 0, rz = 0) { mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); return mesh; }
  const box = (w, h, d, color, ...p) => at(paint(MeshBuilder.CreateBox("b", { width: w, height: h, depth: d }, scene), color), ...p);
  const cyl = (h, top, bottom, color, sides, ...p) => at(paint(MeshBuilder.CreateCylinder("c", { height: h, diameterTop: top, diameterBottom: bottom, tessellation: sides }, scene), color), ...p);
  const ball = (d, color, ...p) => at(paint(MeshBuilder.CreateSphere("s", { diameter: d, segments: 6 }, scene), color), ...p);
  function merge(parts, parent) {
    const mesh = Mesh.MergeMeshes(parts, true, true);
    mesh.material = solid; mesh.isPickable = false; if (parent) mesh.parent = parent;
    return mesh;
  }

  /* ---------- ground and sea ---------- */
  {
    const positions = [], colors = [], normals = [], indices = [];
    const v = (i, j) => { const x = i * STEP - SIZE / 2, z = j * STEP - SIZE / 2; return new Vector3(x, world.height(Math.min(x, SIZE / 2 - 0.01), Math.min(z, SIZE / 2 - 0.01)), z); };
    const tri = (a, b, c) => {
      let n = Vector3.Cross(b.subtract(a), c.subtract(a)).normalize(); if (n.y < 0) n = n.scale(-1);
      const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3, shade = 0.92 + 0.16 * Math.abs(Math.sin(x * 12.9 + z * 78.2));
      const col = hex(y < 0.7 ? "#d9c58c" : y > 26 ? "#e8ecef" : y > 9 || n.y < 0.82 ? "#8d8a86" : world.roadDist(x, z) < 3.6 ? "#a98255" : y > 5 ? "#5d8f3c" : "#72a843");
      for (const p of [a, b, c]) { indices.push(indices.length); positions.push(p.x, p.y, p.z); normals.push(n.x, n.y, n.z); colors.push(col.r * shade, col.g * shade, col.b * shade, 1); }
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { tri(v(i, j), v(i + 1, j), v(i, j + 1)); tri(v(i + 1, j), v(i + 1, j + 1), v(i, j + 1)); }
    const ground = new Mesh("ground", scene), data = new VertexData();
    Object.assign(data, { positions, colors, normals, indices }); data.applyToMesh(ground);
    ground.material = solid; ground.freezeWorldMatrix();
    const sea = MeshBuilder.CreateGround("sea", { width: 2600, height: 2600 }, scene);
    const water = new StandardMaterial("water", scene); water.diffuseColor = hex("#1d6fae"); water.emissiveColor = hex("#0b2e4d"); water.alpha = 0.9; sea.material = water;
  }

  /* ---------- trees, rocks, houses, clouds ---------- */
  function scatter(mesh, list, sink = 0) {
    const data = new Float32Array(list.length * 16);
    list.forEach((o, i) => Matrix.Compose(new Vector3(o.s, o.s, o.s), Quaternion.FromEulerAngles(0, i * 2.4, 0), new Vector3(o.x, o.y - sink, o.z)).copyToArray(data, i * 16));
    mesh.thinInstanceSetBuffer("matrix", data, 16, true);
  }
  const pine = merge([cyl(1.6, 0.35, 0.55, "#6b4226", 6, 0, 0.8, 0), cyl(2.2, 0, 2.8, "#2f6b32", 7, 0, 2.4, 0), cyl(1.9, 0, 2.2, "#3a7d3a", 7, 0, 3.4, 0), cyl(1.5, 0, 1.5, "#4a9143", 7, 0, 4.3, 0)]);
  const oak = merge([cyl(2.4, 0.3, 0.55, "#7a4b2a", 6, 0, 1.2, 0), ball(2.5, "#4f9a35", 0, 3.1, 0), ball(1.7, "#5fae3f", 0.9, 2.6, 0.3), ball(1.6, "#447f2e", -0.8, 2.8, -0.4)]);
  scatter(pine, world.trees.filter((t) => !t.kind)); scatter(oak, world.trees.filter((t) => t.kind));
  const rock = merge([ball(1.7, "#8b8f93", 0, 0.35, 0), ball(1.1, "#73777b", 0.5, 0.2, 0.3)]);
  scatter(rock, world.rocks);

  const roofs = [], walls = [];
  for (const h of world.houses) {
    const wallColor = ["#e8dcc2", "#cfd8e3", "#d9b9a0", "#c9d6b8"][h.color], roofColor = ["#b8402f", "#3b5b8c", "#6d4a34", "#2f6b57"][h.color];
    walls.push(box(h.w, 0.12, h.d, "#8a6f52", h.x, h.y + 0.04, h.z));
    const r = Math.hypot(h.w, h.d) + 0.8;
    const roof = merge([cyl(2.2, 0, r, roofColor, 4, h.x, h.y + h.h + 1.1, h.z, 0, Math.PI / 4)]);
    roof.scaling.set(h.w / ((h.w + h.d) / 2), 1, h.d / ((h.w + h.d) / 2));
    roofs.push({ h, mesh: roof });
  }
  for (const w of world.walls) {
    const x = (w.x0 + w.x1) / 2, z = (w.z0 + w.z1) / 2, sx = w.x1 - w.x0, sz = w.z1 - w.z0, h = w.y1 - w.y0;
    const house = world.houses.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
    walls.push(box(sx, h, sz, ["#e8dcc2", "#cfd8e3", "#d9b9a0", "#c9d6b8"][house.color], x, w.y0 + h / 2, z));
    if (Math.max(sx, sz) > 2.4) walls.push(box(sx > sz ? 1.2 : sx + 0.04, 1, sx > sz ? sz + 0.04 : 1.2, "#35506b", x, house.y + 1.8, z));
  }
  merge(walls);
  const clouds = [];
  for (let i = 0; i < 40; i++) { const x = Math.sin(i * 7.3) * 460, z = Math.cos(i * 3.1) * 460, y = 150 + (i % 5) * 9; clouds.push(ball(26, "#ffffff", x, y, z), ball(18, "#f4f8ff", x + 14, y - 2, z + 5), ball(16, "#eef4ff", x - 13, y - 3, z - 4)); }
  clouds.forEach((c) => (c.scaling.y = 0.45));
  const cloudMesh = merge(clouds); cloudMesh.applyFog = false;

  /* ---------- guns, loot ---------- */
  const gunParts = {
    pistol: () => [box(0.07, 0.11, 0.3, "#2b2f36", 0, 0, 0.1), box(0.06, 0.16, 0.08, "#161a20", 0, -0.11, 0, 0.25)],
    smg: () => [box(0.09, 0.14, 0.42, "#30343b", 0, 0, 0.14), box(0.05, 0.24, 0.08, "#15181d", 0, -0.17, 0.2), box(0.04, 0.04, 0.2, "#777f8a", 0, 0.02, 0.44)],
    rifle: () => [box(0.09, 0.13, 0.6, "#3c4046", 0, 0, 0.2), box(0.07, 0.11, 0.28, "#7a5230", 0, -0.02, -0.2), box(0.05, 0.26, 0.11, "#191c21", 0, -0.18, 0.22, -0.3), box(0.035, 0.035, 0.34, "#111418", 0, 0.02, 0.66)],
    shotgun: () => [box(0.08, 0.08, 0.75, "#24272c", 0, 0.03, 0.32), box(0.1, 0.08, 0.26, "#8a5a32", 0, -0.05, 0.4), box(0.08, 0.14, 0.32, "#8a5a32", 0, -0.04, -0.2)],
    sniper: () => [box(0.09, 0.12, 0.55, "#2f4a35", 0, 0, 0.15), box(0.08, 0.13, 0.3, "#263d2c", 0, -0.02, -0.24), box(0.035, 0.035, 0.7, "#111418", 0, 0.02, 0.76), cyl(0.3, 0.09, 0.09, "#0d0f12", 8, 0, 0.14, 0.14, Math.PI / 2)],
  };
  const hide = (mesh) => { mesh.setEnabled(false); return mesh; };
  const guns = Object.fromEntries(Object.entries(gunParts).map(([k, f]) => [k, hide(merge(f()))]));
  const lootMesh = {
    ...Object.fromEntries(Object.entries(gunParts).map(([k, f]) => { const m = merge(f()); m.scaling.setAll(1.1); m.bakeCurrentTransformIntoVertices(); return [k, m]; })),
    ammo: merge([box(0.45, 0.25, 0.3, "#c99a2e", 0, 0, 0), box(0.47, 0.07, 0.32, "#3d3320", 0, 0.05, 0)]),
    medkit: merge([box(0.5, 0.32, 0.38, "#f2f2f2", 0, 0, 0), box(0.3, 0.02, 0.09, "#e02b3a", 0, 0.17, 0), box(0.09, 0.02, 0.3, "#e02b3a", 0, 0.172, 0)]),
    armor: merge([box(0.5, 0.55, 0.22, "#2e5fb8", 0, 0, 0), box(0.14, 0.2, 0.24, "#1d3f80", -0.2, 0.34, 0), box(0.14, 0.2, 0.24, "#1d3f80", 0.2, 0.34, 0)]),
  };
  Object.values(lootMesh).forEach((m) => (m.isVisible = false));
  const disc = MeshBuilder.CreateDisc("disc", { radius: 0.55, tessellation: 16 }, scene);
  disc.material = glowMat("#ffe27a", 0.4); disc.isVisible = false;
  const lootNodes = new Map();

  /* ---------- characters ---------- */
  const shirts = ["#2d3138", "#8c2f39", "#2f5d8a", "#4f6b35", "#7a4d8c", "#a86a2a", "#2f7a74"];
  function character(a) {
    const root = new TransformNode("actor", scene), body = new TransformNode("body", scene); body.parent = root;
    const shirt = a.id ? shirts[a.id % shirts.length] : "#7b2fd0", skin = ["#e0ac7e", "#b57a52", "#8a5a3b"][a.id % 3], pants = a.id ? ["#4a4f3a", "#2f3648", "#54483a"][a.id % 3] : "#232837", hair = ["#1d1410", "#4a2c17", "#111111"][a.id % 3];
    const hips = new TransformNode("hips", scene); hips.parent = body; hips.position.y = 0.95;
    const torso = new TransformNode("torso", scene); torso.parent = hips;
    merge([cyl(0.55, 0.52, 0.36, shirt, 10, 0, 0.33, 0), box(0.4, 0.34, 0.3, "#1f242c", 0, 0.36, 0.01), box(0.34, 0.4, 0.18, "#5a4a2e", 0, 0.34, -0.22), box(0.38, 0.09, 0.27, "#141414", 0, 0.05, 0),
      cyl(0.1, 0.13, 0.14, skin, 8, 0, 0.64, 0), ball(0.31, skin, 0, 0.8, 0), ball(0.34, hair, 0, 0.86, -0.035), box(0.05, 0.03, 0.02, "#1a1a1a", -0.065, 0.8, 0.152), box(0.05, 0.03, 0.02, "#1a1a1a", 0.065, 0.8, 0.152)], torso);
    const legs = [-1, 1].map((s) => {
      const hip = new TransformNode("hip", scene); hip.parent = hips; hip.position.x = s * 0.13;
      merge([cyl(0.46, 0.21, 0.16, pants, 8, 0, -0.23, 0), ball(0.17, pants, 0, -0.46, 0)], hip);
      const knee = new TransformNode("knee", scene); knee.parent = hip; knee.position.y = -0.46;
      merge([cyl(0.44, 0.16, 0.12, pants, 8, 0, -0.22, 0), box(0.17, 0.13, 0.3, "#1c1712", 0, -0.45, 0.05)], knee);
      return { hip, knee };
    });
    const arms = [-1, 1].map((s) => {
      const shoulder = new TransformNode("shoulder", scene); shoulder.parent = torso; shoulder.position.set(s * 0.3, 0.52, 0);
      merge([ball(0.19, shirt, 0, 0, 0), cyl(0.3, 0.15, 0.12, shirt, 8, 0, -0.15, 0), ball(0.12, skin, 0, -0.3, 0)], shoulder);
      const elbow = new TransformNode("elbow", scene); elbow.parent = shoulder; elbow.position.y = -0.3;
      merge([cyl(0.28, 0.11, 0.09, skin, 8, 0, -0.14, 0), ball(0.11, "#22252b", 0, -0.3, 0)], elbow);
      return { shoulder, elbow };
    });
    const grip = new TransformNode("grip", scene); grip.parent = torso; grip.position.set(0.3, 0.38, 0.4);
    const colors = ["#2f8fd6", "#20242b", "#e0473a", "#e9c84a"], canopy = [];
    for (let i = 0; i < 8; i++) { const t = (i - 3.5) / 3.5; canopy.push(box(0.62, 0.12, 1.7, colors[[0, 3, 0, 1, 1, 2, 3, 2][i]], t * 2.2, 4.3 - t * t * 0.9, 0, 0, 0, -t * 0.5)); if (i % 2) canopy.push(box(0.025, 3.2, 0.025, "#222222", t * 1.15, 2.75, 0, 0, 0, -t * 0.66)); }
    const chute = merge(canopy, root); chute.setEnabled(false);
    return { root, body, hips, torso, legs, arms, grip, chute, gun: null, gunType: "", walk: 0, px: a.x, pz: a.z, punch: 0, shot: 0 };
  }
  const people = match.actors.map(character);

  function animateActor(a, p, dt) {
    const visible = a.state !== "plane" && a.state !== "car" && Math.hypot(a.x - camera.position.x, a.z - camera.position.z) < 190;
    p.root.setEnabled(visible);
    if (!visible) return;
    p.root.position.set(a.x, a.y, a.z); p.root.rotation.y = a.yaw;
    const moved = Math.hypot(a.x - p.px, a.z - p.pz) / Math.max(dt, 0.001); p.px = a.x; p.pz = a.z;
    p.chute.setEnabled(a.state === "chute");
    const held = a.weapons[a.slot]?.type || "";
    if (held !== p.gunType) { p.gun?.dispose(); p.gun = null; p.gunType = held; if (held) { p.gun = guns[held].clone("held"); p.gun.parent = p.grip; p.gun.setEnabled(true); } }
    p.punch = Math.max(0, p.punch - dt); p.shot = Math.max(0, p.shot - dt);
    const [l, r] = p.legs, [la, ra] = p.arms;
    let lean = 0, hipY = 0.95, legL = 0, legR = 0, kneeL = 0, kneeR = 0;
    p.body.rotation.set(0, 0, 0); p.body.position.set(0, 0, 0);
    if (a.state === "dead") {
      p.body.rotation.x = -Math.PI / 2; p.body.position.y = 0.22;
      la.shoulder.rotation.set(0, 0, -1.2); ra.shoulder.rotation.set(0, 0, 1.2); la.elbow.rotation.x = ra.elbow.rotation.x = 0;
    } else if (a.state === "fall") {
      p.body.rotation.x = 1.25; p.body.position.y = 0.6;
      la.shoulder.rotation.set(-0.3, 0, -1.9); ra.shoulder.rotation.set(-0.3, 0, 1.9); la.elbow.rotation.x = ra.elbow.rotation.x = -0.6;
      legL = legR = 0.15; kneeL = kneeR = 0.7;
    } else if (a.state === "chute") {
      la.shoulder.rotation.set(-2.8, 0, -0.35); ra.shoulder.rotation.set(-2.8, 0, 0.35); la.elbow.rotation.x = ra.elbow.rotation.x = -0.2;
      legL = 0.12; legR = -0.08; kneeL = kneeR = 0.25;
    } else {
      p.walk += Math.min(moved, 9) * dt * 1.9;
      const amount = Math.min(1, moved / 5), s = Math.sin(p.walk * 1.6);
      legL = -s * 0.8 * amount; legR = s * 0.8 * amount; kneeL = Math.max(0, Math.sin(p.walk * 1.6 + 1.4)) * 1.2 * amount; kneeR = Math.max(0, -Math.sin(p.walk * 1.6 + 1.4)) * 1.2 * amount;
      lean = moved > 6 ? 0.25 : 0.05 * amount;
      hipY = 0.95 + Math.abs(Math.cos(p.walk * 1.6)) * 0.05 * amount;
      if (a.crouch) { hipY = 0.58; legL -= 1.05; legR -= 0.35; kneeL += 1.5; kneeR += 1.55; lean = 0.3; }
      if (a.vy) { legL = -0.7; legR = 0.2; kneeL = 1.1; kneeR = 0.9; }
      const aim = a.id === 0 ? -(a.pitch || 0) : 0;
      if (held) {
        // both hands on the weapon
        const kick = p.shot > 0 ? 0.08 : 0;
        ra.shoulder.rotation.set(-0.75 + aim * 0.6, -0.1, 0.05); ra.elbow.rotation.x = -0.85;
        la.shoulder.rotation.set(-1.3 + aim * 0.6, 0.7, -0.05); la.elbow.rotation.x = -0.25;
        p.grip.rotation.x = aim - kick; p.grip.position.z = 0.42 - kick;
        if (a.reloading > 0) { la.shoulder.rotation.x = -0.5 + Math.sin(a.reloading * 14) * 0.25; la.elbow.rotation.x = -1.4; p.grip.rotation.x = 0.45; }
      } else {
        const swing = s * 0.7 * amount, hit = p.punch > 0 ? 1 : 0;
        la.shoulder.rotation.set(swing, 0, -0.1); ra.shoulder.rotation.set(hit ? -1.55 : -swing, 0, 0.1);
        la.elbow.rotation.x = -0.35; ra.elbow.rotation.x = hit ? -0.05 : -0.35;
      }
      if (a.healing > 0) { la.shoulder.rotation.set(-0.7, 0.6, 0); ra.shoulder.rotation.set(-0.7, -0.6, 0); la.elbow.rotation.x = ra.elbow.rotation.x = -1.5; }
    }
    p.hips.position.y = hipY; p.torso.rotation.x = lean;
    l.hip.rotation.x = legL; r.hip.rotation.x = legR; l.knee.rotation.x = kneeL; r.knee.rotation.x = kneeR;
  }

  /* ---------- vehicles and plane ---------- */
  function vehicleMesh(v) {
    const root = new TransformNode("car", scene), color = ["#e8622c", "#2867c4", "#667a3a"][["buggy", "car", "truck"].indexOf(v.type)];
    let parts, wheelAt, size = 0.75;
    if (v.type === "buggy") {
      parts = [box(1.5, 0.3, 2.9, "#2a2d33", 0, 0.65, 0), box(1.3, 0.35, 0.9, color, 0, 0.95, 1.05), box(0.5, 0.6, 0.15, "#22252b", -0.35, 1.15, -0.45), box(0.5, 0.6, 0.15, "#22252b", 0.35, 1.15, -0.45), ball(0.22, "#fff2a8", -0.45, 1.05, 1.52), ball(0.22, "#fff2a8", 0.45, 1.05, 1.52)];
      for (const x of [-0.7, 0.7]) parts.push(box(0.1, 1.2, 0.1, color, x, 1.45, -0.7), box(0.1, 1.1, 0.1, color, x, 1.45, 0.55, -0.35), box(0.1, 0.1, 1.25, color, x, 2, -0.15));
      parts.push(box(1.5, 0.1, 0.1, color, 0, 2, 0.4), box(1.5, 0.1, 0.1, color, 0, 2, -0.7)); wheelAt = [[0.95, 1.05], [0.95, -1.05]];
    } else if (v.type === "car") {
      parts = [box(1.9, 0.6, 3.9, color, 0, 0.8, 0), box(1.75, 0.65, 1.9, color, 0, 1.42, -0.3), box(1.78, 0.45, 1.6, "#1a2a3c", 0, 1.45, -0.3), box(1.6, 0.45, 1.93, "#1a2a3c", 0, 1.45, -0.3), box(1.5, 0.2, 0.08, "#20242b", 0, 0.8, 1.97), box(0.35, 0.18, 0.08, "#fff2a8", -0.65, 0.95, 1.97), box(0.35, 0.18, 0.08, "#fff2a8", 0.65, 0.95, 1.97), box(0.35, 0.18, 0.08, "#d92b2b", -0.65, 0.95, -1.97), box(0.35, 0.18, 0.08, "#d92b2b", 0.65, 0.95, -1.97)];
      wheelAt = [[0.98, 1.3], [0.98, -1.3]];
    } else {
      parts = [box(2.4, 0.4, 5.4, "#30343b", 0, 1.05, 0), box(2.35, 1.6, 1.8, color, 0, 2, 1.7), box(2.1, 0.7, 0.08, "#1a2a3c", 0, 2.35, 2.62), box(2.4, 0.15, 3.2, "#7a5a36", 0, 1.35, -1.05), box(0.12, 0.9, 3.2, color, -1.15, 1.8, -1.05), box(0.12, 0.9, 3.2, color, 1.15, 1.8, -1.05), box(2.4, 0.9, 0.12, color, 0, 1.8, -2.65), box(0.45, 0.25, 0.08, "#fff2a8", -0.8, 1.35, 2.63), box(0.45, 0.25, 0.08, "#fff2a8", 0.8, 1.35, 2.63)];
      wheelAt = [[1.25, 1.9], [1.25, -0.6], [1.25, -2]]; size = 1.15;
    }
    merge(parts, root);
    const wheels = [];
    for (const [x, z] of wheelAt) for (const s of [-1, 1]) {
      const wheel = merge([cyl(0.42, size, size, "#17181b", 12, 0, 0, 0, 0, 0, Math.PI / 2), cyl(0.45, size * 0.45, size * 0.45, "#9aa3ad", 8, 0, 0, 0, 0, 0, Math.PI / 2), box(0.47, size * 0.7, 0.08, "#9aa3ad", 0, 0, 0)], root);
      wheel.position.set(s * x, size / 2, z); wheels.push(wheel);
    }
    return { root, wheels, size, burnt: false };
  }
  const cars = match.vehicles.map(vehicleMesh);
  const planeMesh = merge([cyl(16, 2.4, 2.4, "#55603f", 10, 0, 0, 0, Math.PI / 2), cyl(3, 0, 2.4, "#454e33", 10, 0, 0, 9.5, Math.PI / 2), cyl(5, 2.4, 0.8, "#55603f", 10, 0, 0, -10.5, Math.PI / 2), box(28, 0.35, 3.4, "#4b5537", 0, 0.9, 1), box(10, 0.3, 2, "#4b5537", 0, 0.5, -11.5), box(0.35, 4.5, 2.4, "#4b5537", 0, 2.6, -11.5),
    ...[-9, -4.5, 4.5, 9].flatMap((x) => [cyl(2.6, 0.9, 1.1, "#2e3324", 8, x, 0.4, 2.2, Math.PI / 2), box(0.15, 3, 0.1, "#111111", x, 0.4, 3.6)])]);

  /* ---------- zone wall and effects ---------- */
  const zoneWall = MeshBuilder.CreateCylinder("zone", { height: 90, diameter: 2, tessellation: 72, cap: Mesh.NO_CAP }, scene);
  zoneWall.material = glowMat("#3d7bff", 0.22); zoneWall.applyFog = false;
  const effects = [], tracerMat = glowMat("#ffe9a0"), flashMat = glowMat("#ffb52e"), bloodMat = glowMat("#ff4a5e"), dustMat = glowMat("#d8c49a", 0.8);
  function puff(pos, mat, size, life, grow = 0, velocity = null) {
    const m = MeshBuilder.CreateSphere("fx", { diameter: size, segments: 4 }, scene); m.material = mat; m.position.copyFrom(pos);
    effects.push({ m, life, grow, velocity });
  }
  function event(e) {
    if (e.type === "punch") people[e.by].punch = 0.25;
    if (e.type === "shot") {
      const p = people[e.by]; p.shot = 0.08;
      const from = new Vector3(e.from.x, e.from.y - 0.15, e.from.z), to = new Vector3(e.to.x, e.to.y, e.to.z), dir = to.subtract(from), len = dir.length();
      if (Vector3.Distance(from, camera.position) > 180) return;
      dir.normalize();
      const muzzle = from.add(dir.scale(Math.min(1, len)));
      puff(muzzle, flashMat, 0.28, 0.05);
      if (len > 2) { const t = MeshBuilder.CreateBox("tracer", { width: 0.035, height: 0.035, depth: len - 1 }, scene); t.material = tracerMat; t.position = muzzle.add(to).scale(0.5); t.lookAt(to); effects.push({ m: t, life: 0.06 }); }
      if (e.hit) for (let i = 0; i < (e.hit === "body" ? 4 : 2); i++) puff(to, e.hit === "body" ? bloodMat : dustMat, 0.12, 0.3, 0, new Vector3(Math.random() - 0.5, Math.random(), Math.random() - 0.5).scale(3));
    }
    if (e.type === "explode") { const at = new Vector3(e.x, e.y, e.z); puff(at, flashMat, 2, 0.45, 16); for (let i = 0; i < 18; i++) puff(at, i % 2 ? flashMat : dustMat, 0.6, 0.9, 0, new Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).scale(16)); }
  }

  /* ---------- camera and frame ---------- */
  let distance = 4.2, fov = 0.95;
  const view = { yaw: 0, pitch: 0, zoom: false, shake: 0 };
  /** Third person camera. Returns the point the crosshair rays start from. */
  function placeCamera(dt) {
    const me = match.actors[0];
    const spectate = me.state === "dead" ? match.actors.find((a) => a.id === me.hurtBy && a.state !== "dead") : null;
    const a = spectate || me, spec = WEAPONS[a.weapons[a.slot]?.type];
    const zoomed = view.zoom && spec && a.state === "ground";
    const dir = new Vector3(Math.sin(view.yaw) * Math.cos(view.pitch), Math.sin(view.pitch), Math.cos(view.yaw) * Math.cos(view.pitch));
    const height = a.state === "car" ? 2.6 : a.state === "plane" ? 5 : a.crouch ? 1.35 : 1.75;
    const side = a.state === "ground" ? (zoomed ? 0.4 : 0.65) : 0;
    const pivot = new Vector3(a.x + Math.cos(view.yaw) * side, a.y + height, a.z - Math.sin(view.yaw) * side);
    const want = zoomed ? (spec.scope ? 0 : 1.8) : a.state === "plane" ? 34 : a.state === "car" ? 8.5 : a.state === "ground" ? 4.2 : 10;
    distance += (want - distance) * Math.min(1, dt * 10);
    fov += ((zoomed ? 0.95 * spec.zoom : a.state === "car" ? 1.05 : 0.95) - fov) * Math.min(1, dt * 10);
    const clear = world.raycast(pivot, dir.scale(-1), distance + 0.4);
    const back = Math.max(0, Math.min(distance, clear - 0.4));
    camera.position.copyFrom(pivot.subtract(dir.scale(back)));
    camera.position.y = Math.max(camera.position.y, world.height(camera.position.x, camera.position.z) + 0.3, 0.6);
    view.shake *= Math.pow(0.002, dt);
    camera.setTarget(camera.position.add(dir).add(new Vector3((Math.random() - 0.5) * view.shake, (Math.random() - 0.5) * view.shake, 0)));
    camera.fov = fov;
    if (zoomed && spec.scope) people[a.id].root.setEnabled(false);
    return { pivot, dir };
  }

  let ray = { pivot: new Vector3(), dir: new Vector3(0, 0, 1) };
  /** Direction from the player's eye to whatever is under the crosshair. */
  function aim(assist) {
    const me = match.actors[0], from = match.eye(me), o = ray.pivot, d = ray.dir;
    let best = world.raycast(o, d, 350), locked = null, closest = assist;
    for (const t of match.actors) {
      if (t === me || (t.state !== "ground" && t.state !== "chute" && t.state !== "fall")) continue;
      const to = new Vector3(t.x - o.x, t.y + (t.crouch ? 0.8 : 1.15) - o.y, t.z - o.z), len = to.length(), along = Vector3.Dot(to, d);
      if (along <= 0) continue;
      const off = to.subtract(d.scale(along)).length();
      if (off < 0.5 && along < best) best = along;
      // gentle aim assist for touch screens
      const angle = Math.acos(Math.min(1, along / len));
      if (angle < closest && len < 120 && world.raycast(o, to.scale(1 / len), len) >= len - 0.5) { closest = angle; locked = t; }
    }
    const target = locked ? new Vector3(locked.x, locked.y + (locked.crouch ? 0.8 : 1.15), locked.z) : o.add(d.scale(best));
    const v = target.subtract(new Vector3(from.x, from.y, from.z)).normalize();
    return { x: v.x, y: v.y, z: v.z };
  }

  let time = 0;
  function frame(dt) {
    time += dt;
    const me = match.actors[0];
    me.pitch = view.pitch;
    match.actors.forEach((a, i) => animateActor(a, people[i], dt));
    ray = placeCamera(dt);
    match.vehicles.forEach((v, i) => {
      const c = cars[i];
      c.root.position.set(v.x, v.y, v.z);
      const front = world.height(v.x + Math.sin(v.yaw) * 1.6, v.z + Math.cos(v.yaw) * 1.6), rear = world.height(v.x - Math.sin(v.yaw) * 1.6, v.z - Math.cos(v.yaw) * 1.6);
      c.root.rotation.set(-Math.atan2(front - rear, 3.2), v.yaw, 0);
      c.wheels.forEach((w) => (w.rotation.x += (v.speed * dt) / (c.size / 2)));
      if (v.dead && !c.burnt) { c.burnt = true; c.root.getChildMeshes().forEach((m) => paint(m, "#1c1a19")); }
    });
    const pl = match.plane;
    planeMesh.position.set(pl.x + pl.dx * pl.speed * pl.t, pl.y + 3, pl.z + pl.dz * pl.speed * pl.t);
    planeMesh.rotation.y = Math.atan2(pl.dx, pl.dz);
    planeMesh.setEnabled(pl.t < 24);

    const live = new Set();
    for (const l of match.loot) {
      if (Math.hypot(l.x - camera.position.x, l.z - camera.position.z) > 70) continue;
      live.add(l.id);
      let node = lootNodes.get(l.id);
      if (!node) {
        const item = lootMesh[l.kind === "weapon" ? l.type : l.kind].createInstance("loot"), ring = disc.createInstance("ring");
        ring.position.set(l.x, l.y + 0.06, l.z); ring.rotation.x = Math.PI / 2;
        lootNodes.set(l.id, (node = { item, ring }));
      }
      node.item.position.set(l.x, l.y + 0.55 + Math.sin(time * 3 + l.id) * 0.08, l.z); node.item.rotation.y = time * 1.5 + l.id;
    }
    for (const [id, node] of lootNodes) if (!live.has(id)) { node.item.dispose(); node.ring.dispose(); lootNodes.delete(id); }
    for (const r of roofs) r.mesh.setEnabled(!(Math.abs(me.x - r.h.x) < r.h.w / 2 && Math.abs(me.z - r.h.z) < r.h.d / 2));
    const z = match.zone;
    zoneWall.position.set(z.x, 20, z.z); zoneWall.scaling.set(Math.max(0.1, z.r), 1, Math.max(0.1, z.r));
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i];
      e.life -= dt;
      if (e.velocity) { e.velocity.y -= 9 * dt; e.m.position.addInPlace(e.velocity.scale(dt)); }
      if (e.grow) e.m.scaling.addInPlaceFromFloats(e.grow * dt, e.grow * dt, e.grow * dt);
      if (e.life <= 0) { e.m.dispose(); effects.splice(i, 1); }
    }
    scene.render();
  }
  const resize = () => engine.resize();
  window.addEventListener("resize", resize);
  return { engine, view, frame, event, aim, dispose() { window.removeEventListener("resize", resize); engine.stopRenderLoop(); scene.dispose(); engine.dispose(); } };
}
