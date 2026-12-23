/** Procedural models: people, vehicles, guns and props. Everything uses vertex colours. */
import { Color3, Mesh, MeshBuilder, StandardMaterial, TransformNode, VertexData, VertexBuffer, Vector3, DynamicTexture } from "@babylonjs/core";

export const SKINS = [
  { name: "Commando", shirt: "#4d5b35", pants: "#3a3f2c", vest: "#2a2d22", skin: "#c98e66", hair: "#1b120d", style: "cap", accent: "#ffcf33" },
  { name: "Phantom", shirt: "#23252d", pants: "#191b22", vest: "#6d28d9", skin: "#e0ac7e", hair: "#101014", style: "helmet", accent: "#b46bff" },
  { name: "Huntress", shirt: "#8c2f39", pants: "#2b2f3d", vest: "#3b2b22", skin: "#e6b48c", hair: "#4a2410", style: "pony", female: true, accent: "#ff5d8f" },
  { name: "Ranger", shirt: "#c9a46a", pants: "#4a5568", vest: "#6b4a2b", skin: "#8d5a3a", hair: "#0f0b09", style: "short", accent: "#3fd0ff" },
];

export function createKit(scene) {
  const solid = new StandardMaterial("solid", scene); solid.specularColor = new Color3(0.08, 0.08, 0.08); solid.backFaceCulling = false;
  const gloss = new StandardMaterial("gloss", scene); gloss.specularColor = new Color3(0.75, 0.75, 0.75); gloss.specularPower = 90; gloss.backFaceCulling = false;

  function paint(mesh, color) {
    const c = Color3.FromHexString(color), count = mesh.getTotalVertices(), data = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) data.set([c.r, c.g, c.b, 1], i * 4);
    mesh.setVerticesData(VertexBuffer.ColorKind, data);
    return mesh;
  }
  function at(mesh, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); return mesh; }
  const box = (w, h, d, color, ...p) => at(paint(MeshBuilder.CreateBox("b", { width: w, height: h, depth: d }, scene), color), ...p);
  const cyl = (h, top, bottom, color, sides, ...p) => at(paint(MeshBuilder.CreateCylinder("c", { height: h, diameterTop: top, diameterBottom: bottom, tessellation: sides }, scene), color), ...p);
  const ball = (d, color, sx = 1, sy = 1, sz = 1, ...p) => { const m = paint(MeshBuilder.CreateSphere("s", { diameter: d, segments: 8 }, scene), color); m.scaling.set(sx, sy, sz); return at(m, ...p); };
  /** A smooth body part from [radius, height] pairs, flattened front to back by `depth`. */
  const lathe = (profile, color, depth = 1, ...p) => {
    const shape = [[0, profile[0][1]], ...profile, [0, profile[profile.length - 1][1]]].map(([r, y]) => new Vector3(r, y, 0));
    const m = paint(MeshBuilder.CreateLathe("l", { shape, tessellation: 12 }, scene), color); m.scaling.z = depth; return at(m, ...p);
  };
  /** A solid from a convex side outline of [z, y] points, `width` wide. */
  function prism(outline, width, color, x = 0) {
    const positions = [], indices = [], uvs = [];
    const face = (pts) => { const base = positions.length / 3; for (const p of pts) { positions.push(...p); uvs.push(0, 0); } for (let i = 1; i < pts.length - 1; i++) indices.push(base, base + i, base + i + 1); };
    const w = width / 2;
    face(outline.map(([z, y]) => [x - w, y, z]));
    face(outline.map(([z, y]) => [x + w, y, z]).reverse());
    outline.forEach(([z, y], i) => { const [z2, y2] = outline[(i + 1) % outline.length]; face([[x - w, y, z], [x - w, y2, z2], [x + w, y2, z2], [x + w, y, z]].reverse()); });
    const normals = []; VertexData.ComputeNormals(positions, indices, normals);
    const mesh = new Mesh("p", scene), data = new VertexData(); Object.assign(data, { positions, indices, normals, uvs }); data.applyToMesh(mesh);
    return paint(mesh, color);
  }
  function merge(parts, parent, material = solid) {
    const mesh = Mesh.MergeMeshes(parts, true, true);
    mesh.material = material; mesh.isPickable = false; if (parent) mesh.parent = parent;
    return mesh;
  }
  const node = (parent, x = 0, y = 0, z = 0) => { const n = new TransformNode("n", scene); n.parent = parent; n.position.set(x, y, z); return n; };

  /* ---------- people: feet at 0, facing +z, about 1.8 tall ---------- */
  function person(look) {
    const root = node(null), body = node(root), hips = node(body, 0, 0.95, 0), torso = node(hips);
    const f = look.female, { shirt, pants, vest, skin, hair, accent } = look, boot = "#2a1f16", strap = "#15150f";
    merge([lathe([[0.15, -0.09], [f ? 0.19 : 0.175, 0.02], [f ? 0.15 : 0.16, 0.11]], pants, 0.72), lathe([[0.172, 0.05], [0.172, 0.11]], strap, 0.74), box(0.07, 0.05, 0.03, "#b59a4a", 0, 0.08, 0.128), box(0.08, 0.12, 0.07, vest, -0.18, 0.03, 0), box(0.08, 0.12, 0.07, vest, 0.18, 0.03, 0)], hips);
    merge([
      lathe([[f ? 0.13 : 0.155, 0.08], [f ? 0.155 : 0.175, 0.22], [f ? 0.2 : 0.235, 0.42], [f ? 0.2 : 0.25, 0.52], [0.13, 0.6], [0.065, 0.63]], shirt, 0.62),
      lathe([[f ? 0.17 : 0.19, 0.17], [f ? 0.21 : 0.245, 0.4], [f ? 0.19 : 0.23, 0.5]], vest, 0.68),
      box(0.085, 0.11, 0.05, vest, -0.085, 0.24, 0.135), box(0.085, 0.11, 0.05, vest, 0.085, 0.24, 0.135), box(0.085, 0.09, 0.05, strap, 0, 0.25, 0.14),
      box(0.05, 0.3, 0.02, strap, -0.11, 0.47, 0.15, -0.12), box(0.05, 0.3, 0.02, strap, 0.11, 0.47, 0.15, -0.12), box(0.1, 0.05, 0.02, accent, -0.09, 0.45, 0.162),
      lathe([[0.11, 0.14], [0.17, 0.24], [0.16, 0.46], [0.09, 0.53]], "#4a3d28", 0.6, 0, 0, -0.19), box(0.2, 0.13, 0.07, "#5c4c31", 0, 0.27, -0.29), box(0.24, 0.07, 0.11, strap, 0, 0.55, -0.19),
    ], torso);
    const head = node(torso, 0, 0.62, 0);
    const parts = [
      lathe([[0.062, -0.02], [0.056, 0.09]], skin), ball(0.25, skin, 0.92, 1.12, 0.98, 0, 0.19, 0), ball(0.14, skin, 1.1, 0.8, 0.9, 0, 0.12, 0.04),
      ball(0.05, "#f4f1ea", 1, 0.6, 0.5, -0.045, 0.205, 0.112), ball(0.05, "#f4f1ea", 1, 0.6, 0.5, 0.045, 0.205, 0.112),
      ball(0.022, "#2b1a10", 1, 1, 0.5, -0.045, 0.205, 0.125), ball(0.022, "#2b1a10", 1, 1, 0.5, 0.045, 0.205, 0.125),
      box(0.058, 0.012, 0.02, hair, -0.047, 0.237, 0.117), box(0.058, 0.012, 0.02, hair, 0.047, 0.237, 0.117),
      lathe([[0.022, 0], [0.008, 0.06]], skin, 1, 0, 0.14, 0.12, -0.25), box(0.062, 0.014, 0.012, f ? "#b0413e" : "#8a4a3c", 0, 0.108, 0.11),
      ball(0.055, skin, 0.45, 1, 0.8, -0.118, 0.19, 0), ball(0.055, skin, 0.45, 1, 0.8, 0.118, 0.19, 0),
    ];
    if (look.style === "helmet") parts.push(ball(0.3, "#2f3326", 1, 0.82, 1.05, 0, 0.275, -0.012), lathe([[0.158, 0], [0.15, 0.025]], "#23261c", 1.04, 0, 0.245, -0.012), box(0.19, 0.05, 0.03, accent, 0, 0.29, 0.135));
    else if (look.style === "cap") parts.push(ball(0.27, hair, 1, 0.9, 1, 0, 0.225, -0.025), ball(0.272, vest, 1, 0.62, 1.02, 0, 0.29, -0.008), box(0.15, 0.022, 0.1, vest, 0, 0.275, 0.16, 0.12));
    else {
      parts.push(ball(0.275, hair, 0.98, 0.95, 1, 0, 0.235, -0.028), ball(0.24, hair, 1, 0.55, 0.95, 0, 0.305, 0.012));
      if (look.style === "pony") parts.push(lathe([[0.03, -0.3], [0.075, -0.14], [0.055, 0]], hair, 0.8, 0, 0.27, -0.16, 0.45), ball(0.055, accent, 1, 1, 1, 0, 0.27, -0.155));
    }
    merge(parts, head);
    const legs = [-1, 1].map((s) => {
      const hip = node(hips, s * 0.1, -0.02, 0), knee = node(hip, 0, -0.45, 0);
      merge([lathe([[0.072, -0.45], [0.082, -0.3], [f ? 0.108 : 0.103, -0.08], [0.095, 0.03]], pants), box(0.035, 0.16, 0.12, vest, s * 0.095, -0.2, 0)], hip);
      merge([lathe([[0.055, -0.36], [0.064, -0.24], [0.078, -0.12], [0.07, 0.02]], pants), box(0.09, 0.11, 0.035, strap, 0, -0.02, 0.066), lathe([[0.072, -0.44], [0.07, -0.3]], boot), ball(0.14, boot, 0.95, 0.7, 1.75, 0, -0.43, 0.055), box(0.135, 0.035, 0.26, "#0d0b08", 0, -0.473, 0.052)], knee);
      return { hip, knee };
    });
    const arms = [-1, 1].map((s) => {
      const shoulder = node(torso, s * (f ? 0.215 : 0.255), 0.5, 0), elbow = node(shoulder, 0, -0.29, 0);
      merge([ball(0.14, shirt), lathe([[0.048, -0.29], [0.06, -0.15], [0.068, -0.02]], shirt), lathe([[0.062, -0.17], [0.064, -0.13]], accent)], shoulder);
      merge([lathe([[0.032, -0.25], [0.048, -0.08], [0.05, 0.02]], skin), lathe([[0.038, -0.27], [0.04, -0.19]], strap),
        box(0.052, 0.085, 0.075, "#22231d", 0, -0.3, 0), box(0.05, 0.05, 0.068, "#22231d", 0, -0.355, 0.004), box(0.022, 0.05, 0.022, skin, -s * 0.035, -0.295, 0.034), box(0.046, 0.022, 0.06, skin, 0, -0.385, 0.01)], elbow);
      return { shoulder, elbow };
    });
    const grip = node(torso, 0.17, 0.34, 0.36);
    const colors = ["#2f8fd6", "#20242b", "#e0473a", "#e9c84a"], canopy = [];
    for (let i = 0; i < 10; i++) { const t = (i - 4.5) / 4.5; canopy.push(box(0.55, 0.1, 1.8, colors[[0, 3, 0, 2, 1, 1, 2, 0, 3, 0][i]], t * 2.3, 4.3 - t * t * 1.05, 0, 0, 0, -t * 0.55)); if (i % 3 === 0) canopy.push(box(0.018, 3.2, 0.018, "#333333", t * 1.15, 2.7, 0, 0, 0, -t * 0.7)); }
    const chute = merge(canopy, root); chute.setEnabled(false);
    return { root, body, hips, torso, head, legs, arms, grip, chute };
  }

  /* ---------- guns: the grip is at the origin, the barrel points to +z ---------- */
  const metal = "#2a2e35", black = "#14161a", wood = "#8a5a32";
  const tube = (len, d, color, y, z) => cyl(len, d, d, color, 10, 0, y, z, Math.PI / 2);
  const guns = {
    pistol: () => [box(0.05, 0.07, 0.27, metal, 0, 0.03, 0.09), box(0.052, 0.015, 0.27, black, 0, 0.072, 0.09), box(0.045, 0.15, 0.07, black, 0, -0.07, -0.01, 0.22), box(0.01, 0.05, 0.08, black, 0, -0.025, 0.065), tube(0.03, 0.028, black, 0.035, 0.24)],
    smg: () => [box(0.07, 0.11, 0.36, metal, 0, 0.02, 0.12), box(0.045, 0.14, 0.065, black, 0, -0.09, 0, 0.25), box(0.04, 0.24, 0.07, black, 0, -0.14, 0.2, -0.08), tube(0.2, 0.045, black, 0.035, 0.4), box(0.035, 0.035, 0.22, black, 0, 0.04, -0.16), box(0.035, 0.1, 0.035, black, 0, 0, -0.27), box(0.02, 0.05, 0.02, black, 0, 0.1, 0.26)],
    rifle: () => [box(0.075, 0.11, 0.42, metal, 0, 0.02, 0.1), box(0.07, 0.085, 0.26, "#3f4a33", 0, 0.025, 0.43), tube(0.3, 0.032, black, 0.035, 0.7), tube(0.08, 0.05, black, 0.035, 0.87), box(0.045, 0.14, 0.065, black, 0, -0.09, -0.02, 0.28), box(0.045, 0.13, 0.095, black, 0, -0.1, 0.17, -0.18), box(0.045, 0.11, 0.09, black, 0, -0.2, 0.21, -0.42), box(0.055, 0.1, 0.24, "#3f4a33", 0, -0.005, -0.23), box(0.06, 0.14, 0.05, black, 0, -0.02, -0.36), box(0.025, 0.06, 0.05, black, 0, 0.11, 0.02), box(0.015, 0.07, 0.015, black, 0, 0.11, 0.54)],
    shotgun: () => [box(0.07, 0.1, 0.3, metal, 0, 0.02, 0.08), tube(0.55, 0.045, black, 0.05, 0.5), tube(0.45, 0.04, black, -0.002, 0.45), tube(0.2, 0.065, wood, -0.002, 0.45), box(0.055, 0.09, 0.3, wood, 0, -0.035, -0.19, -0.18), box(0.045, 0.11, 0.06, wood, 0, -0.07, -0.02, 0.4)],
    sniper: () => [box(0.075, 0.1, 0.44, "#3d5a3a", 0, 0.01, 0.08), tube(0.62, 0.034, black, 0.035, 0.6), tube(0.1, 0.055, black, 0.035, 0.94), tube(0.3, 0.06, black, 0.13, 0.07), tube(0.06, 0.085, black, 0.13, 0.23), box(0.02, 0.05, 0.03, black, 0, 0.08, 0), box(0.02, 0.05, 0.03, black, 0, 0.08, 0.15), box(0.06, 0.12, 0.32, "#3d5a3a", 0, -0.025, -0.3), box(0.045, 0.12, 0.06, black, 0, -0.09, -0.04, 0.3), box(0.04, 0.09, 0.08, black, 0, -0.08, 0.14), box(0.015, 0.2, 0.015, black, -0.05, -0.09, 0.46, 0, 0, -0.35), box(0.015, 0.2, 0.015, black, 0.05, -0.09, 0.46, 0, 0, 0.35)],
  };

  /* ---------- vehicles: wheels touch y = 0, front is +z ---------- */
  const PAINT = { buggy: "#e8622c", sedan: "#2867c4", sports: "#d81f2a", jeep: "#5c6b3c", pickup: "#e8e4da", van: "#f2b01e", truck: "#2f6f62", bike: "#7a1fd0" };
  function vehicle(type) {
    const root = node(null), c = PAINT[type], glass = "#14263a", trim = "#1b1d22", lamp = "#fff4b8", tail = "#e0252f";
    let wheels = [[0.95, 1.3], [0.95, -1.3]], size = 0.78, parts = [];
    const lamps = (front, back, y, w) => [-w, w].flatMap((x) => [box(0.3, 0.14, 0.06, lamp, x, y, front), box(0.3, 0.14, 0.06, tail, x, y, back)]);
    if (type === "sedan") parts = [prism([[-2.05, 0.45], [2.05, 0.45], [2.1, 0.85], [1.1, 1.08], [-2.05, 1.08]], 1.86, c), prism([[-1.35, 1.08], [0.85, 1.08], [0.25, 1.68], [-0.95, 1.68]], 1.7, glass), prism([[-0.95, 1.66], [0.25, 1.66], [0.15, 1.74], [-0.85, 1.74]], 1.72, c), box(1.74, 0.62, 0.09, c, 0, 1.38, -0.35), ...lamps(2.09, -2.07, 0.82, 0.66), box(1.9, 0.18, 0.12, trim, 0, 0.52, 2.08), box(1.9, 0.18, 0.12, trim, 0, 0.52, -2.08), box(0.6, 0.16, 0.05, trim, 0, 0.8, 2.1)];
    else if (type === "sports") { wheels = [[0.95, 1.38], [0.95, -1.28]]; size = 0.72; parts = [prism([[-2.1, 0.32], [2.15, 0.32], [2.2, 0.55], [0.7, 0.88], [-2.1, 0.98]], 1.96, c), prism([[-1.2, 0.9], [0.75, 0.87], [-0.05, 1.34], [-0.75, 1.34]], 1.55, glass), prism([[-0.75, 1.32], [-0.05, 1.32], [-0.2, 1.39], [-0.7, 1.39]], 1.57, c), box(1.9, 0.07, 0.36, trim, 0, 1.3, -1.95), box(0.08, 0.3, 0.12, trim, -0.7, 1.13, -1.95), box(0.08, 0.3, 0.12, trim, 0.7, 1.13, -1.95), box(0.28, 0.015, 3.9, "#f4f4f4", 0, 0.92, -0.1, 0.03), ...lamps(2.19, -2.12, 0.58, 0.68)]; }
    else if (type === "jeep") { size = 0.92; wheels = [[1, 1.25], [1, -1.25]]; parts = [prism([[-1.9, 0.6], [1.9, 0.6], [1.9, 1.05], [-1.9, 1.05]], 1.7, c), prism([[0.55, 1.05], [1.9, 1.05], [1.85, 1.38], [0.7, 1.42]], 1.5, c), box(1.7, 0.45, 0.08, c, 0, 1.28, -1.86), box(0.08, 0.4, 1.9, c, -0.82, 1.25, -0.9), box(0.08, 0.4, 1.9, c, 0.82, 1.25, -0.9), box(1.6, 0.06, 0.06, trim, 0, 2.05, 0.55), box(1.6, 0.06, 0.06, trim, 0, 2.05, -0.7), ...[-0.76, 0.76].flatMap((x) => [box(0.07, 1.05, 0.07, trim, x, 1.55, 0.55), box(0.07, 1.05, 0.07, trim, x, 1.55, -0.7), box(0.07, 0.07, 1.3, trim, x, 2.05, -0.08), box(0.07, 0.6, 0.07, trim, x, 1.65, 0.62, 0.15)]), box(1.3, 0.3, 0.06, trim, 0, 1.15, 1.92), ...lamps(1.93, -1.93, 1.18, 0.6), cyl(0.3, 0.8, 0.8, "#17181b", 16, 0, 1.25, -2.05, Math.PI / 2)]; }
    else if (type === "pickup") { size = 0.88; wheels = [[1, 1.5], [1, -1.45]]; parts = [prism([[-2.3, 0.6], [2.3, 0.6], [2.3, 1.1], [1.5, 1.18], [-2.3, 1.15]], 1.9, c), prism([[-0.2, 1.15], [1.45, 1.15], [1, 2], [-0.2, 2]], 1.82, glass), box(1.86, 0.1, 1.25, c, 0, 2.03, 0.4), box(1.86, 0.9, 0.12, c, 0, 1.58, -0.2), box(0.1, 0.45, 2, c, -0.9, 1.36, -1.3), box(0.1, 0.45, 2, c, 0.9, 1.36, -1.3), box(1.9, 0.45, 0.1, c, 0, 1.36, -2.28), ...lamps(2.32, -2.34, 0.95, 0.68), box(1.95, 0.22, 0.14, trim, 0, 0.65, 2.32)]; }
    else if (type === "van") { wheels = [[1, 1.5], [1, -1.5]]; parts = [prism([[-2.35, 0.5], [2.35, 0.5], [2.35, 1.25], [-2.35, 1.25]], 2, c), prism([[-2.35, 1.25], [2.35, 1.25], [1.65, 2.35], [-2.3, 2.35]], 1.98, c), prism([[1.66, 1.35], [2.29, 1.34], [1.72, 2.22], [1.66, 2.22]], 1.8, glass), ...[-1.2, 0, 1.05].map((z) => box(2.02, 0.55, 0.8, glass, 0, 1.75, z)), box(2.01, 0.14, 4.6, "#fdfdfd", 0, 1.1, 0), ...lamps(2.37, -2.37, 0.95, 0.7)]; }
    else if (type === "truck") { size = 1.15; wheels = [[1.18, 2], [1.18, -0.7], [1.18, -2.15]]; parts = [box(1.6, 0.35, 5.8, trim, 0, 0.95, 0), prism([[1.15, 1.1], [3, 1.1], [3, 2.1], [2.6, 2.9], [1.15, 2.9]], 2.4, c), box(2.2, 0.7, 0.08, glass, 0, 2.4, 2.84, -0.46), box(2.42, 0.6, 0.8, glass, 0, 2.4, 1.85), box(2.5, 2.1, 3.9, "#cfd3d8", 0, 2.25, -1.05), box(2.52, 0.12, 3.92, c, 0, 2.2, -1.05), ...lamps(3.03, -3.02, 1.35, 0.85), box(2.45, 0.3, 0.2, "#8e949c", 0, 1.05, 3.05)]; }
    else if (type === "buggy") { wheels = [[1, 1.1], [1, -1.1]]; parts = [box(1.4, 0.22, 2.9, trim, 0, 0.62, 0), prism([[0.5, 0.7], [1.6, 0.7], [1.55, 0.95], [0.6, 1.15]], 1.3, c), box(0.5, 0.65, 0.14, "#2a2d33", -0.34, 1.1, -0.55, -0.15), box(0.5, 0.65, 0.14, "#2a2d33", 0.34, 1.1, -0.55, -0.15), box(1.1, 0.5, 0.6, "#3a3d44", 0, 0.98, -1.2), ...[-0.72, 0.72].flatMap((x) => [cyl(1.35, 0.1, 0.1, c, 8, x, 1.35, -0.78), cyl(1.3, 0.1, 0.1, c, 8, x, 1.4, 0.5, -0.4), cyl(1.3, 0.1, 0.1, c, 8, x, 2.02, -0.3, Math.PI / 2)]), cyl(1.5, 0.1, 0.1, c, 8, 0, 2.02, 0.28, 0, 0, Math.PI / 2), cyl(1.5, 0.1, 0.1, c, 8, 0, 2.02, -0.8, 0, 0, Math.PI / 2), ball(0.2, lamp, 1, 1, 1, -0.45, 1.02, 1.58), ball(0.2, lamp, 1, 1, 1, 0.45, 1.02, 1.58)]; }
    else { wheels = [[0, 0.85], [0, -0.8]]; size = 0.74; parts = [ball(0.62, c, 0.7, 0.7, 1.35, 0, 0.93, 0.18), box(0.26, 0.12, 0.72, trim, 0, 0.92, -0.38), prism([[-0.95, 0.92], [-0.6, 0.86], [-0.55, 1.02], [-1.05, 1.08]], 0.24, c), box(0.3, 0.34, 0.5, "#8b929c", 0, 0.62, 0.05), cyl(1, 0.11, 0.13, "#b9c0c9", 10, 0.18, 0.55, -0.55, Math.PI / 2), cyl(0.8, 0.09, 0.09, trim, 8, -0.11, 0.85, 0.76, -0.4), cyl(0.8, 0.09, 0.09, trim, 8, 0.11, 0.85, 0.76, -0.4), cyl(0.72, 0.06, 0.06, trim, 8, 0, 1.22, 0.58, 0, 0, Math.PI / 2), ball(0.2, lamp, 1, 1, 1, 0, 1.08, 0.72)]; }
    merge(parts, root, gloss);
    const spinning = [];
    for (const [x, z] of wheels) for (const s of x ? [-1, 1] : [0]) {
      const w = x ? 0.36 : 0.2;
      const tyre = [cyl(w * 0.8, size, size, "#141518", 20, 0, 0, 0, 0, 0, Math.PI / 2), at(paint(MeshBuilder.CreateTorus("t", { diameter: size - w * 0.55, thickness: w * 0.55, tessellation: 24 }, scene), "#1a1b1f"), 0, 0, 0, 0, 0, Math.PI / 2),
        cyl(w + 0.04, size * 0.55, size * 0.55, "#c7ccd4", 14, 0, 0, 0, 0, 0, Math.PI / 2), cyl(w + 0.08, size * 0.18, size * 0.18, "#4b515a", 8, 0, 0, 0, 0, 0, Math.PI / 2), box(w + 0.06, size * 0.5, 0.07, "#59606a"), box(w + 0.06, 0.07, size * 0.5, "#59606a")];
      const wheel = merge(tyre, root, gloss); wheel.position.set(s * x, size / 2, z); spinning.push(wheel);
    }
    return { root, wheels: spinning, size };
  }

  /* ---------- furniture and floating name ---------- */
  const furniture = {
    bed: () => [box(1.1, 0.35, 1.7, "#6b4226", 0, 0.2, 0), box(1.02, 0.18, 1.6, "#e9e4da", 0, 0.45, 0), box(1.04, 0.2, 0.95, "#3f6fb0", 0, 0.47, 0.3), box(0.8, 0.14, 0.34, "#ffffff", 0, 0.58, -0.58), box(1.1, 0.7, 0.1, "#543420", 0, 0.55, -0.86)],
    table: () => [box(1.2, 0.08, 0.8, "#9a6b3f", 0, 0.78, 0), ...[-0.5, 0.5].flatMap((x) => [-0.3, 0.3].map((z) => box(0.08, 0.76, 0.08, "#6b4226", x, 0.38, z))), box(0.3, 0.05, 0.2, "#d8d0c0", -0.2, 0.85, 0), cyl(0.22, 0.08, 0.1, "#3f9b6a", 10, 0.3, 0.93, 0.1)],
    sofa: () => [box(1.5, 0.35, 0.75, "#9d3b3b", 0, 0.28, 0), box(1.5, 0.6, 0.2, "#8a3030", 0, 0.65, -0.3), box(0.2, 0.55, 0.75, "#8a3030", -0.72, 0.45, 0), box(0.2, 0.55, 0.75, "#8a3030", 0.72, 0.45, 0), box(0.6, 0.14, 0.55, "#b24a4a", -0.32, 0.52, 0.05), box(0.6, 0.14, 0.55, "#b24a4a", 0.32, 0.52, 0.05)],
    cupboard: () => [box(1.2, 2, 0.55, "#7a5030", 0, 1, 0), box(0.55, 1.85, 0.04, "#8f6038", -0.29, 1, 0.29), box(0.55, 1.85, 0.04, "#8f6038", 0.29, 1, 0.29), ball(0.07, "#e8c35a", 1, 1, 1, -0.07, 1.05, 0.33), ball(0.07, "#e8c35a", 1, 1, 1, 0.07, 1.05, 0.33)],
  };
  function label(text, color) {
    const tex = new DynamicTexture("tag", { width: 256, height: 128 }, scene, false); tex.hasAlpha = true;
    const g = tex.getContext(); g.clearRect(0, 0, 256, 128);
    g.font = "bold 40px Arial"; g.textAlign = "center"; g.lineWidth = 7; g.strokeStyle = "#000"; g.fillStyle = "#fff";
    g.strokeText(text, 128, 44); g.fillText(text, 128, 44);
    g.fillStyle = color; g.beginPath(); g.moveTo(96, 62); g.lineTo(160, 62); g.lineTo(128, 108); g.closePath(); g.stroke(); g.fill();
    tex.update();
    const m = new StandardMaterial("tagm", scene); m.emissiveTexture = tex; m.opacityTexture = tex; m.disableLighting = true; m.backFaceCulling = false;
    const plane = MeshBuilder.CreatePlane("tagp", { width: 1.3, height: 0.65 }, scene); plane.material = m; plane.billboardMode = Mesh.BILLBOARDMODE_ALL; plane.isPickable = false; plane.applyFog = false;
    return plane;
  }

  return { solid, gloss, paint, box, cyl, ball, lathe, merge, node, person, guns, vehicle, furniture, label };
}
