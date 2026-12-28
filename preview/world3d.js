import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

let scene, camera, renderer, avatar, host, resizeObserver;
let clothesMaterial, hairMaterial, initialized = false;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function mat(color, roughness = 0.82, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}
function addMesh(geometry, material, position, parent = scene) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function roundedBox(w, h, d, radius, material) {
  const shape = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  shape.moveTo(x + radius, y);
  shape.lineTo(x + w - radius, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + radius);
  shape.lineTo(x + w, y + h - radius);
  shape.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  shape.lineTo(x + radius, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: radius * .45, bevelThickness: radius * .45 });
  geo.translate(0, 0, -d / 2);
  return new THREE.Mesh(geo, material);
}

function makeAvatar() {
  const root = new THREE.Group();
  clothesMaterial = mat("#263b55", .72);
  hairMaterial = mat("#211b1b", .88);
  const skin = mat("#bd8d70", .9);
  const pants = mat("#202a38", .9);
  const shoes = mat("#17191f", .65);
  const detail = mat("#d4b27a", .38, .35);

  // Adult proportions: longer legs, defined shoulders and a natural upright silhouette.
  const pelvis = addMesh(new THREE.CapsuleGeometry(.19, .18, 5, 12), pants, [0, .91, 0], root);
  pelvis.scale.set(1.05, .8, .82);
  const torso = addMesh(new THREE.CapsuleGeometry(.255, .48, 7, 16), clothesMaterial, [0, 1.38, 0], root);
  torso.scale.set(1.12, 1.08, .82);
  const collar = addMesh(new THREE.CylinderGeometry(.105, .11, .12, 20), skin, [0, 1.78, 0], root);
  const neck = addMesh(new THREE.CylinderGeometry(.075, .09, .19, 16), skin, [0, 1.77, 0], root);
  const head = addMesh(new THREE.SphereGeometry(.235, 32, 24), skin, [0, 2.04, 0], root);
  head.scale.set(.88, 1.12, .9);

  // Hair cap and side locks give the face a more finished silhouette.
  const cap = new THREE.Mesh(new THREE.SphereGeometry(.244, 32, 24, 0, Math.PI * 2, 0, Math.PI * .53), hairMaterial);
  cap.position.set(0, 2.12, -.008); cap.castShadow = true; root.add(cap);
  for (const side of [-1, 1]) {
    const lock = addMesh(new THREE.SphereGeometry(.075, 16, 12), hairMaterial, [side * .19, 2.03, -.015], root);
    lock.scale.set(.72, 1.45, .85);
  }
  // Subtle facial features.
  const eyeMat = mat("#292322", .45), browMat = mat("#342622", .9);
  for (const x of [-.083, .083]) {
    addMesh(new THREE.SphereGeometry(.018, 12, 10), eyeMat, [x, 2.055, .204], root);
    const brow = addMesh(new THREE.CapsuleGeometry(.012, .055, 3, 8), browMat, [x, 2.105, .195], root);
    brow.rotation.z = x < 0 ? -.08 : .08;
  }
  const nose = addMesh(new THREE.SphereGeometry(.025, 12, 10), skin, [0, 2.015, .218], root);
  nose.scale.set(.7, .85, .8);

  // Jacket seams and a small metal zipper.
  const zipper = addMesh(new THREE.BoxGeometry(.012, .36, .012), detail, [0, 1.42, .211], root);
  const shoulder = addMesh(new THREE.SphereGeometry(.12, 16, 12), clothesMaterial, [0, 1.66, 0], root);
  shoulder.scale.set(1.8, .55, .95);

  for (const side of [-1, 1]) {
    const leg = addMesh(new THREE.CapsuleGeometry(.083, .47, 6, 12), pants, [side * .115, .48, 0], root);
    leg.rotation.z = side * -.025;
    const shoe = addMesh(new THREE.BoxGeometry(.17, .095, .29), shoes, [side * .115, .105, .055], root);
    shoe.rotation.y = side * -.04;
    const arm = addMesh(new THREE.CapsuleGeometry(.075, .43, 6, 12), clothesMaterial, [side * .31, 1.37, 0], root);
    arm.rotation.z = side * -.13;
    const hand = addMesh(new THREE.SphereGeometry(.075, 16, 12), skin, [side * .34, 1.04, .015], root);
    hand.scale.set(.78, 1.1, .72);
  }
  return root;
}

function addTree(x, z, scale = 1, tone = 0) {
  const trunkMat = mat("#594535");
  const leafMat = [mat("#315b4b"), mat("#3d6854"), mat("#496f58")][tone % 3];
  const trunk = addMesh(new THREE.CylinderGeometry(.09 * scale, .15 * scale, 1.25 * scale, 12), trunkMat, [x, .56 * scale, z]);
  const crown = addMesh(new THREE.IcosahedronGeometry(.72 * scale, 2), leafMat, [x, 1.48 * scale, z]);
  crown.scale.set(1, 1.12, .92);
  const crown2 = addMesh(new THREE.IcosahedronGeometry(.43 * scale, 1), leafMat, [x + .34 * scale, 1.72 * scale, z + .08 * scale]);
  crown2.scale.set(.9, 1.05, .9);
}

function buildHouse() {
  const house = new THREE.Group();
  const plaster = mat("#d8d0c2"), stone = mat("#8d8274"), roofMat = mat("#394b50", .78);
  const glass = new THREE.MeshStandardMaterial({ color: "#8fb2b5", roughness: .22, metalness: .12 });
  const doorMat = mat("#49382f"), trim = mat("#eee4d5");
  addMesh(new THREE.BoxGeometry(2.55, 1.9, 2.05), plaster, [0, 1.18, 0], house);
  // Gabled roof with two clean sloping planes.
  const roofGeo = new THREE.BufferGeometry();
  const verts = new Float32Array([
    -1.48,2.12,-1.2, 0,3.02,-1.2, 0,2.12,1.2,
    0,3.02,-1.2, 1.48,2.12,-1.2, 0,2.12,1.2,
    -1.48,2.12,-1.2, 0,3.02,-1.2, -1.48,2.12,1.2,
    0,3.02,-1.2, 1.48,2.12,-1.2, 1.48,2.12,1.2
  ]);
  roofGeo.setAttribute("position", new THREE.BufferAttribute(verts, 3)); roofGeo.computeVertexNormals();
  const roof = new THREE.Mesh(roofGeo, roofMat); roof.material.side = THREE.DoubleSide; roof.castShadow = true; house.add(roof);
  // Front door, canopy, windows and frames.
  addMesh(new THREE.BoxGeometry(.62, 1.18, .07), doorMat, [0, .78, 1.06], house);
  addMesh(new THREE.SphereGeometry(.035, 12, 10), detail, [.22, .78, 1.11], house);
  for (const x of [-.78, .78]) {
    addMesh(new THREE.BoxGeometry(.55, .58, .045), trim, [x, 1.45, 1.06], house);
    addMesh(new THREE.BoxGeometry(.45, .48, .025), glass, [x, 1.45, 1.09], house);
    addMesh(new THREE.BoxGeometry(.025, .5, .025), trim, [x, 1.45, 1.11], house);
    addMesh(new THREE.BoxGeometry(.48, .025, .025), trim, [x, 1.45, 1.11], house);
  }
  const step = addMesh(new THREE.BoxGeometry(.9, .16, .38), stone, [0, .16, 1.23], house);
  house.position.set(-2.35, .25, -2.1);
  scene.add(house);
}

function buildIsland() {
  scene.background = new THREE.Color("#b8c9c7");
  scene.fog = new THREE.Fog("#b8c9c7", 24, 48);
  scene.add(new THREE.HemisphereLight(0xeaf4f3, 0x59685d, 1.8));
  const sun = new THREE.DirectionalLight(0xffe3c2, 2.6);
  sun.position.set(-7, 12, 8); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -12; sun.shadow.camera.right = 12;
  sun.shadow.camera.top = 12; sun.shadow.camera.bottom = -12;
  scene.add(sun);

  addMesh(new THREE.PlaneGeometry(100, 100), mat("#315f70"), [0, -.55, 0]).rotation.x = -Math.PI / 2;
  const island = addMesh(new THREE.CylinderGeometry(7, 7.35, .85, 96), mat("#557e60"), [0, -.08, 0]);
  const grass = addMesh(new THREE.CylinderGeometry(6.98, 7.12, .18, 96), mat("#78916c"), [0, .39, 0]);
  const shore = addMesh(new THREE.TorusGeometry(6.92, .16, 8, 96), mat("#c5ad85"), [0, .31, 0]);
  shore.rotation.x = Math.PI / 2;

  // A curved stone-and-sand walkway instead of a flat cartoon strip.
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-.6,.51,5.8), new THREE.Vector3(-1.0,.51,3.8),
    new THREE.Vector3(-.4,.51,1.8), new THREE.Vector3(-1.2,.51,.2),
    new THREE.Vector3(-2.2,.51,-1.2)
  ]);
  const path = addMesh(new THREE.TubeGeometry(curve, 48, .48, 10, false), mat("#b7a184"), [0,0,0]);
  path.scale.set(1, .16, 1);

  buildHouse();
  const treePositions = [
    [3.8,2.8,1.05,0],[4.9,-.3,.9,1],[2.6,-4.2,1.1,2],
    [-4.8,2.8,.95,1],[-4.5,-2.5,1.1,0],[.8,5.1,.8,2],
    [5.4,4.1,.78,1],[-5.6,-4.2,.82,2]
  ];
  treePositions.forEach(([x,z,s,t]) => addTree(x,z,s,t));

  // Rock garden, low shrubs and warm path lanterns.
  const rockMat = mat("#777c70");
  for (let i = 0; i < 14; i++) {
    const a = i * 2.399, r = 5.6 + (i % 3) * .25;
    const rock = addMesh(new THREE.DodecahedronGeometry(.18 + (i%2)*.08, 0), rockMat, [Math.cos(a)*r,.48,Math.sin(a)*r]);
    rock.scale.set(1.4,.7,1);
  }
  const lanternMat = new THREE.MeshStandardMaterial({color:"#e9c78a", emissive:"#6e4920", emissiveIntensity:.45});
  for (const [x,z] of [[-.9,3.2],[-.55,1.1],[-1.25,-.5]]) {
    addMesh(new THREE.CylinderGeometry(.035,.05,.42,10), mat("#4b4c46"), [x,.7,z]);
    addMesh(new THREE.SphereGeometry(.105,12,10), lanternMat, [x,.94,z]);
  }
}

export function initMIWorld(element) {
  if (initialized) return true;
  host = element;
  if (!host) return false;
  try {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(43, host.clientWidth / Math.max(host.clientHeight,1), .1, 100);
    camera.position.set(7.6, 6.1, 9.5);
    renderer = new THREE.WebGLRenderer({antialias:true, alpha:false, powerPreference:"high-performance"});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    host.replaceChildren(renderer.domElement);
    buildIsland();
    avatar = makeAvatar();
    avatar.position.set(.2,.49,.8);
    scene.add(avatar);

    const marker = addMesh(new THREE.TorusGeometry(.3,.035,12,36), mat("#d6b47a",.32,.5), [1.2,1.45,-.7]);
    marker.rotation.x = Math.PI / 2;
    initialized = true;
    const render = () => {
      if (!initialized) return;
      marker.rotation.z += .009;
      camera.position.x += (avatar.position.x + 7.6 - camera.position.x) * .022;
      camera.position.z += (avatar.position.z + 9.5 - camera.position.z) * .022;
      camera.lookAt(avatar.position.x, 1.0, avatar.position.z);
      renderer.render(scene,camera);
      requestAnimationFrame(render);
    };
    render();
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        if (!initialized) return;
        const width = host.clientWidth, height = Math.max(host.clientHeight,1);
        camera.aspect = width/height; camera.updateProjectionMatrix(); renderer.setSize(width,height);
      });
      resizeObserver.observe(host);
    }
    return true;
  } catch (error) {
    host.textContent = "تعذر تشغيل المشهد ثلاثي الأبعاد على هذا الجهاز أو المتصفح.";
    console.error("MI world initialization failed",error);
    return false;
  }
}
export function moveMIAvatar(dx,dz) {
  if (!avatar) return;
  avatar.position.x = clamp(avatar.position.x + dx*.48,-5,5);
  avatar.position.z = clamp(avatar.position.z + dz*.48,-5,5);
  avatar.rotation.y = Math.atan2(dx,dz);
}
export function customizeMIAvatar(clothes,hair) {
  if (!avatar) return;
  clothesMaterial.color.set(clothes); hairMaterial.color.set(hair);
}
export function actMIAvatar(action) {
  if (!avatar) return;
  if (action === "jump") {
    avatar.position.y += .48;
    setTimeout(()=>{if(avatar) avatar.position.y = .49;},380);
  } else if (action === "wave") {
    avatar.rotation.z = .22;
    setTimeout(()=>{if(avatar) avatar.rotation.z = 0;},500);
  } else if (action === "dance") {
    avatar.rotation.y += Math.PI*2;
  } else if (action === "sit") {
    avatar.position.y = .22;
    setTimeout(()=>{if(avatar) avatar.position.y = .49;},1300);
  }
}
