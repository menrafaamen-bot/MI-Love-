import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// MI character preview uses Microsoft Rocketbox avatars distributed by Avatar Studio.
// Character source: https://github.com/memoriesrohit/avatar-studio
// Rocketbox assets are MIT-licensed; see ASSET_CREDITS.md for attribution.

let scene, camera, renderer, host, resizeObserver, loadingLabel;
let primaryAvatar = null;
let avatars = [];
let mixers = [];
let initialized = false;
let clock;
const loader = new GLTFLoader();
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function makeFallback(color = "#a85d83") {
  const group = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: "#d9a98e", roughness: 0.8 });
  const clothes = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
  const dark = new THREE.MeshStandardMaterial({ color: "#28212b" });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.29, 0.62, 5, 12), clothes);
  torso.position.y = 1.05;
  group.add(torso);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.27, 24, 20), skin);
  face.position.y = 1.78;
  group.add(face);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.282, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.58), dark);
  hair.position.y = 1.91;
  group.add(hair);
  for (const x of [-0.13, 0.13]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.48, 12), dark);
    leg.position.set(x, 0.34, 0);
    group.add(leg);
  }
  return group;
}

function makeMaterialCopies(root) {
  root.traverse((node) => {
    if (!node.isMesh || !node.material) return;
    if (Array.isArray(node.material)) node.material = node.material.map((m) => m.clone());
    else node.material = node.material.clone();
  });
}

function fitModel(root) {
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const height = Math.max(size.y, 0.01);
  const scale = 1.78 / height;
  root.scale.setScalar(scale);
  root.position.x -= center.x * scale;
  root.position.z -= center.z * scale;
  root.position.y -= bounds.min.y * scale;
}

function setAvatarColors(root, clothes, hair) {
  root.traverse((node) => {
    if (!node.isMesh || !node.material) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of materials) {
      const name = (mat.name || "").toLowerCase();
      if (!mat.color) continue;
      if (/(hair|brow)/.test(name)) mat.color.set(hair);
      else if (/(skin|face|head|eye|lash|teeth)/.test(name)) continue;
      else mat.color.set(clothes);
    }
  });
}

function playClip(entry, wanted, oneShot = false) {
  if (!entry?.mixer || !entry?.clips?.length) return false;
  const clip = entry.clips.find((c) => c.name.toLowerCase().includes(wanted.toLowerCase()));
  if (!clip) return false;
  const action = entry.mixer.clipAction(clip);
  action.reset();
  action.setLoop(oneShot ? THREE.LoopOnce : THREE.LoopRepeat, oneShot ? 1 : Infinity);
  action.clampWhenFinished = oneShot;
  action.fadeIn(0.18).play();
  if (entry.currentAction && entry.currentAction !== action) {
    entry.currentAction.crossFadeTo(action, 0.18, false);
  }
  entry.currentAction = action;
  if (oneShot) {
    const onFinished = (event) => {
      if (event.action !== action) return;
      entry.mixer.removeEventListener("finished", onFinished);
      const idle = entry.clips.find((c) => /idle|standing/i.test(c.name));
      if (idle) {
        const next = entry.mixer.clipAction(idle);
        next.reset().fadeIn(0.2).play();
        action.fadeOut(0.15);
        entry.currentAction = next;
      }
    };
    entry.mixer.addEventListener("finished", onFinished);
  }
  return true;
}

function addTree(x, z, shade, scale = 1, variant = 0) {
  const bark = new THREE.MeshStandardMaterial({ color: "#76513b", roughness: 1 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.17, 1.45, 9), bark);
  trunk.position.set(x, 0.68 * scale, z);
  trunk.scale.setScalar(scale);
  trunk.rotation.z = (variant % 2 ? 1 : -1) * 0.055;
  scene.add(trunk);

  const foliage = new THREE.MeshStandardMaterial({ color: shade, roughness: 0.94 });
  const light = new THREE.MeshStandardMaterial({ color: variant % 2 ? "#6f9b69" : "#78a36f", roughness: 1 });
  const crown = new THREE.Group();
  const main = new THREE.Mesh(new THREE.IcosahedronGeometry(0.78, 2), foliage);
  main.scale.set(1, 1.12, 0.92);
  main.position.y = 1.82;
  crown.add(main);
  for (const [ox, oy, oz, s] of [[-0.43,1.62,0.12,0.58],[0.38,1.72,-0.08,0.62],[0.05,2.22,0.2,0.53]]) {
    const clump = new THREE.Mesh(new THREE.IcosahedronGeometry(0.58, 1), light);
    clump.position.set(ox, oy, oz);
    clump.scale.set(s, s * 0.92, s);
    crown.add(clump);
  }
  crown.position.set(x, 0, z);
  crown.scale.setScalar(scale);
  scene.add(crown);
}

function addBush(x, z, scale = 1) {
  const material = new THREE.MeshStandardMaterial({ color: "#477a52", roughness: 1 });
  const group = new THREE.Group();
  for (const [px, py, pz, s] of [[0,0.28,0,0.48],[-0.3,0.2,0.08,0.34],[0.28,0.2,-0.06,0.36]]) {
    const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 1), material);
    leaf.position.set(px, py, pz);
    group.add(leaf);
  }
  group.position.set(x, 0.03, z);
  group.scale.setScalar(scale);
  scene.add(group);
}

function addFlower(x, z, color) {
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.22, 5), new THREE.MeshStandardMaterial({ color: "#47764a" }));
  stem.position.set(x, 0.12, z);
  scene.add(stem);
  const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 7), new THREE.MeshStandardMaterial({ color, roughness: 0.65 }));
  bloom.position.set(x, 0.25, z);
  scene.add(bloom);
}

function buildIsland() {
  scene.background = new THREE.Color("#b8d8e2");
  scene.fog = new THREE.Fog("#b8d8e2", 23, 58);
  scene.add(new THREE.HemisphereLight(0xeaf7ff, 0x71836a, 1.65));
  const sun = new THREE.DirectionalLight(0xffedcf, 2.25);
  sun.position.set(-7, 12, 8);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xc4e5ff, 0.55);
  fill.position.set(8, 5, -6);
  scene.add(fill);

  const seaMat = new THREE.MeshStandardMaterial({ color: "#3e91aa", roughness: 0.24, metalness: 0.08 });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(120, 120, 1, 1), seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -0.48;
  scene.add(sea);

  // Softly irregular island top instead of a flat green cylinder.
  const positions = [], colors = [], indices = [];
  const rings = 12, segments = 96, radius = 7.05;
  for (let ring = 0; ring <= rings; ring++) {
    const t = ring / rings;
    for (let i = 0; i <= segments; i++) {
      const a = i / segments * Math.PI * 2;
      const wobble = 1 + 0.018 * Math.sin(a * 5) + 0.012 * Math.cos(a * 9);
      const r = radius * t * wobble;
      const edgeLift = Math.pow(t, 5) * (0.05 + 0.035 * Math.sin(a * 4));
      const y = 0.02 + edgeLift + 0.018 * Math.sin(a * 3 + t * 5) * t;
      positions.push(Math.cos(a) * r, y, Math.sin(a) * r);
      const shade = 0.91 + 0.06 * Math.sin(a * 4 + t * 7);
      colors.push(0.34 * shade, 0.56 * shade, 0.31 * shade);
    }
  }
  for (let ring = 0; ring < rings; ring++) {
    for (let i = 0; i < segments; i++) {
      const a = ring * (segments + 1) + i;
      const b = a + segments + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const terrainGeometry = new THREE.BufferGeometry();
  terrainGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  terrainGeometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  terrainGeometry.setIndex(indices);
  terrainGeometry.computeVertexNormals();
  const terrain = new THREE.Mesh(terrainGeometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  scene.add(terrain);

  const islandBase = new THREE.Mesh(
    new THREE.CylinderGeometry(6.95, 7.2, 0.78, 96, 1),
    new THREE.MeshStandardMaterial({ color: "#776b52", roughness: 1 })
  );
  islandBase.position.y = -0.34;
  scene.add(islandBase);
  const beach = new THREE.Mesh(
    new THREE.RingGeometry(6.35, 7.02, 96),
    new THREE.MeshStandardMaterial({ color: "#dfc99b", roughness: 1, side: THREE.DoubleSide })
  );
  beach.rotation.x = -Math.PI / 2;
  beach.position.y = 0.035;
  scene.add(beach);

  // House with warm plaster, timber trim, a porch and roof details.
  const house = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: "#e8ddca", roughness: 0.96 });
  const trimMat = new THREE.MeshStandardMaterial({ color: "#f4ead8", roughness: 0.9 });
  const woodMat = new THREE.MeshStandardMaterial({ color: "#74503d", roughness: 0.9 });
  const walls = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.65, 1.95), wallMat);
  walls.position.y = 0.94;
  house.add(walls);
  const roofMat = new THREE.MeshStandardMaterial({ color: "#8b5550", roughness: 0.88 });
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.82, 0.98, 4), roofMat);
  roof.position.y = 2.22;
  roof.rotation.y = Math.PI / 4;
  house.add(roof);
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.86, 0.34), new THREE.MeshStandardMaterial({ color: "#a66c5e", roughness: 1 }));
  chimney.position.set(0.62, 2.28, -0.38);
  house.add(chimney);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.9, 0.08), woodMat);
  door.position.set(0, 0.53, 1.01);
  house.add(door);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), new THREE.MeshStandardMaterial({ color: "#d5b16d", metalness: 0.65, roughness: 0.3 }));
  knob.position.set(0.15, 0.52, 1.07);
  house.add(knob);
  for (const x of [-0.72, 0.72]) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.6, 0.09), trimMat);
    frame.position.set(x, 1.12, 1.015);
    house.add(frame);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.48, 0.035), new THREE.MeshStandardMaterial({ color: "#8ec8d5", roughness: 0.18, metalness: 0.12, emissive: "#18333a" }));
    pane.position.set(x, 1.12, 1.07);
    house.add(pane);
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.5, 0.04), trimMat);
    cross.position.set(x, 1.12, 1.1);
    house.add(cross);
  }
  const step = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.14, 0.42), new THREE.MeshStandardMaterial({ color: "#c4b39b", roughness: 1 }));
  step.position.set(0, 0.12, 1.18);
  house.add(step);
  const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.12, 0.65), woodMat);
  porchRoof.position.set(0, 1.5, 1.24);
  house.add(porchRoof);
  for (const x of [-0.55, 0.55]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.95, 8), trimMat);
    post.position.set(x, 0.98, 1.48);
    house.add(post);
  }
  house.position.set(-2.2, 0.08, -2.25);
  scene.add(house);

  const treeData = [
    [-4.8,-2.9,"#477d57",1.05],[-5.2,0.1,"#568b61",0.9],[-3.9,3.5,"#477b55",1.08],
    [-1.2,-5.1,"#568a5e",0.88],[1.8,-4.9,"#477b56",1.02],[4.8,-3.2,"#56885c",1.12],
    [5.1,0.4,"#477b56",1.02],[4.2,4.4,"#56865b",0.9],[-2.8,4.8,"#477b56",0.92]
  ];
  treeData.forEach((item, i) => addTree(item[0], item[1], item[2], item[3], i));
  [[-4.2,-1.5],[-3.2,3.1],[3.5,-2.2],[4.2,2.6],[1.8,4.8]].forEach((p,i) => addBush(p[0],p[1],0.8+(i%2)*0.2));

  // Curved sandy footpath leading from the house to the garden.
  const pathCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.3,0.055,-1.1),
    new THREE.Vector3(-0.7,0.055,-0.45),
    new THREE.Vector3(0.25,0.055,0.25),
    new THREE.Vector3(1.0,0.055,1.35),
    new THREE.Vector3(1.7,0.055,2.55)
  ]);
  const path = new THREE.Mesh(
    new THREE.TubeGeometry(pathCurve, 48, 0.34, 8, false),
    new THREE.MeshStandardMaterial({ color: "#c9ae80", roughness: 1 })
  );
  scene.add(path);

  for (const [x,z,color] of [[-3.7,0.8,"#e8c1cc"],[-3.4,1.15,"#f0d58a"],[3.3,-0.7,"#e8c1cc"],[2.8,3.1,"#f0d58a"],[-1.5,4.1,"#d9c3e8"],[0.8,4.4,"#e8c1cc"]]) addFlower(x,z,color);

  // Small wooden lookout deck near the water.
  const dock = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.14, 0.82), woodMat);
  dock.position.set(2.65, 0.02, 4.15);
  scene.add(dock);
  for (const x of [1.95,3.35]) {
    for (const z of [3.85,4.45]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055,0.06,0.7,8),woodMat);
      post.position.set(x,-0.22,z);
      scene.add(post);
    }
  }
}
async function loadPartner(url, label, x, color) {
  try {
    let gltf;
    try {
      gltf = await loader.loadAsync(url);
    } catch (firstError) {
      // Retry through jsDelivr in case raw.githubusercontent.com is blocked or interrupted.
      const mirrorUrl = url.replace(
        "https://raw.githubusercontent.com/memoriesrohit/avatar-studio/main/",
        "https://cdn.jsdelivr.net/gh/memoriesrohit/avatar-studio@main/"
      );
      gltf = await loader.loadAsync(mirrorUrl);
    }
    const root = gltf.scene;
    makeMaterialCopies(root);
    fitModel(root);
    root.position.x += x;
    root.position.y = 0.31;
    root.traverse((node) => {
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
      }
    });
    scene.add(root);
    const mixer = new THREE.AnimationMixer(root);
    const entry = { root, mixer, clips: gltf.animations || [], currentAction: null, label };
    mixers.push(mixer);
    avatars.push(entry);
    const idle = entry.clips.find((c) => /idle|standing/i.test(c.name));
    if (idle) playClip(entry, idle.name);
    else if (entry.clips[0]) playClip(entry, entry.clips[0].name);
    return entry;
  } catch (error) {
    console.warn("MI character asset failed to load:", label, error);
    if (loadingLabel) {
      const reason = error?.message || error?.name || String(error);
      loadingLabel.textContent = "تعذر تحميل " + label + " — " + reason + " — تم عرض نموذج مؤقت.";
      loadingLabel.style.background = "rgba(120,35,55,.94)";
      loadingLabel.style.position = "absolute";
      loadingLabel.style.top = "8px";
      loadingLabel.style.left = "8px";
      loadingLabel.style.right = "8px";
      loadingLabel.style.whiteSpace = "normal";
      loadingLabel.style.lineHeight = "1.5";
    }
    const fallback = makeFallback(color);
    fallback.position.set(x, 0.31, 0);
    scene.add(fallback);
    const entry = { root: fallback, mixer: null, clips: [], currentAction: null, label, fallback: true };
    avatars.push(entry);
    return entry;
  }
}

export async function initMIWorld(element) {
  if (initialized) return true;
  host = element;
  if (!host) return false;
  try {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(42, host.clientWidth / Math.max(host.clientHeight, 1), 0.1, 100);
    camera.position.set(5, 5.1, 9.5);
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.shadowMap.enabled = false;
    host.replaceChildren(renderer.domElement);

    loadingLabel = document.createElement("div");
    loadingLabel.textContent = "نحضّر شخصيات عالم MI…";
    Object.assign(loadingLabel.style, {
      position: "absolute", top: "12px", left: "12px", right: "12px",
      padding: "10px 14px", borderRadius: "12px", background: "rgba(20,25,35,.78)",
      color: "#fff", fontSize: "13px", textAlign: "center", zIndex: "2", pointerEvents: "none"
    });
    host.style.position = "relative";
    host.appendChild(loadingLabel);

    buildIsland();
    clock = new THREE.Clock();
    initialized = true;

    const render = () => {
      if (!initialized) return;
      const delta = Math.min(clock.getDelta(), 0.05);
      mixers.forEach((mixer) => mixer.update(delta));
      camera.lookAt(0, 0.95, 0);
      renderer.render(scene, camera);
      requestAnimationFrame(render);
    };
    render();

    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        if (!initialized) return;
        const width = host.clientWidth;
        const height = Math.max(host.clientHeight, 1);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height);
      });
      resizeObserver.observe(host);
    }

    // Load sequentially to reduce peak memory and network pressure on Android phones.
    loadingLabel.textContent = "نحمّل الشخصية الأولى…";
    primaryAvatar = await loadPartner(
      "https://raw.githubusercontent.com/memoriesrohit/avatar-studio/main/models/aisha_formal.glb",
      "MI partner one", -0.9, "#a85d83"
    );
    loadingLabel.textContent = "نحمّل الشخصية الثانية…";
    await loadPartner(
      "https://raw.githubusercontent.com/memoriesrohit/avatar-studio/main/models/daniel_formal.glb",
      "MI partner two", 0.9, "#486b91"
    );
    if (avatars.some((avatar) => avatar.fallback)) {
      loadingLabel.textContent = "لم يتم تحميل الشخصيات الأصلية. أرسل صورة هذه الرسالة حتى نصلح السبب.";
      loadingLabel.style.background = "rgba(120,35,55,.94)";
      loadingLabel.style.whiteSpace = "normal";
      loadingLabel.style.lineHeight = "1.5";
    } else {
      loadingLabel.remove();
    }
    return true;
  } catch (error) {
    console.error("MI world initialization failed", error);
    if (host) host.textContent = "تعذر تشغيل العالم ثلاثي الأبعاد. حاول تحديث الصفحة.";
    initialized = false;
    return false;
  }
}

export function moveMIAvatar(dx, dz) {
  if (!primaryAvatar?.root) return;
  const root = primaryAvatar.root;
  root.position.x = clamp(root.position.x + dx * 0.35, -4.5, 4.5);
  root.position.z = clamp(root.position.z + dz * 0.35, -4.5, 4.5);
  if (Math.abs(dx) + Math.abs(dz) > 0) {
    root.rotation.y = Math.atan2(dx, dz);
    playClip(primaryAvatar, "Walk");
  } else {
    playClip(primaryAvatar, "Idle");
  }
}

export function customizeMIAvatar(clothes, hair) {
  if (!primaryAvatar?.root) return;
  setAvatarColors(primaryAvatar.root, clothes, hair);
}

export function actMIAvatar(action) {
  if (!primaryAvatar?.root) return;
  const names = { wave: "Wave", cheer: "Cheer", clap: "Clap", think: "Think", laugh: "Laugh", talk: "Talk" };
  const wanted = names[action];
  if (wanted && !playClip(primaryAvatar, wanted, true)) {
    // No fabricated animation: the imported character keeps its current idle pose if a clip is absent.
    console.info("MI animation not present in this character:", wanted);
  }
}
