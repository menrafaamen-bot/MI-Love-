import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

let scene, camera, renderer, avatar, host, resizeObserver;
let clothesMaterial, hairMaterial;
let initialized = false;

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function material(color, roughness = 0.85) {
  return new THREE.MeshStandardMaterial({ color, roughness });
}

function makeAvatar() {
  const group = new THREE.Group();
  clothesMaterial = material("#a85d83");
  hairMaterial = material("#30232b");
  const skin = material("#d9a98e");
  const dark = material("#28212b");

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.29, 0.62, 5, 12), clothesMaterial);
  torso.position.y = 1.05;
  group.add(torso);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.16, 12), skin);
  neck.position.y = 1.52;
  group.add(neck);

  const face = new THREE.Mesh(new THREE.SphereGeometry(0.27, 24, 20), skin);
  face.scale.set(0.88, 1.08, 0.9);
  face.position.y = 1.78;
  group.add(face);

  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.282, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMaterial);
  hair.position.y = 1.91;
  group.add(hair);

  for (const x of [-0.095, 0.095]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), dark);
    eye.position.set(x, 1.8, 0.235);
    group.add(eye);
  }

  for (const x of [-0.13, 0.13]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.48, 12), dark);
    leg.position.set(x, 0.34, 0);
    group.add(leg);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.38, 4, 8), clothesMaterial);
    arm.position.set(x * 2.1, 1.08, 0);
    arm.rotation.z = x < 0 ? -0.12 : 0.12;
    group.add(arm);
  }
  return group;
}

function addTree(x, z, shade) {
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.05, 10), material("#76513b"));
  trunk.position.set(x, 0.5, z);
  scene.add(trunk);
  const crown = new THREE.Mesh(new THREE.SphereGeometry(0.72, 16, 12), material(shade));
  crown.position.set(x, 1.42, z);
  scene.add(crown);
}

function buildIsland() {
  scene.background = new THREE.Color("#a9cbd7");
  scene.fog = new THREE.Fog("#a9cbd7", 18, 42);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6d887d, 2.1));
  const sun = new THREE.DirectionalLight(0xffe8ca, 2.4);
  sun.position.set(-5, 10, 7);
  scene.add(sun);

  const sea = new THREE.Mesh(new THREE.PlaneGeometry(100, 100), material("#397f9b"));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -0.42;
  scene.add(sea);

  const island = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.2, 0.7, 64), material("#78a978"));
  island.position.y = -0.04;
  scene.add(island);

  const shore = new THREE.Mesh(new THREE.CylinderGeometry(6.95, 7.3, 0.18, 64), material("#d8c18f"));
  shore.position.y = -0.34;
  scene.add(shore);

  const house = new THREE.Group();
  const walls = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.5, 1.8), material("#eee0d2"));
  walls.position.y = 0.95;
  house.add(walls);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.65, 0.9, 4), material("#956176"));
  roof.position.y = 2.1;
  roof.rotation.y = Math.PI / 4;
  house.add(roof);
  house.position.set(-2, 0.28, -2);
  scene.add(house);

  for (let i = 0; i < 10; i++) {
    const angle = i * 2.4;
    addTree(Math.cos(angle) * 4.7, Math.sin(angle) * 4.7, i % 2 ? "#43855e" : "#579767");
  }

  const path = new THREE.Mesh(new THREE.CircleGeometry(1.15, 32), material("#c7ad83"));
  path.rotation.x = -Math.PI / 2;
  path.position.set(-0.8, 0.32, -1.1);
  path.scale.set(1, 2.4, 1);
  scene.add(path);
}

export function initMIWorld(element) {
  if (initialized) return;
  host = element;
  if (!host) return;
  try {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(48, host.clientWidth / Math.max(host.clientHeight, 1), 0.1, 100);
    camera.position.set(5, 5, 8);
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(host.clientWidth, host.clientHeight);
    host.replaceChildren(renderer.domElement);
    buildIsland();
    avatar = makeAvatar();
    avatar.position.set(0, 0.3, 0);
    scene.add(avatar);

    const marker = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.08, 10, 28), new THREE.MeshStandardMaterial({ color: "#f18ab8", emissive: "#4a1832" }));
    marker.position.set(1.5, 1.65, -1);
    scene.add(marker);

    initialized = true;
    const render = () => {
      if (!initialized) return;
      marker.rotation.y += 0.012;
      camera.position.x += (avatar.position.x + 5 - camera.position.x) * 0.025;
      camera.position.z += (avatar.position.z + 8 - camera.position.z) * 0.025;
      camera.lookAt(avatar.position.x, 0.8, avatar.position.z);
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
    return true;
  } catch (error) {
    host.textContent = "تعذر تشغيل المشهد ثلاثي الأبعاد على هذا الجهاز أو المتصفح.";
    console.error("MI world initialization failed", error);
    return false;
  }
}

export function moveMIAvatar(dx, dz) {
  if (!avatar) return;
  avatar.position.x = clamp(avatar.position.x + dx * 0.55, -5, 5);
  avatar.position.z = clamp(avatar.position.z + dz * 0.55, -5, 5);
  avatar.rotation.y = Math.atan2(dx, dz);
}

export function customizeMIAvatar(clothes, hair) {
  if (!avatar) return;
  clothesMaterial.color.set(clothes);
  hairMaterial.color.set(hair);
}

export function actMIAvatar(action) {
  if (!avatar) return;
  if (action === "jump") {
    avatar.position.y = 0.9;
    setTimeout(() => { if (avatar) avatar.position.y = 0.3; }, 350);
  } else if (action === "wave") {
    avatar.rotation.z = 0.3;
    setTimeout(() => { if (avatar) avatar.rotation.z = 0; }, 450);
  } else if (action === "dance") {
    avatar.rotation.y += Math.PI * 2;
  } else if (action === "sit") {
    avatar.position.y = 0.05;
    setTimeout(() => { if (avatar) avatar.position.y = 0.3; }, 1200);
  }
}
