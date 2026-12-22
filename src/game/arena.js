import { Engine, Scene, Vector3, HemisphericLight, PointLight, MeshBuilder, StandardMaterial, Color3, ArcRotateCamera, Animation } from "@babylonjs/core";

export function createArena(canvas) {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true, antialias: true });
  const scene = new Scene(engine);
  scene.clearColor = new Color3(0.025, 0.012, 0.055).toColor4(1);

  const camera = new ArcRotateCamera("cinematic-camera", -Math.PI / 2, 1.12, 10.8, new Vector3(0, 1.1, 0), scene);
  camera.lowerRadiusLimit = 8.5;
  camera.upperRadiusLimit = 12;
  camera.wheelPrecision = 70;
  camera.attachControl(canvas, true);

  const hemi = new HemisphericLight("ambient", new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.75;
  const purple = new PointLight("purple-rim", new Vector3(-4, 5, -2), scene);
  purple.diffuse = new Color3(0.55, 0.12, 1);
  purple.intensity = 42;
  const cyan = new PointLight("cyan-rim", new Vector3(4, 4, 2), scene);
  cyan.diffuse = new Color3(0.05, 0.65, 1);
  cyan.intensity = 28;

  const floor = MeshBuilder.CreateGround("arena-floor", { width: 13, height: 9 }, scene);
  const floorMat = new StandardMaterial("floor-mat", scene);
  floorMat.diffuseColor = new Color3(0.07, 0.055, 0.11);
  floorMat.specularColor = new Color3(0.6, 0.3, 0.9);
  floor.material = floorMat;

  for (let i = -5; i <= 5; i++) {
    const line = MeshBuilder.CreateBox("floor-grid", { width: 0.018, height: 0.012, depth: 9 }, scene);
    line.position.x = i * 1.15;
    line.position.y = 0.012;
    const mat = new StandardMaterial("grid-mat-" + i, scene);
    mat.emissiveColor = new Color3(0.24, 0.06, 0.45);
    line.material = mat;
  }
  for (const [x, color] of [[-5.8, new Color3(0.65,0.1,1)], [5.8, new Color3(0.05,0.65,1)]]) {
    const pillar = MeshBuilder.CreateBox("neon-pillar", { width: 0.12, height: 4.5, depth: 0.12 }, scene);
    pillar.position.set(x, 2.2, -2.7);
    const mat = new StandardMaterial("pillar-mat", scene);
    mat.emissiveColor = color;
    pillar.material = mat;
  }

  function fighter(name, x, color, accent) {
    const root = MeshBuilder.CreateBox(name + "-root", { width: 0.01, height: 0.01, depth: 0.01 }, scene);
    root.position.x = x;
    const bodyMat = new StandardMaterial(name + "-body", scene);
    bodyMat.diffuseColor = color;
    bodyMat.emissiveColor = color.scale(0.18);
    const accentMat = new StandardMaterial(name + "-accent", scene);
    accentMat.emissiveColor = accent;
    const torso = MeshBuilder.CreateCapsule(name + "-torso", { height: 1.55, radius: 0.36 }, scene);
    torso.position.y = 1.25;
    torso.material = bodyMat;
    torso.parent = root;
    const head = MeshBuilder.CreateSphere(name + "-head", { diameter: 0.58, segments: 16 }, scene);
    head.position.y = 2.25;
    head.material = bodyMat;
    head.parent = root;
    const shoulder = MeshBuilder.CreateSphere(name + "-shoulder", { diameter: 0.55 }, scene);
    shoulder.position.set(0, 1.72, 0);
    shoulder.scaling.set(1.5, 0.7, 0.8);
    shoulder.material = accentMat;
    shoulder.parent = root;
    const armL = MeshBuilder.CreateCapsule(name + "-armL", { height: 0.95, radius: 0.14 }, scene);
    armL.position.set(-0.48, 1.25, 0.08); armL.rotation.z = -0.35; armL.material = bodyMat; armL.parent = root;
    const armR = MeshBuilder.CreateCapsule(name + "-armR", { height: 0.95, radius: 0.14 }, scene);
    armR.position.set(0.48, 1.25, 0.08); armR.rotation.z = 0.35; armR.material = bodyMat; armR.parent = root;
    const legL = MeshBuilder.CreateCapsule(name + "-legL", { height: 0.9, radius: 0.17 }, scene);
    legL.position.set(-0.22, 0.43, 0); legL.material = bodyMat; legL.parent = root;
    const legR = MeshBuilder.CreateCapsule(name + "-legR", { height: 0.9, radius: 0.17 }, scene);
    legR.position.set(0.22, 0.43, 0); legR.material = bodyMat; legR.parent = root;
    return { root, torso, armL, armR };
  }

  const p1 = fighter("joker", -2.1, new Color3(0.24,0.12,0.38), new Color3(0.7,0.12,1));
  const p2 = fighter("empress", 2.1, new Color3(0.08,0.22,0.34), new Color3(0.05,0.8,1));
  p2.root.rotation.y = Math.PI;

  const glow = MeshBuilder.CreateTorus("arena-ring", { diameter: 8.5, thickness: 0.035, tessellation: 96 }, scene);
  glow.rotation.x = Math.PI / 2;
  glow.position.y = 0.04;
  const ringMat = new StandardMaterial("ring-mat", scene);
  ringMat.emissiveColor = new Color3(0.48, 0.12, 0.85);
  glow.material = ringMat;

  let frame = 0;
  scene.onBeforeRenderObservable.add(() => {
    frame += engine.getDeltaTime() / 1000;
    p1.root.position.y = Math.sin(frame * 2.1) * 0.025;
    p2.root.position.y = Math.sin(frame * 2.1 + 1) * 0.025;
    glow.rotation.z += 0.0008;
  });

  engine.runRenderLoop(() => scene.render());
  const resize = () => engine.resize();
  window.addEventListener("resize", resize);
  return {
    scene, engine, p1, p2,
    punch(attacker, defender) {
      const arm = attacker.armR;
      const start = arm.rotation.x;
      arm.rotation.x = -1.1;
      setTimeout(() => { if (!engine.isDisposed) arm.rotation.x = start; }, 180);
      camera.radius = 9.2;
      setTimeout(() => { if (!engine.isDisposed) camera.radius = 10.8; }, 260);
    },
    dispose() { window.removeEventListener("resize", resize); scene.dispose(); engine.dispose(); }
  };
}