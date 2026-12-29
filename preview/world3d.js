import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// MI character preview uses Microsoft Rocketbox avatars distributed by Avatar Studio.
// Character source: https://github.com/memoriesrohit/avatar-studio
// Rocketbox assets are MIT-licensed; see ASSET_CREDITS.md for attribution.

let scene, camera, renderer, host, resizeObserver, loadingLabel;
let primaryAvatar = null;
let proceduralIslandObjects = [];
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
  scene.background = new THREE.Color("#9ebdca");
  scene.fog = new THREE.FogExp2("#b4cbd0", 0.012);
  scene.add(new THREE.HemisphereLight(0xe7f4f5, 0x655b4b, 1.25));
  const sun = new THREE.DirectionalLight(0xffe2bd, 2.0);
  sun.position.set(-9, 15, 8); scene.add(sun);
  const fill = new THREE.DirectionalLight(0xb8d6e4, 0.42);
  fill.position.set(8, 7, -10); scene.add(fill);

  const waterMat = new THREE.MeshStandardMaterial({color:"#367f91",roughness:0.2,metalness:0.12});
  const water = new THREE.Mesh(new THREE.PlaneGeometry(180,180),waterMat);
  water.rotation.x=-Math.PI/2; water.position.y=-0.42; scene.add(water);

  const terrainSize=15.2, segments=150, positions=[], colors=[], indices=[];
  const grass=new THREE.Color("#526e4b"), sunGrass=new THREE.Color("#71845a");
  const sand=new THREE.Color("#c9b28b"), stone=new THREE.Color("#77766b");
  const hashNoise=(x,z)=>{const v=Math.sin(x*127.1+z*311.7)*43758.5453;return (v-Math.floor(v))*2-1};
  const noise=(x,z)=>{
    const ix=Math.floor(x),iz=Math.floor(z),fx=x-ix,fz=z-iz;
    const u=fx*fx*(3-2*fx),v=fz*fz*(3-2*fz);
    const a=hashNoise(ix,iz),b=hashNoise(ix+1,iz),c=hashNoise(ix,iz+1),d=hashNoise(ix+1,iz+1);
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a,b,u),THREE.MathUtils.lerp(c,d,u),v);
  };
  const heightAt=(x,z)=>{
    const radial=Math.sqrt((x/7.2)**2+(z/6.65)**2);
    const edge=1-THREE.MathUtils.smoothstep(radial,0.79,1.08);
    const rolling=noise(x*0.42,z*0.42)*0.38+Math.sin(x*0.48+z*0.18)*0.13+Math.cos(z*0.51-x*0.12)*0.11;
    const hillA=1.15*Math.exp(-(((x+2.9)**2)/7+((z+2.8)**2)/8));
    const hillB=0.72*Math.exp(-(((x-3.4)**2)/9+((z-1.9)**2)/7));
    return -0.55+edge*(0.2+rolling+hillA+hillB);
  };
  const color=new THREE.Color();
  for(let iz=0;iz<=segments;iz++){
    const z=(iz/segments-0.5)*terrainSize;
    for(let ix=0;ix<=segments;ix++){
      const x=(ix/segments-0.5)*terrainSize;
      const radial=Math.sqrt((x/7.2)**2+(z/6.65)**2),y=heightAt(x,z)+noise(x*0.7,z*0.7)*0.025;
      positions.push(x,y,z);
      if(radial>0.88||y<0.05) color.copy(sand);
      else if(y>0.82) color.copy(stone).lerp(grass,0.22);
      else color.copy(grass).lerp(sunGrass,0.25+0.18*noise(x*1.2,z*1.2));
      color.multiplyScalar(0.94+0.06*noise(x*2.4,z*2.4));
      colors.push(color.r,color.g,color.b);
      if(ix<segments&&iz<segments){const a=iz*(segments+1)+ix,b=a+segments+1;indices.push(a,b,a+1,b,b+1,a+1)}
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  geo.setIndex(indices);geo.computeVertexNormals();
  const terrainUV=[];
  for(let i=0;i<positions.length;i+=3) terrainUV.push(positions[i]/5,positions[i+2]/5);
  geo.setAttribute("uv",new THREE.Float32BufferAttribute(terrainUV,2));
  function makeSurfaceTexture(base, detail, kind="grain"){
    const canvas=document.createElement("canvas");canvas.width=canvas.height=512;
    const ctx=canvas.getContext("2d");ctx.fillStyle=base;ctx.fillRect(0,0,512,512);
    let seed=731;const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
    if(kind==="tiles"){
      for(let row=0;row<13;row++)for(let col=-1;col<9;col++){
        const x=col*68+(row%2)*34,y=row*40;
        ctx.fillStyle=detail;ctx.globalAlpha=0.22+rand()*0.18;
        ctx.beginPath();ctx.roundRect(x+3,y+3,62,34,10);ctx.fill();
        ctx.strokeStyle="#3e2924";ctx.globalAlpha=0.35;ctx.lineWidth=2;
        ctx.beginPath();ctx.roundRect(x+3,y+3,62,34,10);ctx.stroke();
      }
    }else{
      for(let i=0;i<6200;i++){
        const x=rand()*512,y=rand()*512,r=0.35+rand()*1.6;
        ctx.globalAlpha=0.035+rand()*0.09;ctx.fillStyle=rand()>0.5?detail:"#ffffff";
        ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
      }
      if(kind==="plaster"){
        ctx.globalAlpha=0.1;ctx.strokeStyle=detail;ctx.lineWidth=1;
        for(let i=0;i<90;i++){const x=rand()*512,y=rand()*512;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+rand()*18,y+rand()*5);ctx.stroke();}
      }
    }
    ctx.globalAlpha=1;
    const texture=new THREE.CanvasTexture(canvas);
    texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
    texture.colorSpace=THREE.SRGBColorSpace;
    texture.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),4);
    return texture;
  }
  const groundTexture=makeSurfaceTexture("#b9a17c","#75654c","grain");
  groundTexture.repeat.set(3,3);
  const terrain=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({vertexColors:true,map:groundTexture,roughness:1}));
  terrain.receiveShadow=true;scene.add(terrain);

  const rockMat=new THREE.MeshStandardMaterial({color:"#77766c",roughness:1});
  const darkRock=new THREE.MeshStandardMaterial({color:"#565e5a",roughness:1});
  [[-5.9,-1.4,0.1,1.1,0.65],[-5.4,1.8,0.05,0.9,0.55],[5.6,-2.3,0.02,1.2,0.7],[5.9,1.4,0.02,0.95,0.6],[-1,6,-0.04,1.4,0.55],[2,-5.8,0,1.1,0.5]].forEach(([x,z,y,sx,sy],i)=>{
    const rock=new THREE.Mesh(new THREE.DodecahedronGeometry(1,1),i%2?darkRock:rockMat);
    rock.position.set(x,y,z);rock.scale.set(sx,sy,0.72);rock.rotation.set(0.1*i,0.7*i,0.08*i);scene.add(rock);
  });

  const villa=new THREE.Group();
  const plaster=new THREE.MeshStandardMaterial({color:"#e5dfd2",roughness:0.9});
  const trim=new THREE.MeshStandardMaterial({color:"#f6f0e4",roughness:0.78});
  const timber=new THREE.MeshStandardMaterial({color:"#644b3a",roughness:0.82});
  const roofMat=new THREE.MeshStandardMaterial({color:"#454b4b",roughness:0.88});
  const glass=new THREE.MeshPhysicalMaterial({color:"#91b9c0",roughness:0.16,metalness:0.18,transparent:true,opacity:0.82});
  const warmGlass=new THREE.MeshStandardMaterial({color:"#d6a96d",emissive:"#4c2e17",emissiveIntensity:0.28});
  const body=new THREE.Mesh(new THREE.BoxGeometry(3.2,2.05,2.55),plaster);body.position.y=1.14;villa.add(body);
  const roof=new THREE.Mesh(new THREE.BoxGeometry(3.55,0.18,2.9),roofMat);roof.position.y=2.23;villa.add(roof);
  const eave=new THREE.Mesh(new THREE.BoxGeometry(3.7,0.1,3.02),timber);eave.position.y=2.12;villa.add(eave);
  const porch=new THREE.Mesh(new THREE.BoxGeometry(3.5,0.13,1.2),timber);porch.position.set(0,0.18,1.82);villa.add(porch);
  for(const x of [-1.45,-0.5,0.5,1.45]){
    const post=new THREE.Mesh(new THREE.BoxGeometry(0.075,1.85,0.075),trim);post.position.set(x,1.06,2.32);villa.add(post);
  }
  const frontGlass=new THREE.Mesh(new THREE.BoxGeometry(2.75,1.28,0.045),glass);frontGlass.position.set(0,1.34,1.292);villa.add(frontGlass);
  const door=new THREE.Mesh(new THREE.BoxGeometry(0.62,1.55,0.09),timber);door.position.set(0,0.96,1.34);villa.add(door);
  const doorGlass=new THREE.Mesh(new THREE.BoxGeometry(0.35,0.9,0.025),warmGlass);doorGlass.position.set(0,1.16,1.4);villa.add(doorGlass);
  for(const x of [-1,1]){const mullion=new THREE.Mesh(new THREE.BoxGeometry(0.045,1.22,0.07),trim);mullion.position.set(x,1.34,1.34);villa.add(mullion)}
  const chimney=new THREE.Mesh(new THREE.BoxGeometry(0.38,0.82,0.42),plaster);chimney.position.set(1.12,2.45,-0.65);villa.add(chimney);
  const stepMat=new THREE.MeshStandardMaterial({color:"#aaa69b",roughness:1});
  for(let i=0;i<3;i++){const step=new THREE.Mesh(new THREE.BoxGeometry(1.15,0.12,0.32),stepMat);step.position.set(0,0.08+i*0.12,2.7+i*0.25);villa.add(step)}
  villa.position.set(-2.6,heightAt(-2.6,-2.4)+0.03,-2.4);villa.rotation.y=-0.18;scene.add(villa);

  const trunkMat=new THREE.MeshStandardMaterial({color:"#594536",roughness:1});
  const leafMats=["#355b43","#466e4d","#5d8056","#718b5d"].map(c=>new THREE.MeshStandardMaterial({color:c,roughness:0.92}));
  function broadleaf(x,z,s=1,seed=0){
    const group=new THREE.Group();group.position.set(x,heightAt(x,z),z);group.scale.setScalar(s);
    const trunk=new THREE.Mesh(new THREE.CylinderGeometry(0.12,0.22,2.5,10),trunkMat);trunk.position.y=1.2;group.add(trunk);
    for(let b=0;b<4;b++){const a=b*Math.PI/2+seed,branch=new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.075,0.95,7),trunkMat);branch.position.set(Math.cos(a)*0.35,1.85,Math.sin(a)*0.35);branch.rotation.z=Math.cos(a)*-0.65;branch.rotation.x=Math.sin(a)*0.65;group.add(branch)}
    for(let j=0;j<34;j++){
      const a=j*2.399+seed,r=0.22+(j%6)*0.115;
      const leaf=new THREE.Mesh(new THREE.SphereGeometry(0.34+(j%3)*0.035,12,9),leafMats[(j+seed)%leafMats.length|0]);
      leaf.position.set(Math.cos(a)*r,1.82+(j%7)*0.17,Math.sin(a)*r);
      leaf.scale.set(1.38,0.48,0.72);
      leaf.rotation.y=a;leaf.rotation.z=Math.cos(a)*0.16;
      group.add(leaf);
    }
    scene.add(group);
  }
  [[-5,-3.4,1,1],[-5.2,0.6,0.88,2],[-4,4.1,1.08,3],[1,-5.2,0.88,2],[4.8,-4,1.05,4],[5,0.5,0.92,1],[4.2,4.4,0.86,3],[-1,5.1,0.92,2]].forEach(p=>broadleaf(...p));

  // Natural palm fronds built as tapered curved leaf blades, not oversized cones.
  const palmMat=new THREE.MeshStandardMaterial({color:"#557b55",side:THREE.DoubleSide,roughness:0.92});
  function palm(x,z,s=1){
    const group=new THREE.Group();group.position.set(x,heightAt(x,z),z);group.scale.setScalar(s);
    const stem=new THREE.Mesh(new THREE.CylinderGeometry(0.065,0.12,2.55,10),trunkMat);
    stem.position.y=1.25;stem.rotation.z=-0.07;group.add(stem);
    for(let i=0;i<11;i++){
      const a=i*Math.PI*2/11, len=1.65+(i%3)*0.12;
      const points=[];
      for(let k=0;k<=8;k++){
        const t=k/8, radial=0.12+len*t, drop=0.18+0.52*t*t;
        points.push(new THREE.Vector3(Math.cos(a)*radial,2.48-drop,Math.sin(a)*radial));
      }
      const curve=new THREE.CatmullRomCurve3(points);
      const verts=[],faces=[];
      for(let k=0;k<=8;k++){
        const t=k/8,p=curve.getPoint(t),w=0.13*Math.sin(Math.PI*t)*(1-0.35*t);
        const side=new THREE.Vector3(-Math.sin(a),0,Math.cos(a)).multiplyScalar(w);
        verts.push(p.x+side.x,p.y+side.y,p.z+side.z,p.x-side.x,p.y-side.y,p.z-side.z);
        if(k<8){const q=k*2;faces.push(q,q+1,q+2,q+1,q+3,q+2)}
      }
      const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(verts,3));g.setIndex(faces);g.computeVertexNormals();
      const frond=new THREE.Mesh(g,palmMat);group.add(frond);
    }
    scene.add(group);
  }
  palm(5.7,2.8,0.78);palm(-5.6,2.8,0.72);palm(2.8,5.25,0.66);

  const shrubMat=new THREE.MeshStandardMaterial({color:"#496b4d",roughness:1});
  for(let i=0;i<36;i++){const a=i*2.399,r=3.7+(i%5)*0.42,x=Math.cos(a)*r,z=Math.sin(a)*r;if(Math.hypot(x+2.6,z+2.4)<2.4)continue;const shrub=new THREE.Mesh(new THREE.IcosahedronGeometry(0.25+(i%3)*0.07,1),shrubMat);shrub.position.set(x,heightAt(x,z)+0.18,z);shrub.scale.set(1.25,0.8,1);scene.add(shrub)}
  // Low, gently winding sandy footpath that follows the terrain surface.
  const pathPoints=[
    [-1.55,-1.45],[-0.95,-0.75],[-0.15,0.0],[0.65,0.75],[1.45,1.55],[2.35,2.55]
  ];
  const pathVerts=[],pathIndices=[];
  for(let i=0;i<pathPoints.length;i++){
    const [x,z]=pathPoints[i],prev=pathPoints[Math.max(0,i-1)],next=pathPoints[Math.min(pathPoints.length-1,i+1)];
    const dx=next[0]-prev[0],dz=next[1]-prev[1],len=Math.hypot(dx,dz)||1;
    const nx=-dz/len,nz=dx/len,w=0.42;
    for(const side of [-1,1]){
      const px=x+nx*w*side,pz=z+nz*w*side;
      pathVerts.push(px,heightAt(px,pz)+0.035,pz);
    }
    if(i<pathPoints.length-1){const a=i*2;pathIndices.push(a,a+1,a+2,a+1,a+3,a+2)}
  }
  const pathGeo=new THREE.BufferGeometry();
  pathGeo.setAttribute("position",new THREE.Float32BufferAttribute(pathVerts,3));pathGeo.setIndex(pathIndices);pathGeo.computeVertexNormals();
  scene.add(new THREE.Mesh(pathGeo,new THREE.MeshStandardMaterial({color:"#b9a17c",roughness:1,side:THREE.DoubleSide})));

  const deckMat=new THREE.MeshStandardMaterial({color:"#76563e",roughness:0.88});
  const deck=new THREE.Mesh(new THREE.BoxGeometry(2.5,0.16,1.2),deckMat);deck.position.set(2.6,heightAt(2.6,4.1)+0.1,4.1);scene.add(deck);
  for(const x of [1.55,3.65])for(const z of [3.65,4.55]){const post=new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.055,0.9,8),deckMat);post.position.set(x,deck.position.y-0.35,z);scene.add(post)}
  const lampMat=new THREE.MeshStandardMaterial({color:"#e5b978",emissive:"#a86b2d",emissiveIntensity:0.5});
  for(const x of [-3.8,0.1,3.4]){const lamp=new THREE.Mesh(new THREE.SphereGeometry(0.09,12,10),lampMat);lamp.position.set(x,heightAt(x,1.8)+1.05,1.8);scene.add(lamp)}

  const sunDisc=new THREE.Mesh(new THREE.SphereGeometry(1.05,24,18),new THREE.MeshBasicMaterial({color:"#f6d9ad"}));
  sunDisc.position.set(-15,13,-28);scene.add(sunDisc);
  const cloudMat=new THREE.MeshStandardMaterial({color:"#eef1ed",roughness:1});
  [[-13,10,-17],[7,12,-23],[17,9,-12]].forEach(([x,y,z],i)=>{const cloud=new THREE.Group();for(let j=0;j<5;j++){const puff=new THREE.Mesh(new THREE.SphereGeometry(1+(j%2)*0.25,14,10),cloudMat);puff.position.set(j*0.95,Math.sin(j*1.7)*0.24,Math.cos(j)*0.25);puff.scale.y=0.52;cloud.add(puff)}cloud.position.set(x,y,z);cloud.scale.setScalar(0.8+i*0.12);scene.add(cloud)});
  // Self-contained material pass: subtle plaster grain and a pitched terracotta roof.
  const plasterTexture=makeSurfaceTexture("#e5dfd2","#a99f8e","plaster");
  plasterTexture.repeat.set(2,2);
  plaster.map=plasterTexture;plaster.needsUpdate=true;
  const tileTexture=makeSurfaceTexture("#9b5541","#e2a07a","tiles");
  tileTexture.repeat.set(1.8,1.6);
  roof.visible=false;
  const tileMaterial=new THREE.MeshStandardMaterial({map:tileTexture,color:"#d4a08a",roughness:0.92});
  const roofLeft=new THREE.Mesh(new THREE.BoxGeometry(3.82,0.16,1.72),tileMaterial);
  roofLeft.position.set(0,2.62,-0.66);roofLeft.rotation.x=-0.43;villa.add(roofLeft);
  const roofRight=new THREE.Mesh(new THREE.BoxGeometry(3.82,0.16,1.72),tileMaterial);
  roofRight.position.set(0,2.62,0.66);roofRight.rotation.x=0.43;villa.add(roofRight);
  const ridge=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.09,3.9,10),tileMaterial);
  ridge.rotation.z=Math.PI/2;ridge.position.set(0,3.0,0);villa.add(ridge);
  for(const side of [-1,1]){
    const fascia=new THREE.Mesh(new THREE.BoxGeometry(3.9,0.13,0.12),timber);
    fascia.position.set(0,2.15,side*1.5);villa.add(fascia);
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
