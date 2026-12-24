/** Draws a match from sim.js. It reads the match and never changes the rules. */
import { Engine, Scene, Vector3, Color3, Color4, FreeCamera, HemisphericLight, DirectionalLight, Mesh, MeshBuilder, StandardMaterial, VertexData, Matrix, Quaternion, DynamicTexture, ShadowGenerator } from "@babylonjs/core";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { SIZE, STEP, N, CARS, WEAPONS } from "../../server/src/royale/sim.js";
import { createKit, SKINS } from "./models.js";

const hex = (h) => Color3.FromHexString(h);

export function createView(canvas, match, { skin = 0, high = true } = {}) {
  const { world } = match;
  const meId = match.me ?? 0, myTeam = match.actors[meId].team;
  const mate = (a) => a.id !== meId && a.team === myTeam;
  const engine = new Engine(canvas, true, { antialias: true });
  engine.setHardwareScalingLevel(1 / Math.min(high ? 2 : 1, window.devicePixelRatio || 1));
  const scene = new Scene(engine);
  scene.skipPointerMovePicking = true;
  scene.clearColor = Color4.FromHexString("#7db8ecff");
  scene.fogMode = Scene.FOGMODE_LINEAR; scene.fogStart = 130; scene.fogEnd = 520; scene.fogColor = hex("#a9cdea");
  const camera = new FreeCamera("cam", new Vector3(0, 150, -300), scene);
  camera.minZ = 0.2; camera.maxZ = 900;
  const sky = new HemisphericLight("sky", new Vector3(0, 1, 0), scene); sky.intensity = 0.72; sky.diffuse = hex("#eaf3ff"); sky.groundColor = hex("#6a5d48");
  const sun = new DirectionalLight("sun", new Vector3(-0.5, -0.75, 0.42), scene); sun.intensity = 0.95; sun.diffuse = hex("#fff0d2");
  scene.imageProcessingConfiguration.contrast = 1.18; scene.imageProcessingConfiguration.exposure = 1.04;

  const glowMat = (color, alpha = 1) => { const m = new StandardMaterial("g" + color + alpha, scene); m.emissiveColor = hex(color); m.disableLighting = true; m.alpha = alpha; m.backFaceCulling = false; return m; };
  const kit = createKit(scene), { solid, paint, box, cyl, ball, merge, node } = kit;
  let shadows = null;
  if (high) {
    shadows = new ShadowGenerator(1024, sun); shadows.usePercentageCloserFiltering = true; shadows.bias = 0.004; shadows.normalBias = 0.02; shadows.darkness = 0.35;
    sun.autoUpdateExtends = false; sun.orthoLeft = sun.orthoBottom = -32; sun.orthoRight = sun.orthoTop = 32; sun.shadowMinZ = 1; sun.shadowMaxZ = 200;
  }
  const casts = (mesh) => shadows?.addShadowCaster(mesh, true);

  /* a gradient sky with a sun that follows the camera */
  const dome = MeshBuilder.CreateSphere("sky", { diameter: 1500, segments: 16, sideOrientation: Mesh.BACKSIDE }, scene);
  {
    const pos = dome.getVerticesData("position"), colors = [], top = hex("#2f72d6"), mid = hex("#86c1f0"), low = hex("#e8e6d8");
    for (let i = 0; i < pos.length; i += 3) { const t = Math.max(0, pos[i + 1] / 750); const c = t < 0.18 ? Color3.Lerp(low, mid, t / 0.18) : Color3.Lerp(mid, top, Math.min(1, (t - 0.18) / 0.6)); colors.push(c.r, c.g, c.b, 1); }
    dome.setVerticesData("color", colors);
    const m = new StandardMaterial("skym", scene); m.disableLighting = true; m.emissiveColor = Color3.White(); dome.material = m; dome.applyFog = false; dome.infiniteDistance = true; dome.isPickable = false;
  }
  const sunDisc = MeshBuilder.CreateDisc("sundisc", { radius: 26, tessellation: 32 }, scene); sunDisc.material = glowMat("#fff6cf"); sunDisc.applyFog = false;
  sunDisc.position = sun.direction.normalizeToNew().scale(-600); sunDisc.billboardMode = Mesh.BILLBOARDMODE_ALL; sunDisc.infiniteDistance = true;
  scene.fogColor = hex("#bcd6ea");

  /* speckled textures so surfaces are not flat colour */
  function speckle(name, base, spread, size = 256) {
    const tex = new DynamicTexture(name, size, scene, true), g = tex.getContext();
    const img = g.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const x = i % size, y = (i / size) | 0;
      const v = base + (Math.random() - 0.5) * spread + Math.sin(x * 0.19) * Math.sin(y * 0.23) * spread * 0.25;
      img.data.set([v, v, v, 255], i * 4);
    }
    g.putImageData(img, 0, 0); tex.update(); tex.anisotropicFilteringLevel = 8;
    return tex;
  }

  /* ---------- ground, roads and sea ---------- */
  let seaTexture;
  {
    const positions = [], colors = [], normals = [], indices = [], uvs = [];
    const shade = new Map();
    for (const t of world.trees) for (let dx = -4; dx <= 4; dx += 4) for (let dz = -4; dz <= 4; dz += 4) { const k = `${Math.round((t.x + dx) / 4)},${Math.round((t.z + dz) / 4)}`; shade.set(k, Math.min(1, (shade.get(k) || 0) + (dx || dz ? 0.18 : 0.5))); }
    const v = (i, j) => { const x = i * STEP - SIZE / 2, z = j * STEP - SIZE / 2; return new Vector3(x, world.height(Math.min(x, SIZE / 2 - 0.01), Math.min(z, SIZE / 2 - 0.01)), z); };
    const colorAt = (p, ny) => {
      const patch = Math.sin(p.x * 0.07) * Math.sin(p.z * 0.09) + Math.sin(p.x * 0.23 + p.z * 0.17) * 0.5;
      let col = hex(p.y < 0.7 ? "#e2cd92" : p.y > 27 ? "#f1f4f7" : p.y > 10 || ny < 0.82 ? (patch > 0 ? "#8f8a80" : "#7d7870") : world.roadDist(p.x, p.z) < 5 ? "#a3865c" : patch > 0.45 ? "#8fae45" : patch < -0.45 ? "#4f8a36" : "#69a23e");
      const dark = 1 - 0.3 * (shade.get(`${Math.round(p.x / 4)},${Math.round(p.z / 4)}`) || 0);
      return col.scale(dark);
    };
    const tri = (a, b, c) => {
      let n = Vector3.Cross(b.subtract(a), c.subtract(a)).normalize(); if (n.y < 0) n = n.scale(-1);
      for (const p of [a, b, c]) { const col = colorAt(p, n.y); indices.push(indices.length); positions.push(p.x, p.y, p.z); normals.push(n.x, n.y, n.z); colors.push(col.r * 1.12, col.g * 1.12, col.b * 1.12, 1); uvs.push(p.x / 9, p.z / 9); }
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { tri(v(i, j), v(i + 1, j), v(i, j + 1)); tri(v(i + 1, j), v(i + 1, j + 1), v(i, j + 1)); }
    const ground = new Mesh("ground", scene), data = new VertexData();
    Object.assign(data, { positions, colors, normals, indices, uvs }); data.applyToMesh(ground);
    const gm = new StandardMaterial("groundm", scene); gm.specularColor = Color3.Black(); gm.backFaceCulling = false; gm.diffuseTexture = speckle("grass", 226, 34);
    ground.material = gm; ground.receiveShadows = true; ground.freezeWorldMatrix();

    const asphalt = new StandardMaterial("asphalt", scene); asphalt.specularColor = Color3.Black(); asphalt.backFaceCulling = false; asphalt.diffuseTexture = speckle("tar", 150, 36); asphalt.diffuseColor = hex("#7d7f86"); asphalt.zOffset = -2;
    const lines = [];
    world.roads.forEach(([a, b], r) => {
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len, left = [], right = [];
      for (let d = 0; d <= len; d += 2) {
        const x = a.x + ux * d, z = a.z + uz * d;
        for (const [list, side] of [[left, -2.8], [right, 2.8]]) { const px = x - uz * side, pz = z + ux * side; list.push(new Vector3(px, Math.max(0.1, world.height(px, pz)) + 0.1 + r * 0.004, pz)); }
        if (d % 8 === 0 && d > 12 && d < len - 12) lines.push(box(0.18, 0.02, 2.6, "#e9d36a", x, Math.max(0.1, world.height(x, z)) + 0.17, z, 0, Math.atan2(ux, uz)));
      }
      const road = MeshBuilder.CreateRibbon("road", { pathArray: [left, right], sideOrientation: Mesh.FRONTSIDE }, scene);
      // one face with upward normals: two coincident faces flicker and show dark streaks
      road.setVerticesData("normal", Array.from({ length: road.getTotalVertices() * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)));
      road.material = asphalt; road.receiveShadows = true; road.freezeWorldMatrix();
    });
    merge(lines);

    const sea = MeshBuilder.CreateGround("sea", { width: 2600, height: 2600 }, scene);
    const water = new StandardMaterial("water", scene); seaTexture = speckle("waves", 215, 80); seaTexture.uScale = seaTexture.vScale = 140;
    water.diffuseTexture = seaTexture; water.diffuseColor = hex("#2a8ec9"); water.emissiveColor = hex("#0b3350"); water.specularColor = new Color3(0.9, 0.9, 0.8); water.specularPower = 120; water.alpha = 0.88; sea.material = water;
  }

  /* ---------- trees, rocks, houses, clouds ---------- */
  function scatter(mesh, list, sink = 0) {
    const data = new Float32Array(list.length * 16);
    list.forEach((o, i) => Matrix.Compose(new Vector3(o.s, o.s, o.s), Quaternion.FromEulerAngles(0, i * 2.4, 0), new Vector3(o.x, o.y - sink, o.z)).copyToArray(data, i * 16));
    mesh.thinInstanceSetBuffer("matrix", data, 16, true);
  }
  const pine = merge([cyl(1.8, 0.28, 0.6, "#5e3b22", 8, 0, 0.9, 0), ...[0, 1, 2, 3, 4].map((i) => cyl(1.45, 0, 3 - i * 0.45, ["#23532a", "#2b6231", "#327038", "#3b7f3f", "#468c46"][i], 11, 0, 2.1 + i * 0.68, 0, 0, i * 0.7))]);
  const oak = merge([cyl(2.4, 0.3, 0.62, "#70472a", 8, 0, 1.2, 0), cyl(1.3, 0.1, 0.22, "#70472a", 6, 0.5, 2.3, 0, 0, 0, -0.7), cyl(1.3, 0.1, 0.22, "#70472a", 6, -0.45, 2.4, 0.1, 0, 0, 0.7),
    ...[[0, 3.4, 0, 2.3, "#4c962f"], [1.05, 2.9, 0.35, 1.6, "#5fac39"], [-0.95, 3, -0.45, 1.7, "#3f7f2b"], [0.2, 3.1, -1, 1.5, "#53a033"], [-0.3, 2.9, 0.95, 1.4, "#468b2e"], [0.1, 4.2, 0.1, 1.4, "#69b83f"]].map(([x, y, z, d, c]) => ball(d, c, 1, 0.82, 1, x, y, z))]);
  scatter(pine, world.trees.filter((t) => !t.kind)); scatter(oak, world.trees.filter((t) => t.kind));
  const rock = merge([ball(1.7, "#8b8f93", 1.1, 0.75, 0.9, 0, 0.35, 0), ball(1.1, "#73777b", 1, 0.8, 1.2, 0.55, 0.2, 0.3), ball(0.6, "#9aa0a4", 1, 0.7, 1, -0.6, 0.12, 0.35)]);
  scatter(rock, world.rocks);

  /* grass tufts, flowers and bushes */
  {
    let seed = world.seed % 2147483646 || 7;
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const spread = (count, ok) => { const out = []; for (let t = 0; out.length < count && t < count * 4; t++) { const v = world.villages[t % world.villages.length], near = t % 2; const x = near ? v.x + (rand() - 0.5) * 140 : (rand() - 0.5) * 500, z = near ? v.z + (rand() - 0.5) * 140 : (rand() - 0.5) * 500, y = world.height(x, z); if (y > 1 && y < 9 && world.roadDist(x, z) > 4.5 && !world.inside(x, z) && ok(x, z)) out.push({ x, z, y, s: 0.7 + rand() * 0.8 }); } return out; };
    const blade = (x, z, turn, color) => cyl(0.55, 0, 0.09, color, 3, x, 0.25, z, turn * 0.35, turn, turn * 0.25);
    const tuft = merge([blade(0, 0, 0.2, "#6fae3c"), blade(0.14, 0.05, -0.9, "#83bd45"), blade(-0.12, 0.1, 1.1, "#5d9934"), blade(0.02, -0.14, -0.4, "#78b541")]);
    scatter(tuft, spread(high ? 7000 : 1500, () => true));
    const flower = merge([cyl(0.35, 0.02, 0.02, "#4f8a36", 4, 0, 0.17, 0), ball(0.14, "#ffdf4d", 1, 0.5, 1, 0, 0.37, 0)]);
    scatter(flower, spread(high ? 700 : 150, () => true));
    const bloom = merge([cyl(0.3, 0.02, 0.02, "#4f8a36", 4, 0, 0.15, 0), ball(0.13, "#f06292", 1, 0.55, 1, 0, 0.32, 0)]);
    scatter(bloom, spread(high ? 600 : 100, () => true));
    const bush = merge([ball(0.9, "#3f822e", 1, 0.75, 1, 0, 0.28, 0), ball(0.65, "#4f9636", 1, 0.8, 1, 0.45, 0.22, 0.2), ball(0.6, "#356f27", 1, 0.8, 1, -0.4, 0.2, -0.2)]);
    scatter(bush, spread(520, (x, z) => !world.houses.some((h) => Math.abs(h.x - x) < h.w / 2 + 1.5 && Math.abs(h.z - z) < h.d / 2 + 1.5)));
  }

  const WALLS = ["#f0e3c6", "#d5e0ec", "#e3bfa4", "#cddcb9"], ROOFS = ["#b8402f", "#38598c", "#6d4a34", "#2f6b57"];
  const roofs = [], walls = [], props = [];
  for (const w of world.walls) {
    const sx = w.x1 - w.x0, sz = w.z1 - w.z0, h = w.y1 - w.y0;
    walls.push(box(sx, h, sz, WALLS[world.houses[w.house].color], (w.x0 + w.x1) / 2, w.y0 + h / 2, (w.z0 + w.z1) / 2));
    if (w.part === "sill") walls.push(box(sx + 0.14, 0.09, sz + 0.14, "#8a6f52", (w.x0 + w.x1) / 2, w.y1 + 0.04, (w.z0 + w.z1) / 2));
  }
  for (const h of world.houses) {
    for (let i = 0; i < 6; i++) walls.push(box(h.w / 6 - 0.03, 0.1, h.d, i % 2 ? "#96714c" : "#a47d55", h.x - h.w / 2 + (i + 0.5) * (h.w / 6), h.y + 0.05, h.z));
    walls.push(box(h.w * 0.4, 0.02, h.d * 0.32, "#8b2f45", h.x, h.y + 0.11, h.z), box(h.w * 0.32, 0.022, h.d * 0.24, "#c9a44e", h.x, h.y + 0.112, h.z));
    // door frame, open door leaf and step
    const [dx, dz] = [[0, -1], [0, 1], [-1, 0], [1, 0]][h.door], fx = h.x + (dx * h.w) / 2, fz = h.z + (dz * h.d) / 2, turn = dx ? Math.PI / 2 : 0;
    const along = (o) => [fx + (dx ? 0 : o), fz + (dx ? o : 0)];
    for (const o of [-1.47, 1.47]) { const [x, z] = along(o); walls.push(box(0.16, 2.7, 0.42, "#6b4226", x, h.y + 1.35, z, 0, turn)); }
    walls.push(box(3.1, 0.18, 0.42, "#6b4226", fx, h.y + 2.68, fz, 0, turn), box(3, 0.14, 1, "#9b9b9b", fx + dx * 0.55, h.y + 0.04, fz + dz * 0.55, 0, turn));
    const [lx, lz] = along(1.48); walls.push(box(0.09, 2.45, 1.3, "#7d4f2c", lx + dx * 0.72, h.y + 1.25, lz + dz * 0.72, 0, dx ? Math.PI / 2 : 0));
    const r = Math.hypot(h.w, h.d) + 1.4;
    const cone = merge([cyl(2.4, 0, r, ROOFS[h.color], 4, 0, 0, 0, 0, Math.PI / 4)]); cone.scaling.set(h.w / ((h.w + h.d) / 2), 1, h.d / ((h.w + h.d) / 2)); cone.position.set(h.x, h.y + h.h + 1.2, h.z);
    const roof = node(null); cone.setParent(roof);
    const trim = merge([box(h.w + 0.7, 0.16, h.d + 0.7, "#f4efe4", h.x, h.y + h.h + 0.02, h.z), box(0.6, 1.5, 0.6, "#8d5b45", h.x + h.w * 0.22, h.y + h.h + 1.75, h.z + h.d * 0.18)]); trim.setParent(roof);
    casts(cone);
    roofs.push({ h, mesh: roof });
  }
  for (const f of world.furniture) { const m = merge(kit.furniture[f.kind]()); m.position.set(f.x, f.y + 0.1, f.z); m.rotation.y = f.turn; props.push(m); }
  const house = merge(walls); house.receiveShadows = true; casts(house);
  if (props.length) merge(props).receiveShadows = true;
  const clouds = [];
  for (let i = 0; i < 40; i++) { const x = Math.sin(i * 7.3) * 460, z = Math.cos(i * 3.1) * 460, y = 150 + (i % 5) * 9; clouds.push(ball(26, "#ffffff", 1, 1, 1, x, y, z), ball(18, "#f4f8ff", 1, 1, 1, x + 14, y - 2, z + 5), ball(16, "#eef4ff", 1, 1, 1, x - 13, y - 3, z - 4)); }
  clouds.forEach((c) => (c.scaling.y = 0.45));
  const cloudMesh = merge(clouds); cloudMesh.applyFog = false;

  /* ---------- guns, loot ---------- */
  const hide = (mesh) => { mesh.setEnabled(false); return mesh; };
  const guns = Object.fromEntries(Object.entries(kit.guns).map(([k, f]) => [k, hide(merge(f(), null, kit.gloss))]));
  const lootMesh = {
    ...Object.fromEntries(Object.entries(kit.guns).map(([k, f]) => [k, merge(f(), null, kit.gloss)])),
    ammo: merge([box(0.4, 0.22, 0.26, "#c99a2e", 0, 0, 0), box(0.42, 0.06, 0.28, "#3d3320", 0, 0.05, 0), ...[-0.1, 0, 0.1].map((x) => cyl(0.14, 0.02, 0.06, "#d9b45a", 8, x, 0.18, 0))]),
    medkit: merge([box(0.46, 0.3, 0.34, "#f2f2f2", 0, 0, 0), box(0.28, 0.02, 0.08, "#e02b3a", 0, 0.16, 0), box(0.08, 0.02, 0.28, "#e02b3a", 0, 0.162, 0), box(0.2, 0.05, 0.05, "#555555", 0, 0.2, 0)]),
    armor: merge([box(0.45, 0.5, 0.2, "#2e5fb8", 0, 0, 0), box(0.13, 0.18, 0.22, "#1d3f80", -0.17, 0.31, 0), box(0.13, 0.18, 0.22, "#1d3f80", 0.17, 0.31, 0), box(0.3, 0.14, 0.05, "#1d3f80", 0, -0.08, 0.12)]),
  };
  Object.values(lootMesh).forEach((m) => (m.isVisible = false));
  const disc = MeshBuilder.CreateDisc("disc", { radius: 0.5, tessellation: 20 }, scene);
  disc.material = glowMat("#ffe27a", 0.3); disc.isVisible = false;
  const lootNodes = new Map();

  /* ---------- characters ---------- */
  const others = ["#8c2f39", "#2f5d8a", "#4f6b35", "#a86a2a", "#2f7a74", "#6b6f78"];
  const mine = SKINS[skin] || SKINS[0];
  const blob = MeshBuilder.CreateDisc("blob", { radius: 0.45, tessellation: 16 }, scene);
  blob.material = glowMat("#000000", 0.28); blob.rotation.x = Math.PI / 2; blob.isVisible = false;
  const people = match.actors.map((a) => {
    const base = SKINS[a.id % SKINS.length];
    // Team mates wear green so they are never mistaken for enemies.
    const p = kit.person(a.id === meId ? mine : mate(a) ? { ...base, shirt: "#2f9e54", accent: "#4ade80" } : { ...base, shirt: others[a.id % others.length], accent: "#d8d8d8" });
    p.root.getChildMeshes().forEach(casts);
    const shadow = blob.createInstance("shadow");
    return { ...p, shadow, gun: null, gunType: "", walk: 0, px: a.x, pz: a.z, punch: 0, shot: 0 };
  });
  /* so that you can always find yourself: a name tag and a ring at your feet */
  const tag = kit.label(`${match.actors[meId].name.slice(0, 10)} (YOU)`, mine.accent);
  const mateTags = match.actors.filter(mate).map((a) => ({ a, tag: kit.label(a.name.slice(0, 12), "#4ade80") }));
  const ring = MeshBuilder.CreateTorus("me", { diameter: 0.95, thickness: 0.045, tessellation: 48 }, scene);
  ring.material = glowMat(mine.accent); ring.isPickable = false;

  function animateActor(a, p, dt) {
    const open = a.car && CARS[a.car.type].open;
    const visible = a.state !== "plane" && (a.state !== "car" || open) && Math.hypot(a.x - camera.position.x, a.z - camera.position.z) < 170;
    p.root.setEnabled(visible);
    p.shadow.setEnabled(visible && a.state !== "car" && !high);
    if (!visible) return;
    p.shadow.position.set(a.x, world.height(a.x, a.z) + 0.07, a.z); p.shadow.rotation.x = Math.PI / 2;
    p.root.position.set(a.x, a.y + (world.inside(a.x, a.z) ? 0.1 : 0), a.z); p.root.rotation.y = a.yaw;
    const moved = Math.hypot(a.x - p.px, a.z - p.pz) / Math.max(dt, 0.001); p.px = a.x; p.pz = a.z;
    p.chute.setEnabled(a.state === "chute");
    const held = a.state === "car" ? "" : a.weapons[a.slot]?.type || "";
    if (held !== p.gunType) { p.gun?.dispose(); p.gun = null; p.gunType = held; if (held) { p.gun = guns[held].clone("held"); p.gun.parent = p.grip; p.gun.setEnabled(true); casts(p.gun); } }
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
    } else if (a.state === "car") {
      // seated on a bike, jeep or buggy
      const bike = a.car.type === "bike";
      const seat = bike ? { y: 0.55, z: -0.25, x: 0 } : { y: a.car.type === "jeep" ? 0.55 : 0.38, z: -0.3, x: -0.36 };
      p.root.position.x += Math.cos(a.yaw) * seat.x + Math.sin(a.yaw) * seat.z; p.root.position.z += -Math.sin(a.yaw) * seat.x + Math.cos(a.yaw) * seat.z; p.root.position.y += seat.y;
      hipY = 0.52; lean = bike ? 0.6 : 0.05;
      legL = legR = bike ? -1.1 : -1.45; kneeL = kneeR = bike ? 1.25 : 1.4;
      la.shoulder.rotation.set(bike ? -1.55 : -1, 0, bike ? -0.15 : 0.1); ra.shoulder.rotation.set(bike ? -1.55 : -1, 0, bike ? 0.15 : -0.1); la.elbow.rotation.x = ra.elbow.rotation.x = bike ? -0.15 : -0.5;
    } else if (a.state === "chute") {
      la.shoulder.rotation.set(-2.8, 0, -0.35); ra.shoulder.rotation.set(-2.8, 0, 0.35); la.elbow.rotation.x = ra.elbow.rotation.x = -0.2;
      legL = 0.12; legR = -0.08; kneeL = kneeR = 0.25;
    } else {
      p.walk += Math.min(moved, 9) * dt * 1.9;
      const amount = Math.min(1, moved / 5), s = Math.sin(p.walk * 1.6);
      legL = -s * 0.8 * amount; legR = s * 0.8 * amount; kneeL = Math.max(0, Math.sin(p.walk * 1.6 + 1.4)) * 1.2 * amount; kneeR = Math.max(0, -Math.sin(p.walk * 1.6 + 1.4)) * 1.2 * amount;
      lean = moved > 6 ? 0.25 : 0.05 * amount;
      hipY = 0.95 + Math.abs(Math.cos(p.walk * 1.6)) * 0.05 * amount;
      if (a.crouch) { hipY = 0.6; legL -= 1.05; legR -= 0.35; kneeL += 1.5; kneeR += 1.55; lean = 0.3; }
      if (a.vy) { legL = -0.7; legR = 0.2; kneeL = 1.1; kneeR = 0.9; }
      const aim = a.id === meId ? -(a.pitch || 0) : 0;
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
  const cars = match.vehicles.map((v) => { const c = kit.vehicle(v.type); c.root.getChildMeshes().forEach(casts); return { ...c, burnt: false }; });
  const planeMesh = merge([cyl(16, 2.4, 2.4, "#55603f", 10, 0, 0, 0, Math.PI / 2), cyl(3, 0, 2.4, "#454e33", 10, 0, 0, 9.5, Math.PI / 2), cyl(5, 2.4, 0.8, "#55603f", 10, 0, 0, -10.5, Math.PI / 2), box(28, 0.35, 3.4, "#4b5537", 0, 0.9, 1), box(10, 0.3, 2, "#4b5537", 0, 0.5, -11.5), box(0.35, 4.5, 2.4, "#4b5537", 0, 2.6, -11.5),
    ...[-9, -4.5, 4.5, 9].flatMap((x) => [cyl(2.6, 0.9, 1.1, "#2e3324", 8, x, 0.4, 2.2, Math.PI / 2), box(0.15, 3, 0.1, "#111111", x, 0.4, 3.6)])]);

  /* ---------- zone wall and effects ---------- */
  const zoneWall = MeshBuilder.CreateCylinder("zone", { height: 90, diameter: 2, tessellation: 72, cap: Mesh.NO_CAP }, scene);
  zoneWall.material = glowMat("#3d7bff", 0.22); zoneWall.applyFog = false;
  const effects = [], tracerMat = glowMat("#ffe9a0"), flashMat = glowMat("#ffb52e"), bloodMat = glowMat("#ff4a5e"), dustMat = glowMat("#d8c49a", 0.8), smokeMat = glowMat("#cfd2d6", 0.35), brassMat = glowMat("#d9a93a"), holeMat = glowMat("#141414");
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
      const tip = from.add(dir.scale(Math.min(0.9, len)));
      for (let i = 0; i < 3; i++) { const star = MeshBuilder.CreatePlane("flash", { width: 0.5, height: 0.09 }, scene); star.material = flashMat; star.position.copyFrom(tip); star.billboardMode = Mesh.BILLBOARDMODE_ALL; star.rotation.z = i * 1.05 + Math.random(); effects.push({ m: star, life: 0.045 }); }
      puff(tip, flashMat, 0.16, 0.05);
      puff(tip, smokeMat, 0.1, 0.35, 1.2, new Vector3(0, 1.2, 0));
      const side = Vector3.Cross(dir, Vector3.Up()).normalize();
      const shell = MeshBuilder.CreateBox("shell", { width: 0.03, height: 0.03, depth: 0.09 }, scene); shell.material = brassMat; shell.position.copyFrom(from.add(dir.scale(0.35))); effects.push({ m: shell, life: 0.6, velocity: side.scale(-2 - Math.random()).add(new Vector3(0, 2.2, 0)) });
      if (len > 2) { const t = MeshBuilder.CreateBox("tracer", { width: 0.035, height: 0.035, depth: len - 1 }, scene); t.material = tracerMat; t.position = muzzle.add(to).scale(0.5); t.lookAt(to); effects.push({ m: t, life: 0.07 }); }
      if (e.hit === "world") { const mark = MeshBuilder.CreateSphere("mark", { diameter: 0.11, segments: 3 }, scene); mark.material = holeMat; mark.position.copyFrom(to); effects.push({ m: mark, life: 8 }); puff(to, smokeMat, 0.18, 0.4, 1.5); }
      if (e.hit) for (let i = 0; i < (e.hit === "body" ? 4 : 2); i++) puff(to, e.hit === "body" ? bloodMat : dustMat, 0.12, 0.3, 0, new Vector3(Math.random() - 0.5, Math.random(), Math.random() - 0.5).scale(3));
    }
    if (e.type === "explode") { const at = new Vector3(e.x, e.y, e.z); puff(at, flashMat, 2, 0.45, 16); for (let i = 0; i < 18; i++) puff(at, i % 2 ? flashMat : dustMat, 0.6, 0.9, 0, new Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).scale(16)); }
  }

  /* ---------- camera and frame ---------- */
  let distance = 4.2, fov = 0.95;
  const view = { yaw: 0, pitch: 0, zoom: false, shake: 0 };
  /** Third person camera. Returns the point the crosshair rays start from. */
  function placeCamera(dt) {
    const me = match.actors[meId];
    // After you fall, watch a team mate, or whoever got you.
    const spectate = me.state === "dead" ? match.actors.find((a) => mate(a) && a.state !== "dead") || match.actors.find((a) => a.id === me.hurtBy && a.state !== "dead") : null;
    const a = spectate || me, spec = WEAPONS[a.weapons[a.slot]?.type];
    const zoomed = view.zoom && spec && a.state === "ground";
    const dir = new Vector3(Math.sin(view.yaw) * Math.cos(view.pitch), Math.sin(view.pitch), Math.cos(view.yaw) * Math.cos(view.pitch));
    const height = a.state === "car" ? 2.6 : a.state === "plane" ? 5 : a.crouch ? 1.35 : 1.75;
    const side = a.state === "ground" ? (zoomed ? 0.4 : 0.65) : 0;
    const pivot = new Vector3(a.x + Math.cos(view.yaw) * side, a.y + height, a.z - Math.sin(view.yaw) * side);
    const want = zoomed ? (spec.scope ? 0 : 1.8) : a.state === "plane" ? 34 : a.state === "car" ? 8.5 : a.state === "ground" ? (world.inside(a.x, a.z) ? 2.4 : 3.8) : 10;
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
    const me = match.actors[meId], from = match.eye(me), o = ray.pivot, d = ray.dir;
    let best = world.raycast(o, d, 350), locked = null, closest = assist;
    for (const t of match.actors) {
      if (t === me || t.team === me.team || (t.state !== "ground" && t.state !== "chute" && t.state !== "fall")) continue;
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
    const me = match.actors[meId];
    me.pitch = view.pitch;
    match.actors.forEach((a, i) => animateActor(a, people[i], dt));
    ray = placeCamera(dt);
    const up = me.state === "car" ? 2.5 : me.state === "chute" ? 2.6 : me.crouch ? 1.65 : 2.25;
    const showMe = me.state !== "plane" && me.state !== "dead" && !(view.zoom && me.weapons[me.slot]);
    tag.setEnabled(showMe); ring.setEnabled(showMe && me.state === "ground");
    tag.position.set(me.x, me.y + up, me.z); tag.scaling.setAll(Math.max(0.4, Math.min(1.8, Vector3.Distance(camera.position, tag.position) / 9)));
    ring.position.set(me.x, me.y + (world.inside(me.x, me.z) ? 0.16 : 0.1), me.z);
    if (shadows) { const d = sun.direction.normalizeToNew(); sun.position.set(me.x - d.x * 80, me.y - d.y * 80, me.z - d.z * 80); }
    seaTexture.uOffset = time * 0.6; seaTexture.vOffset = time * 0.35;
    for (const { a, tag: t } of mateTags) {
      t.setEnabled(a.state !== "plane" && a.state !== "dead");
      t.position.set(a.x, a.y + (a.state === "car" ? 2.5 : 2.3), a.z); t.scaling.setAll(Math.max(0.35, Math.min(3, Vector3.Distance(camera.position, t.position) / 12)));
    }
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
    const indoors = world.inside(me.x, me.z);
    for (const r of roofs) r.mesh.setEnabled(r.h !== indoors);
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
  return { engine, scene, view, frame, event, aim, dispose() { window.removeEventListener("resize", resize); engine.stopRenderLoop(); scene.dispose(); engine.dispose(); } };
}
