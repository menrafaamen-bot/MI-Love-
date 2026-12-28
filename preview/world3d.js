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

function addTree(x, z, shade, scale = 1) {
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.05, 10), new THREE.MeshStandardMaterial({ color: "#76513b" }));
  trunk.position.set(x, 0.5 * scale, z);
  trunk.scale.setScalar(scale);
  scene.add(trunk);
  const crown = new THREE.Mesh(new THREE.SphereGeometry(0.72, 18, 14), new THREE.MeshStandardMaterial({ color: shade, roughness: 0.9 }));
  crown.position.set(x, 1.42 * scale, z);
  crown.scale.set(scale, scale * 1.12, scale);
  scene.add(crown);
}

function buildIsland() {
  scene.background = new THREE.Color("#a9cbd7");
  scene.fog = new THREE.Fog("#a9cbd7", 20, 48);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6d887d, 1.8));
  const sun = new THREE.DirectionalLight(0xffe8ca, 2.6);
  sun.position.set(-5, 10, 7);
  sun.castShadow = true;
  scene.add(sun);

  const sea = new THREE.Mesh(new THREE.PlaneGeometry(100, 100), new THREE.MeshStandardMaterial({ color: "#397f9b", roughness: 0.38, metalness: 0.05 }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -0.42;
  scene.add(sea);

  const island = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.2, 0.7, 72), new THREE.MeshStandardMaterial({ color: "#719b68", roughness: 1 }));
  island.position.y = -0.04;
  scene.add(island);
  const shore = new THREE.Mesh(new THREE.CylinderGeometry(6.95, 7.3, 0.18, 72), new THREE.MeshStandardMaterial({ color: "#d8c18f", roughness: 1 }));
  shore.position.y = -0.34;
  scene.add(shore);

  const house = new THREE.Group();
  const walls = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.65, 1.95), new THREE.MeshStandardMaterial({ color: "#e8ded2", roughness: 0.92 }));
  walls.position.y = 0.94;
  house.add(walls);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.78, 0.98, 4), new THREE.MeshStandardMaterial({ color: "#70505d", roughness: 0.82 }));
  roof.position.y = 2.22;
  roof.rotation.y = Math.PI / 4;
  house.add(roof);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.86, 0.07), new THREE.MeshStandardMaterial({ color: "#543a35" }));
  door.position.set(0, 0.48, 1.01);
  house.add(door);
  for (const x of [-0.72, 0.72]) {
    const windowPane = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.48, 0.06), new THREE.MeshStandardMaterial({ color: "#8dc4d2", metalness: 0.18, roughness: 0.2, emissive: "#18333a" }));
    windowPane.position.set(x, 1.12, 1.01);
    house.add(windowPane);
  }
  house.position.set(-2.2, 0.28, -2.25);
  scene.add(house);

  for (let i = 0; i < 15; i++) {
    const angle = i * 2.399;
    const radius = 4.5 + (i % 3) * 0.35;
    addTree(Math.cos(angle) * radius, Math.sin(angle) * radius, i % 2 ? "#3f7858" : "#568b62", 0.82 + (i % 3) * 0.13);
  }

  const path = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.78, 48), new THREE.MeshStandardMaterial({ color: "#c7ad83", side: THREE.DoubleSide }));
  path.rotation.x = -Math.PI / 2;
  path.position.set(-0.7, 0.325, -1.15);
  scene.add(path);
  const dock = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.12, 0.65), new THREE.MeshStandardMaterial({ color: "#89664d" }));
  dock.position.set(2.6, 0.08, 3.9);
  scene.add(dock);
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
