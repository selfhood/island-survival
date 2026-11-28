// 3D 월드: 지형·바다·하늘·식생·장소 표식·날씨/낮밤/모닥불/멧돼지 연출.
// 게임 규칙은 전혀 없다 — 서버가 보낸 '상태'를 눈에 보이는 장면으로 바꿔 줄 뿐이다.
import * as THREE from "../vendor/three.module.min.js";

const { Color, Vector3, Group, Mesh } = THREE;

// 장소 좌표(월드 단위). 섬을 만들 때마다(configureIsland) 시드에 맞게 바뀐다. 시드 0은 예전의 고정된 섬이다.
export const PLACES = {
  beach: { x: 0, z: 25, label: "해변" },
  jungle: { x: 0, z: 0, label: "밀림" },
  reef: { x: 32, z: 17, label: "암초" },
  cave: { x: -29, z: -3, label: "동굴" },
  cliff: { x: 0, z: -24, label: "절벽" },
};
export const LINKS = [["beach", "jungle"], ["beach", "reef"], ["jungle", "reef"], ["jungle", "cave"], ["jungle", "cliff"]];
export const WALK_MIN = -0.35; // 이보다 깊은 물에는 들어갈 수 없다
export const WORLD_R = 52;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const gauss = (x, z, cx, cz, r) => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * r * r));
const noise2 = (x, z) => Math.sin(x * 0.21 + 1.3) * Math.cos(z * 0.17 - 0.7) * 0.5 + Math.sin(x * 0.47 + z * 0.31) * 0.25 + Math.sin(x * 0.11 - z * 0.13 + 2) * 0.25;
function rng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── 무작위 섬 ──
// 섬은 '기본 배치'(해변 남쪽·밀림 중앙·암초 동쪽·동굴 서쪽·절벽 북쪽)를 시드로 회전·변형해 만든다.
// 모든 지형 함수는 기본 좌표계(classic)에서 계산하고, toW/toL로 월드 좌표와 오간다.
const BASE_PLACES = { beach: [0, 25], jungle: [0, 0], reef: [32, 17], cave: [-29, -3], cliff: [0, -24] };
let ISL = null;
export const islandInfo = () => ISL;
export const toW = (lx, lz) => {
  const c = Math.cos(ISL.phi), s = Math.sin(ISL.phi), dx = lx, dz = lz - 3;
  return [dx * c + dz * s, -dx * s + dz * c + 3];
};
export const toL = (x, z) => {
  const c = Math.cos(ISL.phi), s = Math.sin(ISL.phi), dx = x, dz = z - 3;
  return [dx * c - dz * s, dx * s + dz * c + 3];
};
// 기본 좌표계 높이 함수: 타원형 섬(+해안선 굴곡) + 가운데 밀림 언덕 + 산(절벽) + 바위산(동굴) + 암초 여울 + 작은 언덕들
function heightC(x, z) {
  const I = ISL;
  let wob = 1;
  if (I.wob.length) { const th = Math.atan2(z - 3, x); for (const w of I.wob) wob += w.a * Math.sin(w.k * th + w.p); }
  const d = Math.hypot(x / I.rx, (z - 3) / I.rz) / wob;
  const isl = 1 - smooth(0.6, 1.0, d);
  let h = -3.2 + isl * 4.4 + isl * noise2(x + I.nx, z + I.nz) * 0.35;
  h += smooth(26, 4, Math.hypot(x, z)) * 2.4 * isl;
  h += gauss(x, z, I.mtn.x, I.mtn.z, I.mtn.r) * I.mtn.a;
  h += gauss(x, z, I.hill.x, I.hill.z, I.hill.r) * I.hill.a;
  h += gauss(x, z, I.shoal.x, I.shoal.z, I.shoal.r) * I.shoal.a;
  for (const b of I.bumps) h += gauss(x, z, b.x, b.z, b.r) * b.a * isl;
  if (I.islet) h += gauss(x, z, I.islet.x, I.islet.z, I.islet.r) * I.islet.a;
  return h;
}
export function configureIsland(seed = 0) {
  seed = Number(seed) > 0 ? Math.floor(Number(seed)) : 0;
  const classic = !seed;
  const r = rng(classic ? 1 : (seed * 2654435761) >>> 0);
  const J = (a) => (classic ? 0 : (r() * 2 - 1) * a);
  const U = (a, b) => (classic ? null : a + r() * (b - a));
  const pc = {};
  for (const [k, [bx, bz]] of Object.entries(BASE_PLACES)) pc[k] = [bx + J(2.2), bz + J(2.2)];
  ISL = {
    seed, classic,
    phi: classic ? 0 : r() * Math.PI * 2,
    rx: classic ? 41 : U(37, 45), rz: classic ? 35 : U(32.5, 38),
    wob: classic ? [] : [{ k: 2 + Math.floor(r() * 2), a: 0.03 + r() * 0.05, p: r() * 6.28 }, { k: 3 + Math.floor(r() * 3), a: 0.02 + r() * 0.035, p: r() * 6.28 }, { k: 5 + Math.floor(r() * 3), a: 0.012 + r() * 0.02, p: r() * 6.28 }],
    nx: classic ? 0 : r() * 100, nz: classic ? 0 : r() * 100,
    mtn: { x: pc.cliff[0], z: pc.cliff[1] - 3, r: classic ? 9.5 : U(8, 11), a: classic ? 13 : U(11, 15) },
    hill: { x: pc.cave[0] - 8, z: pc.cave[1], r: classic ? 7.5 : U(6.5, 9), a: classic ? 10 : U(8.5, 12) },
    shoal: { x: pc.reef[0] + 2, z: pc.reef[1] + 1, r: classic ? 6.5 : U(5.5, 8), a: classic ? 4.2 : U(3.8, 5) },
    bumps: [], islet: null, places: pc,
    bamboo: classic ? [-12, 7] : [-12 + J(3), 7 + J(3)],
  };
  if (!classic) {
    // 외딴 작은 언덕 몇 개와 먼 바다의 작은 모래섬
    const spots = [[-14, 13], [15, -10], [-10, -14], [18, 6], [-18, -9], [10, 14]];
    for (let i = 0; i < 3; i++) { const [bx, bz] = spots[Math.floor(r() * spots.length)]; ISL.bumps.push({ x: bx + J(4), z: bz + J(4), r: U(3.5, 6), a: U(1.2, 2.8) }); }
    const a = r() * Math.PI * 2, dist = 47 + r() * 6;
    ISL.islet = { x: Math.cos(a) * dist, z: 3 + Math.sin(a) * dist * 0.8, r: U(2.6, 3.8), a: U(4.6, 5.4) };
  }
  // 장소 중심이 물 위에 놓이지 않도록 섬 중심 쪽으로 조금씩 당긴다
  for (const k of Object.keys(pc)) {
    for (let i = 0; i < 30 && heightC(pc[k][0], pc[k][1]) < (k === "reef" ? 0.2 : 0.8); i++) { pc[k][0] *= 0.96; pc[k][1] = 3 + (pc[k][1] - 3) * 0.96; }
  }
  for (const k of Object.keys(PLACES)) { const [x, z] = toW(pc[k][0], pc[k][1]); PLACES[k].x = x; PLACES[k].z = z; }
  return ISL;
}
export function heightAt(x, z) {
  const [lx, lz] = toL(x, z);
  return heightC(lx, lz);
}
const rockinessC = (x, z) => Math.max(smooth(0.08, 0.5, gauss(x, z, ISL.mtn.x, ISL.mtn.z, ISL.mtn.r)), smooth(0.1, 0.5, gauss(x, z, ISL.hill.x, ISL.hill.z, ISL.hill.r)), smooth(0.1, 0.5, gauss(x, z, ISL.shoal.x, ISL.shoal.z, ISL.shoal.r)));
const rockiness = (x, z) => { const [lx, lz] = toL(x, z); return rockinessC(lx, lz); };
configureIsland(0);

const C = (hex) => new Color(hex);
const SAND = C(0xe9d7a6), WET = C(0xc2aa76), GRASS = C(0x4aa06a), JUNGLE = C(0x24704a), ROCK = C(0x8e949c), SEABED = C(0xbfae86), DEEP = C(0x2a5a6e), FOAM = C(0xffffff);
function terrainColor(x, z, h, out) {
  if (h < 0) out.copy(SEABED).lerp(DEEP, smooth(0, -3.2, h));
  else if (h < 0.7) out.copy(WET).lerp(SAND, smooth(0, 0.7, h));
  else out.copy(SAND).lerp(GRASS, smooth(0.7, 1.5, h)).lerp(JUNGLE, smooth(1.8, 3.6, h) * 0.85);
  out.lerp(ROCK, rockiness(x, z) * 0.92);
  out.lerp(FOAM, 0.5 * (1 - smooth(0, 0.28, Math.abs(h)))); // 해안선의 흰 거품 띠
  out.offsetHSL(0, 0, noise2(x * 3.1, z * 2.7) * 0.03);
}

// 시간대·날씨별 하늘/안개/빛 설정
const ENV_SRC = {
  clear: { top: 0x3f9ccb, bottom: 0xf3f9ef, fog: 0xcfe8ef, fogD: 0.0065, sun: 2.6, sunCol: 0xfff1d0, hemi: 1.0, hemiSky: 0xbfe3ff, hemiGnd: 0x55703d, water: 0x1d8aa0, stars: 0, cloud: 0.35, cloudCol: 0xffffff },
  cloud: { top: 0x5f9db8, bottom: 0xd3e4e8, fog: 0xc3d3d8, fogD: 0.013, sun: 1.2, sunCol: 0xf4ecd8, hemi: 0.95, hemiSky: 0xcfe0e8, hemiGnd: 0x4f6a42, water: 0x2a8296, stars: 0, cloud: 0.85, cloudCol: 0xe8eef0 },
  storm: { top: 0x39414f, bottom: 0x8a95a3, fog: 0x7d8895, fogD: 0.026, sun: 0.5, sunCol: 0xb8c4d6, hemi: 0.6, hemiSky: 0x93a2b4, hemiGnd: 0x3b4a3a, water: 0x2c4a58, stars: 0, cloud: 1.0, cloudCol: 0x59616d },
  night: { top: 0x050b22, bottom: 0x243f6b, fog: 0x0e1b3a, fogD: 0.009, sun: 1.6, sunCol: 0x8fa8ff, hemi: 0.85, hemiSky: 0x3f66b0, hemiGnd: 0x1a2f28, water: 0x0c3350, stars: 1, cloud: 0.18, cloudCol: 0x6f7f9f },
};
const ENV = {};
for (const [k, v] of Object.entries(ENV_SRC)) ENV[k] = { ...v, top: C(v.top), bottom: C(v.bottom), fog: C(v.fog), sunCol: C(v.sunCol), hemiSky: C(v.hemiSky), hemiGnd: C(v.hemiGnd), water: C(v.water), cloudCol: C(v.cloudCol) };
const DIR_DAY = new Vector3(0.5, 0.7, -0.45).normalize();
const DIR_NIGHT = new Vector3(-0.45, 0.6, -0.55).normalize();

function makeLabel(text, color = "#ffffff") {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 96;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sprite.scale.set(5.2, 1.95, 1);
  sprite.renderOrder = 10;
  sprite.userData.set = (t, col = "#ffffff") => {
    const g = c.getContext("2d");
    g.clearRect(0, 0, 256, 96);
    g.font = "bold 46px 'Noto Sans KR','Malgun Gothic','Apple SD Gothic Neo',sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 9;
    g.strokeStyle = "rgba(8,36,48,.9)";
    g.strokeText(t, 128, 50);
    g.fillStyle = col;
    g.fillText(t, 128, 50);
    tex.needsUpdate = true;
  };
  sprite.userData.set(text, color);
  return sprite;
}
export { makeLabel };

function buildWorld(scene, seed = 0) {
  configureIsland(seed);
  const PHI = ISL.phi;
  const PC = ISL.places; // 기본 좌표계의 장소 중심
  const PW = (place, dx = 0, dz = 0) => toW(PC[place][0] + dx, PC[place][1] + dz); // 장소 기준 상대 위치 → 월드 좌표
  const LZ = (x, z) => toL(x, z)[1];
  const rnd = rng(ISL.classic ? 20261014 : (((seed * 40503) ^ 0x5bd1e995) >>> 0));
  const R = (a, b) => a + (b - a) * rnd();
  const root = new Group();
  scene.add(root);
  const anim = []; // (t, dt, focus) => void
  const xr = rng(ISL.classic ? 99173 : ((seed * 7919) ^ 0x2545f491) >>> 0); // 새로 추가한 장식·오브젝트용 난수 (기존 배치의 난수열을 건드리지 않는다)
  const XR = (a, b) => a + (b - a) * xr();

  // ── 직접 상호작용 대상 등록 ──
  const things = new Map(); // iid → { id, kind, pos, obj, active, depleted, ... }
  const pickRoots = [];
  const instMaps = new Map(); // InstancedMesh.uuid → (instanceId) => iid
  const reg = (id, kind, pos, obj, extra = {}) => {
    const t = { id, kind, pos, obj, active: true, depleted: false, shakeT: 0, ...extra };
    things.set(id, t);
    if (obj) {
      obj.userData.iid = id;
      if (!pickRoots.includes(obj)) pickRoots.push(obj);
      // 클릭 판정용 투명 메쉬는 그리지 않는다 (visible=false여도 레이캐스트에는 잡힌다) — 그리기 호출을 크게 줄인다
      obj.traverse((o) => { if (o.isMesh && o.material && o.material.transparent && o.material.opacity === 0) o.visible = false; });
    }
    return t;
  };
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...extra });

  // ── 조명 ──
  const hemi = new THREE.HemisphereLight(0xbfe3ff, 0x55703d, 1);
  const sun = new THREE.DirectionalLight(0xfff1d0, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -62, right: 62, top: 62, bottom: -62, near: 1, far: 260 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  root.add(hemi, sun, sun.target);

  // ── 하늘 ──
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new Color(0x3f9ccb) }, bottom: { value: new Color(0xf3f9ef) } },
    vertexShader: ["varying vec3 vP;", "void main() {", "  vP = normalize(position);", "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);", "}"].join("\n"),
    fragmentShader: ["uniform vec3 top;", "uniform vec3 bottom;", "varying vec3 vP;", "void main() {", "  float h = clamp(vP.y * 1.7 + 0.08, 0.0, 1.0);", "  gl_FragColor = vec4(mix(bottom, top, pow(h, 0.7)), 1.0);", "  #include <colorspace_fragment>", "}"].join("\n"),
  });
  const sky = new Mesh(new THREE.SphereGeometry(420, 32, 16), skyMat);
  sky.renderOrder = -10;
  root.add(sky);
  const starGeo = new THREE.BufferGeometry();
  const sp = new Float32Array(600 * 3);
  for (let i = 0; i < 600; i++) {
    const th = rnd() * Math.PI * 2, ph = Math.acos(0.06 + rnd() * 0.94);
    sp.set([400 * Math.sin(ph) * Math.cos(th), 400 * Math.cos(ph), 400 * Math.sin(ph) * Math.sin(th)], i * 3);
  }
  starGeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 2.4, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  root.add(stars);
  const sunDisc = new Mesh(new THREE.SphereGeometry(16, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffe9a0, fog: false }));
  const moonDisc = new Mesh(new THREE.SphereGeometry(10, 20, 14), new THREE.MeshBasicMaterial({ color: 0xf2f0e0, fog: false }));
  root.add(sunDisc, moonDisc);
  const cloudGroup = new Group();
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, fog: false, depthWrite: false });
  for (let i = 0; i < 20; i++) {
    const puff = new Group();
    for (let j = 0; j < 5; j++) {
      const s = new Mesh(new THREE.SphereGeometry(R(5, 9), 10, 8), cloudMat);
      s.position.set(R(-9, 9), R(-1.5, 2.5), R(-5, 5));
      s.scale.y = 0.55;
      puff.add(s);
    }
    const a = rnd() * Math.PI * 2, rr = R(55, 150);
    puff.position.set(Math.cos(a) * rr, R(48, 70), Math.sin(a) * rr);
    cloudGroup.add(puff);
  }
  root.add(cloudGroup);

  // ── 지형 ──
  const SEG = 170, SIZE = 130;
  const tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  tg.rotateX(-Math.PI / 2);
  const tp = tg.attributes.position;
  const tcol = new Float32Array(tp.count * 3);
  const tmp = new Color();
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i), h = heightAt(x, z);
    tp.setY(i, h);
    terrainColor(x, z, h, tmp);
    tcol.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  tg.setAttribute("color", new THREE.BufferAttribute(tcol, 3));
  tg.computeVertexNormals();
  const terrain = new Mesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 }));
  terrain.receiveShadow = true;
  terrain.castShadow = true;
  root.add(terrain);

  // ── 바다 (밀물·썰물에 따라 수위가 변한다) ──
  const wg = new THREE.PlaneGeometry(440, 440, 130, 130);
  wg.rotateX(-Math.PI / 2);
  const wp = wg.attributes.position;
  const wBase = Float32Array.from(wp.array);
  const waterMat = new THREE.MeshPhongMaterial({ color: 0x1d8aa0, transparent: true, opacity: 0.8, shininess: 90, specular: 0x9fd8e8, depthWrite: false });
  const water = new Mesh(wg, waterMat);
  water.renderOrder = 1;
  root.add(water);
  const farWater = new Mesh(new THREE.RingGeometry(216, 1800, 48, 1).rotateX(-Math.PI / 2), waterMat); // 수평선까지 이어지는 바다
  farWater.renderOrder = 1;
  root.add(farWater);
  let waterLevel = 0, waterTarget = 0, frame = 0;

  // ── 길: 장소 사이를 잇는 흙길 ──
  const pathPts = {};
  const allPath = [];
  const pathMat = new THREE.MeshStandardMaterial({ color: 0xb08a55, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  for (const [a, b] of LINKS) {
    const A = PLACES[a], B = PLACES[b];
    const dx = B.x - A.x, dz = B.z - A.z, len = Math.hypot(dx, dz), bend = (rnd() - 0.5) * 6;
    const mid = new Vector3((A.x + B.x) / 2 + (-dz / len) * bend, 0, (A.z + B.z) / 2 + (dx / len) * bend);
    const curve = new THREE.CatmullRomCurve3([new Vector3(A.x, 0, A.z), mid, new Vector3(B.x, 0, B.z)]);
    const pts = curve.getPoints(48).map((p) => new Vector3(p.x, heightAt(p.x, p.z), p.z));
    pathPts[`${a}>${b}`] = pts;
    pathPts[`${b}>${a}`] = pts.slice().reverse();
    allPath.push(...pts);
    const pos = [], idx = [];
    pts.forEach((p, i) => {
      const q = pts[Math.min(i + 1, pts.length - 1)], r = pts[Math.max(i - 1, 0)];
      const tx = q.x - r.x, tz = q.z - r.z, tl = Math.hypot(tx, tz) || 1, nx = -tz / tl, nz = tx / tl;
      for (const s of [-1, 1]) {
        const px = p.x + nx * 1.15 * s, pz = p.z + nz * 1.15 * s;
        pos.push(px, heightAt(px, pz) + 0.07, pz);
      }
      if (i < pts.length - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new Mesh(g, pathMat);
    m.receiveShadow = true;
    root.add(m);
  }
  const nearAnchor = (x, z, r) => Object.values(PLACES).some((p) => Math.hypot(p.x - x, p.z - z) < r);
  const nearPath = (x, z, r) => allPath.some((p) => Math.hypot(p.x - x, p.z - z) < r);

  // ── 발자국: 밀림에서 동굴 입구까지 흙길 위에 찍혀 이어진다 ──
  {
    const pts = pathPts["jungle>cave"];
    if (pts && pts.length > 1) {
      const gp = [], gi = [];
      const blob = (cx, cz, rx, rz, seg = 12) => {
        const base = gp.length / 3;
        gp.push(cx, 0, cz);
        for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2; gp.push(cx + Math.cos(a) * rx, 0, cz + Math.sin(a) * rz); }
        for (let i = 0; i < seg; i++) gi.push(base, base + 1 + i, base + 1 + ((i + 1) % seg));
      };
      blob(0, 0.12, 0.17, 0.18);      // 앞발바닥
      blob(0.02, -0.04, 0.1, 0.16);   // 아치
      blob(0, -0.22, 0.12, 0.13);     // 뒤꿈치
      [[-0.12, 0.3], [-0.06, 0.35], [0, 0.37], [0.06, 0.35], [0.11, 0.31]].forEach(([x, z], i) => blob(x, z, i === 0 ? 0.055 : 0.048, i === 0 ? 0.055 : 0.048, 8)); // 발가락 다섯
      const fg = new THREE.BufferGeometry();
      fg.setAttribute("position", new THREE.Float32BufferAttribute(gp, 3));
      fg.setIndex(gi);
      fg.computeVertexNormals();
      const fm = new THREE.MeshStandardMaterial({ color: 0x4a3420, roughness: 1, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
      // 길이를 따라 일정 간격으로 왼발·오른발이 번갈아 찍힌다
      const seg = [0];
      for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
      const total = seg[seg.length - 1], step = 1.0, prints = [], fpr = rng(777); // 나무 배치의 난수열을 건드리지 않도록 별도 난수
      for (let d = 4.5, n = 0; d < total - 4.5; d += step, n++) {
        let k = 1;
        while (k < seg.length - 1 && seg[k] < d) k++;
        const t = (d - seg[k - 1]) / Math.max(1e-6, seg[k] - seg[k - 1]);
        const x = lerp(pts[k - 1].x, pts[k].x, t), z = lerp(pts[k - 1].z, pts[k].z, t);
        const tx = pts[k].x - pts[k - 1].x, tz = pts[k].z - pts[k - 1].z, tl = Math.hypot(tx, tz) || 1;
        const side = n % 2 ? 1 : -1;
        prints.push({ x: x + (-tz / tl) * 0.34 * side, z: z + (tx / tl) * 0.34 * side, yaw: Math.atan2(tx, tz) + (fpr() - 0.5) * 0.25, side });
      }
      const feet = new THREE.InstancedMesh(fg, fm, prints.length);
      const dummy = new THREE.Object3D();
      prints.forEach((f, i) => {
        dummy.position.set(f.x, heightAt(f.x, f.z) + 0.12, f.z);
        dummy.rotation.set(0, f.yaw, 0);
        dummy.scale.set(1.1 * f.side, 1.1, 1.1);
        dummy.updateMatrix();
        feet.setMatrixAt(i, dummy.matrix);
      });
      feet.instanceMatrix.needsUpdate = true;
      feet.renderOrder = 2;
      root.add(feet);
    }
  }
  const dummy = new THREE.Object3D();
  const scatter = (n, test, tries = 4000) => {
    const out = [];
    for (let t = 0; t < tries && out.length < n; t++) {
      const x = R(-48, 48), z = R(-48, 48), h = heightAt(x, z);
      if (test(x, z, h)) out.push([x, z, h]);
    }
    return out;
  };

  // ── 야자수 (해변) ──
  const barkMat = std(0x7b5a3a), frondMat = std(0x3fa070, { side: THREE.DoubleSide });
  const trunkGeo = new THREE.CylinderGeometry(0.17, 0.3, 4.4, 7);
  const frondGeo = new THREE.BoxGeometry(2.7, 0.04, 0.6).translate(1.35, 0, 0);
  const palmCrowns = [];
  scatter(15, (x, z, h) => LZ(x, z) > 15 && h > 0.55 && h < 1.5 && !nearAnchor(x, z, 5) && !nearPath(x, z, 2.5)).forEach(([x, z, h], i) => {
    const g = new Group();
    g.position.set(x, h, z);
    g.rotation.y = R(0, 6.28);
    const trunk = new Mesh(trunkGeo, barkMat);
    trunk.position.set(0.15, 2.2, 0);
    trunk.rotation.z = -0.1;
    trunk.castShadow = true;
    g.add(trunk);
    const crown = new Group();
    const nuts = [];
    crown.position.set(0.4, 4.35, 0);
    for (let k = 0; k < 8; k++) {
      const f = new Mesh(frondGeo, frondMat);
      f.rotation.set(0, (k / 8) * Math.PI * 2, -0.38);
      f.castShadow = true;
      crown.add(f);
    }
    for (let k = 0; k < 3; k++) {
      const nut = new Mesh(new THREE.SphereGeometry(0.2, 8, 6), std(0x5b3a1e));
      nut.position.set(R(-0.25, 0.25), -0.25, R(-0.25, 0.25));
      crown.add(nut);
      nuts.push(nut);
    }
    g.add(crown);
    root.add(g);
    palmCrowns.push({ crown, phase: i * 1.7 });
    const hit = new Mesh(new THREE.CylinderGeometry(1.1, 1.1, 5, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    hit.position.set(0.2, 2.5, 0);
    g.add(hit);
    reg(`palm-${i}`, "palm", new Vector3(x, h + 1, z), g, { reach: 2.4, onDepleted: (dep) => nuts.forEach((n) => { n.visible = !dep; }) });
  });
  anim.push((t) => palmCrowns.forEach(({ crown, phase }) => { crown.rotation.z = Math.sin(t * 0.9 + phase) * 0.05; crown.rotation.x = Math.cos(t * 0.7 + phase) * 0.04; }));

  // ── 밀림 나무 (InstancedMesh로 한 번에 그린다) ──
  const spots = scatter(150, (x, z, h) => h > 1.8 && h < 7 && rockiness(x, z) < 0.25 && !nearAnchor(x, z, 5.5) && !nearPath(x, z, 2.2));
  const canopyData = [];
  const trunkI = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.4, 1, 6).translate(0, 0.5, 0), barkMat, spots.length);
  const canopyI = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), std(0xffffff, { flatShading: true }), spots.length * 2);
  const leafCols = [0x2c7c52, 0x23704a, 0x38905c, 0x2a6e44].map(C);
  spots.forEach(([x, z, h], i) => {
    const th = R(3, 6.5), r = R(1.9, 3);
    dummy.position.set(x, h - 0.1, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, th, 1); dummy.updateMatrix();
    trunkI.setMatrixAt(i, dummy.matrix);
    for (let j = 0; j < 2; j++) {
      dummy.position.set(x + (j ? R(-0.8, 0.8) : 0), h + th * (j ? 0.78 : 1) + r * 0.3, z + (j ? R(-0.8, 0.8) : 0));
      dummy.scale.set(r * (j ? 0.8 : 1), r * 0.85, r * (j ? 0.8 : 1));
      dummy.updateMatrix();
      canopyI.setMatrixAt(i * 2 + j, dummy.matrix);
      canopyData.push({ i: i * 2 + j, x: dummy.position.x, y: dummy.position.y, z: dummy.position.z, sx: dummy.scale.x, sy: dummy.scale.y, sz: dummy.scale.z, k: 1 });
      canopyI.setColorAt(i * 2 + j, leafCols[(i + j) % 4]);
    }
  });
  [trunkI, canopyI].forEach((m) => { m.castShadow = true; m.receiveShadow = true; root.add(m); });
  const treeBase = spots.map((_, i) => [leafCols[i % 4], leafCols[(i + 1) % 4]]);
  const tiredCol = C(0x9a9a52), tmpCol = new Color();
  spots.forEach(([x, z, h], i) => {
    reg(`tree-${i}`, "tree", new Vector3(x, h + 1.2, z), null, {
      reach: 2.1,
      onDepleted: (dep) => {
        for (let j = 0; j < 2; j++) canopyI.setColorAt(i * 2 + j, dep ? tmpCol.copy(treeBase[i][j]).lerp(tiredCol, 0.55) : treeBase[i][j]);
        canopyI.instanceColor.needsUpdate = true;
      },
    });
  });
  instMaps.set(trunkI.uuid, (id) => `tree-${id}`);
  instMaps.set(canopyI.uuid, (id) => `tree-${id >> 1}`);
  pickRoots.push(trunkI, canopyI);

  // ── 바위 ──
  const cShoal = toW(ISL.shoal.x, ISL.shoal.z), cMtn = toW(ISL.mtn.x, ISL.mtn.z), cHill = toW(ISL.hill.x + 1, ISL.hill.z);
  const rockSpots = [
    ...scatter(34, (x, z, h) => Math.hypot(x - cShoal[0], z - cShoal[1]) < 11 && h > -1.4 && !nearAnchor(x, z, 2.6)),
    ...scatter(24, (x, z, h) => Math.hypot(x - cMtn[0], z - cMtn[1]) < 13 && h > 1 && !nearPath(x, z, 1.8) && !nearAnchor(x, z, 3)),
    ...scatter(26, (x, z, h) => Math.hypot(x - cHill[0], z - cHill[1]) < 10 && h > 1 && !nearPath(x, z, 2) && !nearAnchor(x, z, 3.5)),
  ];
  const rockI = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), std(0xffffff, { flatShading: true }), rockSpots.length);
  const rockData = [];
  rockSpots.forEach(([x, z, h], i) => {
    const s = R(0.6, 2.1);
    dummy.position.set(x, h + s * 0.25, z); dummy.rotation.set(R(0, 3), R(0, 3), R(0, 3)); dummy.scale.set(s * R(0.9, 1.4), s * R(0.6, 1), s * R(0.9, 1.4)); dummy.updateMatrix();
    rockI.setMatrixAt(i, dummy.matrix);
    rockI.setColorAt(i, C(i % 3 ? 0x8a9098 : 0x6d737b));
    rockData.push({ pos: dummy.position.clone(), rot: dummy.rotation.clone(), scl: dummy.scale.clone(), col: i % 3 ? 0x8a9098 : 0x6d737b });
  });
  rockI.castShadow = true; rockI.receiveShadow = true;
  root.add(rockI);
  rockSpots.forEach(([x, z, h], i) => {
    const d = rockData[i];
    reg(`rock-${i}`, "rock", new Vector3(x, h + 0.6, z), null, {
      reach: 2.2 + Math.max(d.scl.x, d.scl.z) * 0.5,
      onDepleted: (dep) => {
        dummy.position.copy(d.pos); dummy.rotation.copy(d.rot); dummy.scale.copy(d.scl).multiplyScalar(dep ? 0.55 : 1); dummy.updateMatrix();
        rockI.setMatrixAt(i, dummy.matrix);
        rockI.setColorAt(i, tmpCol.setHex(d.col).lerp(C(0xb9b39a), dep ? 0.5 : 0));
        rockI.instanceMatrix.needsUpdate = true; rockI.instanceColor.needsUpdate = true;
      },
    });
  });
  instMaps.set(rockI.uuid, (id) => `rock-${id}`);
  pickRoots.push(rockI);

  // ── 산호 (암초의 얕은 물속) ──
  const coralCols = [0xff7a8a, 0xff9a4a, 0xb58af0, 0xf0c04a];
  scatter(30, (x, z, h) => Math.hypot(x - cShoal[0] + 1, z - cShoal[1]) < 13 && h > -1.5 && h < -0.15).forEach(([x, z, h], i) => {
    const m = new Mesh(new THREE.ConeGeometry(R(0.2, 0.45), R(0.7, 1.4), 6), std(coralCols[i % 4], { emissive: coralCols[i % 4], emissiveIntensity: 0.15 }));
    m.position.set(x, h + 0.4, z);
    root.add(m);
  });

  // ── 대나무 숲 ──
  const bambooMat = std(0x9bbb4a);
  const cBamboo = toW(ISL.bamboo[0], ISL.bamboo[1]);
  scatter(34, (x, z, h) => Math.hypot(x - cBamboo[0], z - cBamboo[1]) < 6 && h > 1.6 && !nearPath(x, z, 1.5) && !nearAnchor(x, z, 3.5)).forEach(([x, z, h], bi) => {
    const hh = R(5, 8);
    const m = new Mesh(new THREE.CylinderGeometry(0.1, 0.13, hh, 6), bambooMat);
    m.position.set(x, h + hh / 2 - 0.1, z);
    m.rotation.set(R(-0.06, 0.06), 0, R(-0.06, 0.06));
    m.castShadow = true;
    root.add(m);
    const bh = new Mesh(new THREE.CylinderGeometry(0.55, 0.55, hh, 6), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    m.add(bh);
    reg(`bamboo-${bi}`, "bamboo", new Vector3(x, h + 1, z), m, { reach: 1.9, hideWhenDepleted: true });
  });

  // (예전에 해변에 있던 작은 난파선 잔해는 없앴다. 난파선은 탐험 장소로 해변 가까이에 따로 놓인다.)
  for (let i = 0; i < 6; i++) R(-0.2, 0.2); // 예전 잔해가 쓰던 난수: 이후 배치(게·갈매기·반딧불 등)가 달라지지 않도록 그대로 소비한다

  // ── 제작한 뗏목: 해변에 영구 배치되며, 출항 실패로 손상되면 파손 표시가 나타난다 ──
  const raftModel = new Group();
  raftModel.name = "raft-model";
  const raftWood = std(0x8b6338), raftWoodLight = std(0xa77a49), raftWoodDark = std(0x50351f);
  const raftRope = std(0xb49a67), raftSailMat = std(0xe8dfc8, { side: THREE.DoubleSide, roughness: 0.98 });
  // 길이 방향으로 놓인 통나무와 판자를 엮어 만든 널빤지 뗏목
  for (let i = -2; i <= 2; i++) {
    const plank = new Mesh(new THREE.BoxGeometry(0.48, 0.18, 4.25), i % 2 ? raftWood : raftWoodLight);
    plank.position.set(i * 0.49, 0.27 + (i % 2 ? 0.015 : 0), 0);
    plank.rotation.y = (i % 2 ? -1 : 1) * 0.012;
    plank.castShadow = true; plank.receiveShadow = true; raftModel.add(plank);
  }
  // 아래쪽 가로대 두 개
  for (const z of [-1.25, 1.25]) {
    const beam = new Mesh(new THREE.CylinderGeometry(0.14, 0.16, 3.15, 8), raftWoodDark);
    beam.rotation.z = Math.PI / 2;
    beam.position.set(0, 0.15, z);
    beam.castShadow = true; raftModel.add(beam);
  }
  // 갑판 위를 가로지르는 고정 밧줄
  for (const z of [-1.4, 1.4]) {
    const binding = new Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.65, 6), raftRope);
    binding.rotation.z = Math.PI / 2;
    binding.position.set(0, 0.39, z);
    binding.castShadow = true; raftModel.add(binding);
  }
  // 돛대와 삼각 돛
  const raftMast = new Mesh(new THREE.CylinderGeometry(0.075, 0.11, 3.3, 8), raftWoodDark);
  raftMast.position.set(-0.12, 1.9, -0.12);
  raftMast.rotation.z = -0.025;
  raftMast.castShadow = true; raftModel.add(raftMast);
  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0.08); sailShape.lineTo(1.52, 0.25); sailShape.lineTo(0.08, 2.85); sailShape.closePath();
  const raftSail = new Mesh(new THREE.ShapeGeometry(sailShape), raftSailMat);
  raftSail.position.set(-0.04, 0.52, -0.16);
  raftSail.castShadow = true; raftSail.receiveShadow = true; raftModel.add(raftSail);
  // 돛의 아래쪽 가로 지지대와 선미 노
  const boom = new Mesh(new THREE.CylinderGeometry(0.045, 0.05, 1.65, 6), raftWoodDark);
  boom.rotation.z = Math.PI / 2; boom.position.set(0.66, 0.62, -0.12); raftModel.add(boom);
  const paddle = new Mesh(new THREE.BoxGeometry(0.17, 0.09, 2.5), raftWoodLight);
  paddle.position.set(1.9, 0.48, 0.95); paddle.rotation.y = 0.18; raftModel.add(paddle);
  // 파손 상태일 때 드러나는 느슨한 판자와 찢어진 돛 흔적
  const raftDamageMarks = new Group();
  raftDamageMarks.name = "raft-damage-marks";
  const loosePlank = new Mesh(new THREE.BoxGeometry(0.42, 0.14, 1.9), raftWoodDark);
  loosePlank.position.set(0.88, 0.48, 0.15); loosePlank.rotation.y = 0.28; loosePlank.rotation.x = 0.09;
  loosePlank.castShadow = true; raftDamageMarks.add(loosePlank);
  const tear = new Mesh(new THREE.BoxGeometry(0.045, 1.55, 0.035), raftWoodDark);
  tear.position.set(0.31, 1.55, 0.02); tear.rotation.z = -0.42; raftDamageMarks.add(tear);
  raftDamageMarks.visible = false;
  raftModel.add(raftDamageMarks);
  raftModel.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const [rsx, rsz] = PW("beach", 4.0, 2.1);
  const raftSite = { x: rsx, z: rsz, rot: -0.18 + PHI };
  raftModel.position.set(raftSite.x, heightAt(raftSite.x, raftSite.z), raftSite.z);
  raftModel.rotation.y = raftSite.rot;
  raftModel.visible = false;
  root.add(raftModel);
  const raftThing = reg("raft", "raft", raftModel.position, raftModel, { reach: 3.2, active: false });

  // ── 발견한 구명보트: 암초의 해안에 계속 남으며, 노 소지 여부에 따라 노만 표시한다 ──
  const lifeboatModel = new Group();
  lifeboatModel.name = "lifeboat-found-model";
  const lifeboatTubeMat = std(0xf06a32, { roughness: 0.72 });
  const lifeboatTrimMat = std(0xc64c25, { roughness: 0.82 });
  const lifeboatFloorMat = std(0x3e484b, { roughness: 0.96 });
  const lifeboatSeatMat = std(0xb8a27d, { roughness: 0.95 });
  // 어두운 바닥과 양쪽 주황색 부력 튜브
  const lifeboatFloor = new Mesh(new THREE.BoxGeometry(1.55, 0.18, 3.72), lifeboatFloorMat);
  lifeboatFloor.position.set(0, 0.27, 0.02);
  lifeboatModel.add(lifeboatFloor);
  for (const side of [-1, 1]) {
    const tube = new Mesh(new THREE.CylinderGeometry(0.34, 0.36, 4.05, 12), lifeboatTubeMat);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(side * 0.82, 0.49, 0);
    lifeboatModel.add(tube);
    for (const end of [-1, 1]) {
      const cap = new Mesh(new THREE.SphereGeometry(0.35, 12, 8), lifeboatTubeMat);
      cap.position.set(side * 0.82, 0.49, end * 2.0);
      cap.scale.set(1, 0.94, 1.12);
      lifeboatModel.add(cap);
    }
    // 부력 튜브의 보강 밴드
    for (const z of [-1.35, -0.45, 0.45, 1.35]) {
      const band = new Mesh(new THREE.TorusGeometry(0.345, 0.035, 6, 12), lifeboatTrimMat);
      band.rotation.x = Math.PI / 2;
      band.position.set(side * 0.82, 0.49, z);
      lifeboatModel.add(band);
    }
  }
  // 앞뒤 끝을 묶는 부력 튜브와 좌석
  for (const z of [-1.82, 1.82]) {
    const endTube = new Mesh(new THREE.SphereGeometry(0.31, 12, 8), lifeboatTubeMat);
    endTube.position.set(0, 0.48, z);
    endTube.scale.set(2.25, 0.88, 1.0);
    lifeboatModel.add(endTube);
  }
  for (const z of [-0.83, 0.62]) {
    const seat = new Mesh(new THREE.BoxGeometry(1.25, 0.13, 0.25), lifeboatSeatMat);
    seat.position.set(0, 0.67, z);
    lifeboatModel.add(seat);
  }
  const stern = new Mesh(new THREE.BoxGeometry(1.38, 0.48, 0.16), lifeboatFloorMat);
  stern.position.set(0, 0.45, 1.78);
  lifeboatModel.add(stern);

  // 노는 별도 그룹으로 관리한다. 구명보트는 발견했지만 소지품에 '노'가 없으면 이 그룹은 숨겨진다.
  const lifeboatOars = new Group();
  lifeboatOars.name = "lifeboat-oars";
  const oarShaftMat = std(0x8a6339, { roughness: 0.92 });
  const oarBladeMat = std(0xa77a49, { roughness: 0.9 });
  for (const z of [-0.62, 0.72]) {
    const shaft = new Mesh(new THREE.CylinderGeometry(0.045, 0.055, 3.15, 8), oarShaftMat);
    shaft.rotation.z = Math.PI / 2;
    shaft.position.set(0, 0.98, z);
    lifeboatOars.add(shaft);
    for (const side of [-1, 1]) {
      const blade = new Mesh(new THREE.BoxGeometry(0.28, 0.055, 0.58), oarBladeMat);
      blade.position.set(side * 1.52, 0.98, z);
      blade.rotation.y = side * -0.12;
      lifeboatOars.add(blade);
    }
  }
  lifeboatModel.add(lifeboatOars);
  lifeboatModel.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  // 암초 진입 지점 가까운 평탄한 해안에 배치한다. 이전 위치는 지형 경사가 커서 선체가 땅에 묻히고 화면 가장자리에서 잘릴 수 있었다.
  // 새 위치는 전체 선체와 노가 해안 위에 드러나도록 하며, 발견·저장·이동 후에도 같은 자리에 유지한다.
  const [lbx, lbz] = PW("reef", -2, -1);
  const lifeboatSite = { x: lbx, z: lbz };
  lifeboatModel.position.set(lifeboatSite.x, heightAt(lifeboatSite.x, lifeboatSite.z), lifeboatSite.z);
  lifeboatModel.rotation.y = Math.PI / 2 + PHI;
  lifeboatModel.visible = false;
  lifeboatOars.visible = false;
  root.add(lifeboatModel);

  // ── 동굴 입구 (서쪽 바위산) ──
  const caveG = new Group();
  { const [cx, cz] = PW("cave", -3.5, 0), cy = heightAt(cx, cz);
    caveG.position.set(cx, cy, cz); caveG.rotation.y = Math.PI / 2 + PHI; // 입구가 섬 안쪽(밀림)을 향한다
    const rockM = std(0x6e747c, { flatShading: true });
    const arch = new Mesh(new THREE.TorusGeometry(2.3, 0.75, 8, 20, Math.PI), rockM); arch.position.y = 2.6; caveG.add(arch);
    for (const s of [-1, 1]) { const p = new Mesh(new THREE.BoxGeometry(1.4, 3.2, 1.8), rockM); p.position.set(2.3 * s, 1.3, 0); caveG.add(p); }
    const dark = new Mesh(new THREE.CircleGeometry(2.3, 24), new THREE.MeshBasicMaterial({ color: 0x05050a })); dark.position.set(0, 2.5, -0.5); caveG.add(dark);
    const base = new Mesh(new THREE.PlaneGeometry(4.6, 3), new THREE.MeshBasicMaterial({ color: 0x05050a })); base.position.set(0, 1.0, -0.5); caveG.add(base);
    for (let i = 0; i < 5; i++) { const st = new Mesh(new THREE.ConeGeometry(0.2, R(0.6, 1.2), 5), rockM); st.position.set(-1.6 + i * 0.8, 4.2, 0.1); st.rotation.x = Math.PI; caveG.add(st); }
    const crystalMat = new THREE.MeshStandardMaterial({ color: 0x6ee7f9, emissive: 0x39c8e0, emissiveIntensity: 1.1, roughness: 0.2 });
    for (let i = 0; i < 6; i++) { const cr = new Mesh(new THREE.ConeGeometry(0.22, R(0.7, 1.4), 5), crystalMat); cr.position.set(R(-1.7, 1.7), 0.5, R(-0.3, 0.2)); cr.rotation.z = R(-0.4, 0.4); caveG.add(cr); }
    const cl = new THREE.PointLight(0x6ee7f9, 2.2, 14); cl.position.set(0, 1.4, 0.6); caveG.add(cl);
    caveG.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    root.add(caveG);
    anim.push((t) => { cl.intensity = 1.8 + Math.sin(t * 2.2) * 0.5; crystalMat.emissiveIntensity = 0.9 + Math.sin(t * 2.2) * 0.3; }); }

  // ── 절벽 꼭대기: 깃발 ──
  { const [fgx, fgz] = PW("cliff", 1.5, -2), fy = heightAt(fgx, fgz);
    const pole = new Mesh(new THREE.CylinderGeometry(0.07, 0.09, 5, 6), std(0x5a4129)); pole.position.set(fgx, fy + 2.5, fgz); root.add(pole);
    const flag = new Mesh(new THREE.PlaneGeometry(1.8, 1.1, 8, 1).translate(0.9, 0, 0), std(0xd4783a, { side: THREE.DoubleSide })); flag.position.set(fgx, fy + 4.4, fgz); flag.rotation.y = PHI; root.add(flag);
    const fp = flag.geometry.attributes.position, fb = Float32Array.from(fp.array);
    anim.push((t) => { for (let i = 0; i < fp.count; i++) fp.setZ(i, Math.sin(fb[i * 3] * 2.4 - t * 4) * 0.18 * (fb[i * 3] / 1.8)); fp.needsUpdate = true; }); }

  // ── 장소 표식(빛기둥 + 링 + 이름표) ──
  const markers = {}, hits = [];
  const ringGeo = new THREE.TorusGeometry(2.3, 0.14, 8, 48);
  for (const [key, P] of Object.entries(PLACES)) {
    const g = new Group();
    g.position.set(P.x, heightAt(P.x, P.z) + 0.1, P.z);
    const ring = new Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
    ring.rotation.x = Math.PI / 2;
    const pillar = new Mesh(new THREE.CylinderGeometry(2, 2, 11, 28, 1, true), new THREE.MeshBasicMaterial({ color: 0xffa95a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    pillar.position.y = 5.5;
    const label = makeLabel(P.label);
    label.position.y = 7.4;
    const hit = new Mesh(new THREE.CylinderGeometry(3.4, 3.4, 12, 12), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    hit.position.y = 6;
    hit.userData.place = key;
    g.add(ring, pillar, label, hit);
    root.add(g);
    markers[key] = { g, ring, pillar, label, state: { found: true, here: false, go: false }, shown: "" };
    hits.push(hit);
  }
  anim.push((t) => {
    for (const m of Object.values(markers)) {
      const { go, here, found } = m.state;
      const pulse = 1 + Math.sin(t * 4) * 0.08;
      m.ring.scale.setScalar(go ? pulse * 1.08 : 1);
      m.ring.material.opacity = go ? 0.75 + Math.sin(t * 4) * 0.2 : here ? 0.7 : found ? 0.3 : 0.18;
      m.pillar.material.opacity = lerp(m.pillar.material.opacity, go ? 0.2 + Math.sin(t * 4) * 0.05 : here ? 0.07 : 0, 0.12);
      m.label.position.y = 7.4 + (go ? Math.sin(t * 3) * 0.25 : 0);
    }
  });

  // ── 새·게·반딧불·비 ──
  const gulls = [];
  for (let i = 0; i < 6; i++) {
    const g = new Group();
    const wing = new THREE.BoxGeometry(1.1, 0.04, 0.34).translate(0.55, 0, 0);
    const wl = new Mesh(wing, std(0xf4f4f4)), wr = new Mesh(wing, std(0xf4f4f4));
    wr.rotation.y = Math.PI;
    g.add(wl, wr, new Mesh(new THREE.SphereGeometry(0.2, 6, 5), std(0xffffff)));
    root.add(g);
    gulls.push({ g, wl, wr, r: R(26, 48), a: R(0, 6.28), s: R(0.12, 0.22) * (i % 2 ? 1 : -1), h: R(15, 24) });
  }
  const crabs = [];
  for (let i = 0; i < 4; i++) {
    const g = new Group();
    const body = new Mesh(new THREE.SphereGeometry(0.28, 8, 6), std(0xe0624a)); body.scale.set(1.3, 0.55, 1);
    g.add(body);
    for (const s of [-1, 1]) { const claw = new Mesh(new THREE.SphereGeometry(0.1, 6, 5), std(0xe0624a)); claw.position.set(0.32 * s, 0.1, 0.25); g.add(claw); const eye = new Mesh(new THREE.SphereGeometry(0.05, 5, 4), std(0x111111)); eye.position.set(0.1 * s, 0.2, 0.2); g.add(eye); }
    const [cx0, cz0] = [R(-14, 14), R(22, 28)];
    const [x, z] = toW(cx0, cz0);
    g.position.set(x, heightAt(x, z) + 0.15, z);
    root.add(g);
    crabs.push({ g, dir: R(0, 6.28), timer: 0 });
  }
  // 게를 더 늘린다 (기존 배치의 난수열은 건드리지 않도록 새 난수를 쓴다)
  for (let i = 0; i < 4; i++) {
    const g = new Group();
    const body = new Mesh(new THREE.SphereGeometry(0.28, 8, 6), std(0xd9553d)); body.scale.set(1.3, 0.55, 1);
    g.add(body);
    for (const sd of [-1, 1]) { const claw = new Mesh(new THREE.SphereGeometry(0.1, 6, 5), std(0xd9553d)); claw.position.set(0.32 * sd, 0.1, 0.25); g.add(claw); const eye = new Mesh(new THREE.SphereGeometry(0.05, 5, 4), std(0x111111)); eye.position.set(0.1 * sd, 0.2, 0.2); g.add(eye); }
    const [x, z] = toW(XR(-14, 14), XR(22, 28));
    g.position.set(x, heightAt(x, z) + 0.15, z);
    root.add(g);
    crabs.push({ g, dir: XR(0, 6.28), timer: 0 });
  }
  crabs.forEach((c, i) => { // 클릭해서 잡는 대상으로 등록
    const hm = new Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.8, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    hm.position.y = 0.2; c.g.add(hm);
    c.thing = reg(`crab-${i}`, "crab", c.g.position, c.g, { reach: 2.2, ringR: 0.8, onDepleted: (dep) => { c.hidden = dep; c.thing.active = !dep; } });
  });
  const ffN = 80, ffGeo = new THREE.BufferGeometry(), ffPos = new Float32Array(ffN * 3), ffBase = [];
  for (let i = 0; i < ffN; i++) { const a = R(0, 6.28), r = R(2, 24), [x, z] = toW(Math.cos(a) * r, Math.sin(a) * r * 0.9 - 4); ffBase.push([x, heightAt(x, z) + R(0.8, 4), z, R(0, 6.28)]); }
  ffGeo.setAttribute("position", new THREE.BufferAttribute(ffPos, 3));
  const fireflies = new THREE.Points(ffGeo, new THREE.PointsMaterial({ color: 0xd8ff7a, size: 0.35, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  fireflies.frustumCulled = false;
  root.add(fireflies);
  const RAIN = 1800, rainGeo = new THREE.BufferGeometry(), rainPos = new Float32Array(RAIN * 6), rainOff = [];
  for (let i = 0; i < RAIN; i++) rainOff.push([R(-38, 38), R(0, 32), R(-38, 38)]);
  rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xcfe3ea, transparent: true, opacity: 0, depthWrite: false }));
  rain.frustumCulled = false;
  root.add(rain);

  // ── 모닥불 ──
  const fire = new Group();
  const flameMat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
  const flames = [new Mesh(new THREE.ConeGeometry(0.55, 1.7, 8), flameMat(0xff7a1a)), new Mesh(new THREE.ConeGeometry(0.38, 1.3, 8), flameMat(0xffb347)), new Mesh(new THREE.ConeGeometry(0.2, 0.9, 8), flameMat(0xffe99a))];
  flames.forEach((f, i) => { f.position.y = 0.85 - i * 0.1; fire.add(f); });
  for (let i = 0; i < 6; i++) { const log = new Mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.5, 6), std(0x5a3a1e)); log.position.y = 0.2; log.rotation.set(Math.PI / 2 - 0.3, (i / 6) * Math.PI * 2, 0); log.rotateX(0); fire.add(log); }
  for (let i = 0; i < 9; i++) { const st = new Mesh(new THREE.SphereGeometry(0.2, 6, 5), std(0x777b80)); const a = (i / 9) * Math.PI * 2; st.position.set(Math.cos(a) * 1.05, 0.12, Math.sin(a) * 1.05); fire.add(st); }
  const fireLight = new THREE.PointLight(0xff8a2a, 0, 22);
  fireLight.position.y = 1.6;
  fireLight.castShadow = false;
  fire.add(fireLight);
  const emN = 24, emGeo = new THREE.BufferGeometry(), emPos = new Float32Array(emN * 3), emSeed = Array.from({ length: emN }, () => [R(0, 3), R(-0.5, 0.5), R(-0.5, 0.5)]);
  emGeo.setAttribute("position", new THREE.BufferAttribute(emPos, 3));
  const embers = new THREE.Points(emGeo, new THREE.PointsMaterial({ color: 0xffd45c, size: 0.18, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  embers.frustumCulled = false;
  fire.add(embers);
  fire.visible = false;
  root.add(fire);
  let fireOn = false;
  { const hit = new Mesh(new THREE.CylinderGeometry(1.5, 1.5, 2.4, 10), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })); hit.position.y = 1.2; fire.add(hit); }
  const fireThing = reg("fire", "fire", fire.position, fire, { reach: 2.6, active: false });

  // ── 은신처: 나뭇가지 골조에 풀잎을 엮은 원시 A형 텐트. 장소별로 유지된다. ──
  const shelter = new Group();
  const shelterBranch = std(0x604329, { roughness: 1.0 });
  const shelterBranchLight = std(0x80603b, { roughness: 1.0 });
  const shelterTwig = std(0x98774d, { roughness: 1.0 });
  const shelterFiber = std(0xc1a66d, { roughness: 1.0 });
  const leafDark = std(0x355d2e, { side: THREE.DoubleSide, roughness: 1.0 });
  const leafGreen = std(0x4f7738, { side: THREE.DoubleSide, roughness: 1.0 });
  const leafLight = std(0x71934a, { side: THREE.DoubleSide, roughness: 1.0 });
  const leafUnder = std(0x294a27, { side: THREE.DoubleSide, roughness: 1.0 });
  const shelterGround = std(0x51402b, { roughness: 1.0 });
  const shelterLeafMats = [leafDark, leafGreen, leafLight, leafGreen, leafUnder];

  // 원점 기준 모델: 각 장소의 지형 높이에 맞춰 복제·배치한다.
  const addShelterBeam = (a, b, radius, material, sides = 7) => {
    const p1 = new Vector3(...a), p2 = new Vector3(...b);
    const delta = p2.clone().sub(p1);
    const beam = new Mesh(new THREE.CylinderGeometry(radius * 0.82, radius, delta.length(), sides), material);
    beam.position.copy(p1).add(p2).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), delta.clone().normalize());
    beam.castShadow = true;
    beam.receiveShadow = true;
    shelter.add(beam);
    return beam;
  };
  const shelterCord = (a, b, radius = 0.018, material = shelterFiber) =>
    addShelterBeam(a, b, radius, material, 5);

  const halfW = 1.28, halfL = 1.42, peakY = 1.72, edgeY = 0.12;
  // 굵은 능선가지와 앞뒤로 반복되는 A형 지지대
  shelterCord([0, peakY, -halfL - 0.08], [0, peakY, halfL + 0.08], 0.085, shelterBranch);
  const frameZ = [-1.34, -0.72, 0, 0.72, 1.34];
  for (const z of frameZ) {
    addShelterBeam([0, peakY, z], [-halfW, edgeY, z], z === 0 ? 0.072 : 0.058, shelterBranch);
    addShelterBeam([0, peakY, z], [halfW, edgeY, z], z === 0 ? 0.072 : 0.058, shelterBranchLight);
  }
  // 지붕 양쪽 가장자리와 중간 가로대. 덩굴로 여러 지점을 묶은 느낌을 준다.
  for (const side of [-1, 1]) {
    shelterCord([side * halfW, edgeY + 0.025, -halfL], [side * halfW, edgeY + 0.025, halfL], 0.055, shelterBranch);
    shelterCord([side * 0.66, 0.91, -halfL * 0.92], [side * 0.66, 0.91, halfL * 0.92], 0.043, shelterBranchLight);
    for (const z of [-1.34, -0.72, 0, 0.72, 1.34]) {
      // 지지대 교차점의 섬유 매듭
      const knot = new Mesh(new THREE.SphereGeometry(0.07, 6, 5), shelterFiber);
      knot.position.set(side * Math.max(0.035, Math.abs(z) * 0.015), peakY - 0.015, z);
      knot.scale.set(1, 0.75, 1.15);
      knot.castShadow = true;
      shelter.add(knot);
    }
  }
  // 풀잎을 겹겹이 엮는다. 잎 패널은 경사면 위에 놓인 길쭉한 잎사귀 형태다.
  const roofPoint = (side, t, z) => [side * halfW * t, peakY * (1 - t) + edgeY * t, z];
  const addGrassFrond = (side, t0, t1, zCenter, halfWidth, material, ribMaterial) => {
    const span = t1 - t0;
    const pts = [
      roofPoint(side, t0, zCenter),
      roofPoint(side, t0 + span * 0.17, zCenter - halfWidth * 0.62),
      roofPoint(side, t0 + span * 0.52, zCenter - halfWidth),
      roofPoint(side, t0 + span * 0.82, zCenter - halfWidth * 0.68),
      roofPoint(side, t1, zCenter + halfWidth * 0.025),
      roofPoint(side, t0 + span * 0.82, zCenter + halfWidth * 0.68),
      roofPoint(side, t0 + span * 0.52, zCenter + halfWidth),
      roofPoint(side, t0 + span * 0.17, zCenter + halfWidth * 0.62),
    ];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
    geo.setIndex([0,1,2, 0,2,3, 0,3,4, 0,4,5, 0,5,6, 0,6,7]);
    geo.computeVertexNormals();
    const frond = new Mesh(geo, material);
    frond.castShadow = true;
    frond.receiveShadow = true;
    shelter.add(frond);
    // 잎 중앙의 굵은 주맥
    const midStart = roofPoint(side, t0 + 0.025, zCenter);
    const midEnd = roofPoint(side, Math.min(0.99, t1 - 0.025), zCenter + 0.01);
    shelterCord(midStart, midEnd, 0.012, ribMaterial);
  };
  for (const side of [-1, 1]) {
    // 아래쪽 잎을 먼저 깔고, 위쪽 잎을 겹쳐 비를 막는 초가지붕처럼 구성
    for (let row = 0; row < 2; row++) {
      const t0 = row === 0 ? 0.30 : 0.035;
      const t1 = row === 0 ? 0.995 : 0.73;
      const spacing = 0.37;
      for (let i = 0; i < 8; i++) {
        const z = -1.28 + i * spacing + (row ? 0.12 : 0);
        addGrassFrond(side, t0, t1, z, 0.245, shelterLeafMats[(i + row * 2) % shelterLeafMats.length], shelterTwig);
      }
    }
    // 외곽 가장자리에는 늘어진 잎과 가는 가지를 보태 야생 재료의 질감을 강조
    for (let i = 0; i < 6; i++) {
      const z = -1.22 + i * 0.48;
      addGrassFrond(side, 0.62, 0.995, z + 0.04, 0.18, i % 2 ? leafDark : leafGreen, shelterFiber);
    }
  }
  // 바닥은 가느다란 가지와 낙엽을 엮어 만든 깔개
  const floorBase = new Mesh(new THREE.BoxGeometry(1.72, 0.07, 2.45), shelterGround);
  floorBase.position.set(0, 0.06, 0);
  floorBase.receiveShadow = true;
  shelter.add(floorBase);
  for (let i = 0; i < 11; i++) {
    const x = -0.78 + i * 0.156;
    shelterCord([x, 0.105, -1.18], [x + R(-0.025, 0.025), 0.105, 1.18], 0.025, i % 3 ? shelterTwig : shelterBranchLight);
  }
  // 네 모서리의 나무 말뚝과 덩굴 고정줄
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const anchorX = sx * 1.62, anchorZ = sz * 1.67;
      shelterCord([sx * 0.82, 0.54, sz * 1.02], [anchorX, 0.07, anchorZ], 0.018, shelterFiber);
      const stake = new Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.32, 6), shelterBranch);
      stake.position.set(anchorX, 0.16, anchorZ);
      stake.rotation.z = -sx * 0.23;
      stake.rotation.x = sz * 0.12;
      stake.castShadow = true;
      shelter.add(stake);
    }
  }
  // 입구는 앞쪽을 완전히 막지 않아 몸을 숙여 드나들 수 있다.
  const entranceLintel = shelterCord([-0.5, 0.12, halfL * 0.88], [0.5, 0.12, halfL * 0.88], 0.035, shelterTwig);
  entranceLintel.visible = true;

  // 보강 1단계: 추가 지지대와 가로대를 덧대 바람에 흔들리지 않게 한다.
  const shelterUpgrade1 = new Group();
  shelterUpgrade1.name = "shelterUpgrade1";
  shelterUpgrade1.visible = false;
  const addUpgradeBeam = (parent, a, b, radius, material, sides = 7) => {
    const p1 = new Vector3(...a), p2 = new Vector3(...b);
    const delta = p2.clone().sub(p1);
    const beam = new Mesh(new THREE.CylinderGeometry(radius * 0.82, radius, delta.length(), sides), material);
    beam.position.copy(p1).add(p2).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), delta.clone().normalize());
    beam.castShadow = true; beam.receiveShadow = true;
    parent.add(beam);
    return beam;
  };
  for (const side of [-1, 1]) {
    for (const z of [-0.95, 0.95]) {
      addUpgradeBeam(shelterUpgrade1, [side * 1.02, 0.16, z], [side * 0.34, 1.42, z], 0.052, shelterBranchLight);
    }
    addUpgradeBeam(shelterUpgrade1, [side * 0.92, 0.48, -1.18], [side * 0.92, 0.48, 1.18], 0.038, shelterTwig);
  }
  addUpgradeBeam(shelterUpgrade1, [-0.55, 1.12, 0], [0.55, 1.12, 0], 0.034, shelterFiber, 5);
  shelter.add(shelterUpgrade1);

  // 보강 2단계: 바닥에 마른 잎 침상을 덧대고 옆면 바람막이를 보강한다.
  const shelterUpgrade2 = new Group();
  shelterUpgrade2.name = "shelterUpgrade2";
  shelterUpgrade2.visible = false;
  const bedBase = new Mesh(new THREE.BoxGeometry(1.08, 0.11, 1.55), shelterBranch);
  bedBase.position.set(0, 0.18, -0.02);
  bedBase.castShadow = true; bedBase.receiveShadow = true;
  shelterUpgrade2.add(bedBase);
  const dryLeafBed = new Mesh(new THREE.BoxGeometry(0.98, 0.075, 1.44), leafLight);
  dryLeafBed.position.set(0, 0.27, -0.02);
  dryLeafBed.castShadow = true; dryLeafBed.receiveShadow = true;
  shelterUpgrade2.add(dryLeafBed);
  for (let i = 0; i < 7; i++) {
    const tuft = new Mesh(new THREE.BoxGeometry(0.055, 0.025, 1.28), i % 2 ? leafGreen : leafLight);
    tuft.position.set(-0.42 + i * 0.14, 0.32 + (i % 2) * 0.006, -0.02);
    tuft.rotation.y = (i % 3 - 1) * 0.025;
    shelterUpgrade2.add(tuft);
  }
  for (const side of [-1, 1]) {
    const windbreak = new Mesh(new THREE.BoxGeometry(0.035, 0.42, 1.85), leafDark);
    windbreak.position.set(side * 0.88, 0.43, 0);
    windbreak.rotation.z = side * -0.10;
    windbreak.castShadow = true; windbreak.receiveShadow = true;
    shelterUpgrade2.add(windbreak);
  }
  shelter.add(shelterUpgrade2);

  shelter.position.set(0, 0, 0);
  shelter.visible = false;
  shelter.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const shelterModels = {};
  const shelterRel = { beach: [-5.2, -1.0], jungle: [4.2, 1.6], reef: [-5.6, -3.4], cave: [3.8, 3.5], cliff: [5.2, 2.8] };
  const shelterSites = {};
  for (const [place, [dx, dz]] of Object.entries(shelterRel)) {
    const [sx, sz] = PW(place, dx, dz);
    shelterSites[place] = { x: sx, z: sz, rot: PHI };
    const model = shelter.clone(true);
    model.position.set(sx, heightAt(sx, sz), sz);
    model.rotation.y = PHI;
    model.visible = false;
    shelterModels[place] = model;
    root.add(model);
    reg(`shelter-${place}`, "shelter", model.position, model, { place, reach: 2.6, active: false });
  }

  // ── 멧돼지 (조우 연출: 돌진 → 대치 → 도주) ──
  const boar = new Group();
  const bm = std(0x3a261a), legs = [];
  { const body = new Mesh(new THREE.SphereGeometry(1, 12, 10), bm); body.scale.set(1.0, 0.8, 1.55); body.position.y = 1.1; boar.add(body);
    const hump = new Mesh(new THREE.SphereGeometry(0.7, 10, 8), std(0x2c1c12)); hump.position.set(0, 1.65, 0.4); boar.add(hump);
    const head = new Mesh(new THREE.SphereGeometry(0.6, 10, 8), bm); head.position.set(0, 1.0, -1.55); boar.add(head);
    const snout = new Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.6, 8), std(0x6b4a3a)); snout.rotation.x = Math.PI / 2; snout.position.set(0, 0.9, -2.05); boar.add(snout);
    for (const s of [-1, 1]) {
      const tusk = new Mesh(new THREE.ConeGeometry(0.07, 0.6, 6), std(0xf3efe6)); tusk.position.set(0.3 * s, 0.75, -2.0); tusk.rotation.set(-0.5, 0, 0.5 * s); boar.add(tusk);
      const ear = new Mesh(new THREE.ConeGeometry(0.16, 0.4, 5), bm); ear.position.set(0.38 * s, 1.55, -1.4); boar.add(ear);
      const eye = new Mesh(new THREE.SphereGeometry(0.09, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff4a2a })); eye.position.set(0.3 * s, 1.15, -1.95); boar.add(eye);
    }
    for (const [lx, lz] of [[-0.5, -0.9], [0.5, -0.9], [-0.5, 0.8], [0.5, 0.8]]) {
      const lg = new Group(); lg.position.set(lx, 0.8, lz);
      const leg = new Mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.9, 6), bm); leg.position.y = -0.45; lg.add(leg); boar.add(lg); legs.push(lg);
    }
    boar.traverse((o) => { if (o.isMesh) o.castShadow = true; }); }
  boar.visible = false;
  root.add(boar);
  const boarSt = { mode: "idle", t: 0, from: new Vector3(), to: new Vector3() };
  const dust = [];
  for (let i = 0; i < 8; i++) { const d = new Mesh(new THREE.SphereGeometry(0.5, 6, 5), new THREE.MeshBasicMaterial({ color: 0xd9c7a3, transparent: true, opacity: 0, depthWrite: false })); boar.add(d); dust.push(d); }

  // ── 환경(낮/밤/날씨/물때) ──
  const cur = { top: new Color(), bottom: new Color(), fog: new Color(), sunCol: new Color(), hemiSky: new Color(), hemiGnd: new Color(), water: new Color(), cloudCol: new Color(), fogD: 0.0065, sun: 2.6, hemi: 1, stars: 0, cloud: 0.35, dir: DIR_DAY.clone() };
  Object.keys(ENV.clear).forEach((k) => { if (cur[k] instanceof Color) cur[k].copy(ENV.clear[k]); });
  let tgt = ENV.clear, tgtDir = DIR_DAY, night = false, weather = "clear", flash = 0, nextBolt = 6;
  function setEnv(isNight, w, lowTide) {
    night = !!isNight; weather = w || "clear";
    tgt = ENV[night ? "night" : weather] || ENV.clear;
    tgtDir = night ? DIR_NIGHT : DIR_DAY;
    waterTarget = lowTide === false ? 0.55 : 0;
  }
  function applyEnv(dt, focus) {
    const k = 1 - Math.exp(-dt * 1.7);
    for (const key of ["top", "bottom", "fog", "sunCol", "hemiSky", "hemiGnd", "water", "cloudCol"]) cur[key].lerp(tgt[key], k);
    for (const key of ["fogD", "sun", "hemi", "stars", "cloud"]) cur[key] = lerp(cur[key], tgt[key] + (key === "fogD" && night && weather === "storm" ? 0.008 : 0), k);
    cur.dir.lerp(tgtDir, k).normalize();
    skyMat.uniforms.top.value.copy(cur.top);
    skyMat.uniforms.bottom.value.copy(cur.bottom);
    scene.fog.color.copy(cur.fog);
    scene.fog.density = cur.fogD;
    hemi.color.copy(cur.hemiSky); hemi.groundColor.copy(cur.hemiGnd); hemi.intensity = cur.hemi;
    sun.color.copy(cur.sunCol); sun.intensity = cur.sun + flash * 8;
    sun.position.copy(focus).addScaledVector(cur.dir, 100); sun.target.position.copy(focus); sun.target.updateMatrixWorld();
    sunDisc.position.copy(focus).addScaledVector(cur.dir, 330); moonDisc.position.copy(focus).addScaledVector(cur.dir, 330);
    sunDisc.visible = !night && weather !== "storm"; moonDisc.visible = night;
    stars.material.opacity = cur.stars; stars.position.copy(focus);
    waterMat.color.copy(cur.water);
    cloudMat.opacity = clamp(cur.cloud, 0, 1) * 0.9; cloudMat.color.copy(cur.cloudCol);
    if (weather === "storm") { nextBolt -= dt; if (nextBolt < 0) { flash = 1; nextBolt = 3 + Math.random() * 6; } }
    flash = Math.max(0, flash - dt * 3.2);
    skyMat.uniforms.top.value.lerp(new Color(0xdfe8ff), flash * 0.6);
  }

  function setMarker(place, st) {
    const m = markers[place];
    if (!m) return;
    Object.assign(m.state, st);
    const key = `${m.state.found}|${m.state.here}|${m.state.go}`;
    if (key === m.shown) return;
    m.shown = key;
    const col = m.state.go ? 0xffa95a : m.state.here ? 0x6fe3a1 : 0xd8e4ea;
    m.ring.material.color.setHex(m.state.found ? col : 0x8d99a3);
    m.pillar.material.color.setHex(m.state.go ? 0xffa95a : 0x6fe3a1);
    m.label.userData.set(m.state.found ? PLACES[place].label : "???", m.state.go ? "#ffd9a0" : "#ffffff");
  }
  function setFire(on, place, spot) {
    fireOn = on;
    fire.visible = on;
    fireThing.active = on;
    if (on) {
      const P = PLACES[place] || PLACES.beach;
      const x = spot ? spot.x : P.x + 2.6, z = spot ? spot.z : P.z - 1.8;
      fire.position.set(x, heightAt(x, z), z);
    }
  }
  function setShelters(places = [], upgrades = {}, spots = {}) {
    const active = new Set(Array.isArray(places) ? places : []);
    for (const [place, model] of Object.entries(shelterModels)) {
      const isBuilt = active.has(place);
      const tier = Math.max(0, Math.min(2, Number(upgrades?.[place]) || 0));
      const sp = (spots && spots[place]) || shelterSites[place];
      model.position.set(sp.x, heightAt(sp.x, sp.z), sp.z);
      model.rotation.y = sp.rot ?? PHI;
      model.visible = isBuilt;
      things.get(`shelter-${place}`).active = isBuilt;
      const frame = model.getObjectByName("shelterUpgrade1");
      const bed = model.getObjectByName("shelterUpgrade2");
      if (frame) frame.visible = isBuilt && tier >= 1;
      if (bed) bed.visible = isBuilt && tier >= 2;
    }
  }
  function setShelter(on, place = "jungle") {
    setShelters(on ? [place] : []);
  }
  function setRaft(built, damaged = false, spot = null) {
    const sp = spot || raftSite;
    raftModel.position.set(sp.x, Math.max(heightAt(sp.x, sp.z), 0.02), sp.z);
    raftModel.rotation.y = sp.rot ?? raftSite.rot;
    raftThing.active = !!built;
    raftModel.visible = !!built;
    raftDamageMarks.visible = !!built && !!damaged;
    // 출항 실패 후 파손 플래그가 해제되면 원래의 완성된 뗏목 모습으로 복귀한다.
    raftSail.rotation.z = damaged ? -0.055 : 0;
  }
  function setLifeboat(found, hasOars = false) {
    lifeboatModel.visible = !!found;
    // '노'를 소지품에서 잃어버리면 다음 상태 갱신에서 즉시 3D 노도 숨긴다.
    lifeboatOars.visible = !!found && !!hasOars;
  }
  function setBoar(on, focus, cam) {
    if (on && boarSt.mode === "idle") {
      // 카메라 맞은편(화면 안쪽)에서 플레이어 쪽으로 돌진해 오게 한다
      const a = cam ? Math.atan2(focus.z - cam.z, focus.x - cam.x) + (Math.random() - 0.5) * 1.0 : Math.random() * Math.PI * 2;
      let sx = focus.x + Math.cos(a) * 26, sz = focus.z + Math.sin(a) * 26;
      for (let i = 0; i < 12 && heightAt(sx, sz) < 0.3; i++) { sx = lerp(sx, focus.x, 0.15); sz = lerp(sz, focus.z, 0.15); }
      boarSt.from.set(sx, heightAt(sx, sz), sz);
      boarSt.to.set(focus.x + Math.cos(a) * 3.6, 0, focus.z + Math.sin(a) * 3.6);
      boarSt.to.y = heightAt(boarSt.to.x, boarSt.to.z);
      boarSt.mode = "charge"; boarSt.t = 0; boar.visible = true;
    } else if (!on && (boarSt.mode === "charge" || boarSt.mode === "stand")) {
      boarSt.mode = "flee"; boarSt.t = 0; boarSt.from.copy(boar.position);
      boarSt.to.set(boar.position.x + (boar.position.x - focus.x) * 8, 0, boar.position.z + (boar.position.z - focus.z) * 8);
    }
  }

  const AB = new Vector3(), tgtPt = new Vector3();
  function fadeCanopy(cam, focus, dt) {
    tgtPt.set(focus.x, focus.y + 1.6, focus.z);
    AB.subVectors(tgtPt, cam);
    const L2 = AB.lengthSq() || 1;
    let dirty = false;
    for (const c of canopyData) {
      const u = clamp(((c.x - cam.x) * AB.x + (c.y - cam.y) * AB.y + (c.z - cam.z) * AB.z) / L2, 0, 1);
      const d = Math.hypot(c.x - (cam.x + AB.x * u), c.y - (cam.y + AB.y * u), c.z - (cam.z + AB.z * u));
      const block = u > 0.02 && u < 0.97 && d < c.sx + 1.7;
      const nk = lerp(c.k, block ? 0 : 1, 1 - Math.exp(-dt * 9));
      if (Math.abs(nk - c.k) > 0.004) {
        c.k = nk;
        dummy.position.set(c.x, c.y, c.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(c.sx * nk, c.sy * nk, c.sz * nk); dummy.updateMatrix();
        canopyI.setMatrixAt(c.i, dummy.matrix);
        dirty = true;
      }
    }
    if (dirty) canopyI.instanceMatrix.needsUpdate = true;
  }

  function update(t, dt, focus, camPos) {
    applyEnv(dt, focus);
    fadeCanopy(camPos, focus, dt);
    // 바다: 파도 + 수위
    waterLevel = lerp(waterLevel, waterTarget, 1 - Math.exp(-dt * 0.8));
    farWater.position.y = waterLevel - 0.03;
    for (let i = 0; i < wp.count; i++) {
      const x = wBase[i * 3], z = wBase[i * 3 + 2];
      wp.setY(i, waterLevel + Math.sin(x * 0.3 + t * 1.4) * 0.09 + Math.cos(z * 0.26 + t * 1.1) * 0.08 + Math.sin((x + z) * 0.15 + t * 0.7) * 0.06);
    }
    wp.needsUpdate = true;
    if (++frame % 3 === 0) wg.computeVertexNormals();
    cloudGroup.rotation.y += dt * 0.004;
    for (const f of anim) f(t, dt, focus);
    // 갈매기
    const birdsOn = !night && weather !== "storm";
    gulls.forEach((b) => {
      b.g.visible = birdsOn; if (!birdsOn) return;
      b.a += b.s * dt;
      b.g.position.set(Math.cos(b.a) * b.r, b.h + Math.sin(t * 0.7 + b.r) * 1.2, Math.sin(b.a) * b.r * 0.8);
      b.g.rotation.y = -b.a + (b.s > 0 ? 0 : Math.PI) + Math.PI / 2;
      const flap = Math.sin(t * 7 + b.r) * 0.5;
      b.wl.rotation.z = flap; b.wr.rotation.z = -flap;
    });
    // 게
    crabs.forEach((c) => {
      const show = !night && !c.hidden;
      c.g.visible = show; c.thing.active = show; // 밤에는 숨고, 잡힌 게는 오늘 나타나지 않는다
      if (!show) return;
      c.timer -= dt;
      if (c.timer < 0) { c.dir = Math.random() * 6.28; c.timer = 1 + Math.random() * 2.5; }
      let speed = 1.1;
      const fdx = c.g.position.x - focus.x, fdz = c.g.position.z - focus.z;
      if (Math.hypot(fdx, fdz) < 3.4) { c.dir = Math.atan2(fdz, fdx); speed = 2.8; } // 사람이 다가오면 옆으로 달아난다
      const nx = c.g.position.x + Math.cos(c.dir) * dt * speed, nz = c.g.position.z + Math.sin(c.dir) * dt * speed, h = heightAt(nx, nz);
      if (h > 0.25 && h < 1.5 && LZ(nx, nz) > 18) { c.g.position.set(nx, h + 0.15, nz); c.g.rotation.y = -c.dir + Math.PI / 2; } else c.dir += 2.4;
    });
    // 반딧불
    fireflies.material.opacity = lerp(fireflies.material.opacity, night ? 0.95 : 0, 0.05);
    ffBase.forEach(([x, y, z, ph], i) => ffPos.set([x + Math.sin(t * 0.6 + ph) * 1.4, y + Math.sin(t * 0.9 + ph * 2) * 0.6, z + Math.cos(t * 0.5 + ph) * 1.4], i * 3));
    ffGeo.attributes.position.needsUpdate = true;
    // 비
    const rainOn = weather === "storm";
    rain.material.opacity = lerp(rain.material.opacity, rainOn ? 0.5 : 0, 0.08);
    if (rain.material.opacity > 0.02) {
      for (let i = 0; i < RAIN; i++) {
        const o = rainOff[i];
        o[1] -= 30 * dt; if (o[1] < 0) o[1] += 32;
        const x = focus.x + o[0], y = focus.y + o[1] - 3, z = focus.z + o[2];
        rainPos.set([x, y, z, x - 0.12, y + 0.9, z - 0.05], i * 6);
      }
      rainGeo.attributes.position.needsUpdate = true;
    }
    // 모닥불
    if (fireOn) {
      flames.forEach((f, i) => { f.scale.set(1 + Math.sin(t * 9 + i) * 0.1, 1 + Math.sin(t * 13 + i * 2) * 0.16, 1 + Math.cos(t * 11 + i) * 0.1); f.rotation.y = t * 2 + i; });
      fireLight.intensity = (night ? 7 : 3.4) + Math.sin(t * 17) * 0.8 + Math.sin(t * 7.3) * 0.6;
      emSeed.forEach(([ph, ox, oz], i) => { const u = ((t * 0.7 + ph) % 3) / 3; emPos.set([ox + Math.sin(t + ph) * 0.3 * u, 0.9 + u * 3.2, oz + Math.cos(t + ph) * 0.3 * u], i * 3); });
      emGeo.attributes.position.needsUpdate = true;
    }
    // 멧돼지
    if (boarSt.mode !== "idle") {
      boarSt.t += dt;
      const run = (dur, ease) => { const u = clamp(boarSt.t / dur, 0, 1), e = ease ? u * u * (3 - 2 * u) : u; boar.position.lerpVectors(boarSt.from, boarSt.to, e); boar.position.y = heightAt(boar.position.x, boar.position.z); return u; };
      // 멧돼지의 머리는 모델의 -Z 쪽에 있다. target을 향해 -Z가 가리키도록 회전한다(예전엔 +π가 붙어 등을 돌리고 있었다).
      const face = (target) => { boar.rotation.y = Math.atan2(boar.position.x - target.x, boar.position.z - target.z); };
      if (boarSt.mode === "charge") { const u = run(1.5, false); face(focus); legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 22 + i * 1.6) * 0.8)); if (u >= 1) { boarSt.mode = "stand"; boarSt.t = 0; } }
      else if (boarSt.mode === "stand") { face(focus); boar.position.y = heightAt(boar.position.x, boar.position.z) + Math.abs(Math.sin(t * 7)) * 0.08; legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 6 + i) * 0.12)); }
      else if (boarSt.mode === "flee") { const u = run(1.3, true); face(boarSt.to); legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 24 + i * 1.6) * 0.8)); if (u >= 1) { boarSt.mode = "idle"; boar.visible = false; } }
      dust.forEach((d, i) => { const u = ((t * 1.4 + i / 8) % 1); d.position.set(Math.sin(i * 2.1) * 0.9, 0.3 + u * 1.2, 1.4 + u * 1.5); d.scale.setScalar(0.4 + u); d.material.opacity = boarSt.mode === "idle" ? 0 : (1 - u) * 0.35; });
    }
  }

  // ════════ 직접 상호작용 오브젝트 · 동물 · 물고기 · 구조물 ════════
  const hitMat = () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  const scatterX = (n, test, tries = 6000) => {
    const out = [];
    for (let t = 0; t < tries && out.length < n; t++) {
      const x = XR(-48, 48), z = XR(-48, 48), h = heightAt(x, z);
      if (test(x, z, h)) out.push([x, z, h]);
    }
    return out;
  };
  const taken = [];
  const free = (x, z, r) => !taken.some(([tx, tz, tr]) => Math.hypot(tx - x, tz - z) < r + tr);
  const claim = (x, z, r) => taken.push([x, z, r]);
  const addHit = (g, r, h, y) => { const m = new Mesh(new THREE.CylinderGeometry(r, r, h, 8), hitMat()); m.position.y = y; g.add(m); };

  // 바나나 나무 (밀림)
  {
    const leafM = std(0x3f9d4a, { side: THREE.DoubleSide }), stemM = std(0x6b8f3a), fruitM = std(0xf2d03b, { emissive: 0x3a2f00, emissiveIntensity: 0.15 });
    const leafGeo = new THREE.BoxGeometry(2.3, 0.04, 0.75).translate(1.15, 0, 0);
    scatterX(10, (x, z, h) => h > 1.8 && h < 5.5 && rockiness(x, z) < 0.2 && !nearAnchor(x, z, 5) && !nearPath(x, z, 2.4) && free(x, z, 2.6)).forEach(([x, z, h], i) => {
      claim(x, z, 2.6);
      const g = new Group();
      g.position.set(x, h - 0.05, z);
      g.rotation.y = XR(0, 6.28);
      const stem = new Mesh(new THREE.CylinderGeometry(0.15, 0.24, 2.6, 7), stemM); stem.position.y = 1.3; g.add(stem);
      const crown = new Group(); crown.position.y = 2.55;
      for (let k = 0; k < 6; k++) { const l = new Mesh(leafGeo, leafM); l.rotation.set(0, (k / 6) * Math.PI * 2, -0.5); crown.add(l); }
      g.add(crown);
      const bunch = new Group(); bunch.position.set(0.28, 2.3, 0);
      for (let k = 0; k < 6; k++) { const b = new Mesh(new THREE.CapsuleGeometry(0.07, 0.42, 3, 6), fruitM); b.position.set(Math.cos(k) * 0.13, -0.2 - (k % 2) * 0.05, Math.sin(k) * 0.13); b.rotation.z = Math.cos(k) * 0.35; bunch.add(b); }
      g.add(bunch);
      g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      addHit(g, 1.0, 3.6, 1.8);
      root.add(g);
      reg(`banana-${i}`, "banana", new Vector3(x, h + 1.6, z), g, { reach: 2.3, onDepleted: (dep) => { bunch.visible = !dep; } });
    });
  }
  // 열매 덤불
  {
    const bushM = std(0x2f7f44, { flatShading: true }), berryM = std(0xd63a4a, { emissive: 0x4a0a12, emissiveIntensity: 0.2 });
    scatterX(14, (x, z, h) => h > 1.6 && h < 6 && rockiness(x, z) < 0.25 && !nearAnchor(x, z, 4.5) && !nearPath(x, z, 2) && free(x, z, 1.8)).forEach(([x, z, h], i) => {
      claim(x, z, 1.8);
      const g = new Group(); g.position.set(x, h, z);
      for (let k = 0; k < 4; k++) { const b = new Mesh(new THREE.IcosahedronGeometry(XR(0.45, 0.7), 0), bushM); b.position.set(XR(-0.5, 0.5), 0.45, XR(-0.5, 0.5)); g.add(b); }
      const berries = new Group();
      for (let k = 0; k < 9; k++) { const b = new Mesh(new THREE.SphereGeometry(0.1, 6, 5), berryM); const a = XR(0, 6.28), rr = XR(0.3, 0.75); b.position.set(Math.cos(a) * rr, XR(0.45, 0.95), Math.sin(a) * rr); berries.add(b); }
      g.add(berries);
      g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      addHit(g, 1.0, 1.4, 0.7);
      root.add(g);
      reg(`fruit-${i}`, "fruit", new Vector3(x, h + 0.6, z), g, { reach: 2.0, onDepleted: (dep) => { berries.visible = !dep; } });
    });
  }
  // 조개(모래밭)와 표류목(해변)
  {
    const shellM = std(0xf3e1d0, { roughness: 0.5 }), shellM2 = std(0xe9a8b8, { roughness: 0.5 });
    scatterX(26, (x, z, h) => h > 0.14 && h < 0.7 && !nearAnchor(x, z, 2.5) && !nearPath(x, z, 1.2) && free(x, z, 1.4)).forEach(([x, z, h], i) => {
      claim(x, z, 1.4);
      const g = new Group(); g.position.set(x, h + 0.05, z); g.rotation.y = XR(0, 6.28);
      const sh = new Mesh(new THREE.SphereGeometry(0.2, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), i % 2 ? shellM : shellM2); sh.scale.set(1.2, 0.7, 1); g.add(sh);
      addHit(g, 0.65, 0.6, 0.2);
      root.add(g);
      reg(`shell-${i}`, "shell", new Vector3(x, h + 0.1, z), g, { reach: 1.6, hideWhenDepleted: true });
    });
    // 암초 주변 조개: 암초 메뉴의 ‘조개를 줍는다’를 대신한다 (번호 40번부터, 서버가 암초 조개로 안다)
    {
      const rp = PLACES.reef, cand = [];
      for (let t = 0; t < 900 && cand.length < 16; t++) {
        const a = XR(0, 6.28), r = XR(2.5, t < 500 ? 9 : 14), x = rp.x + Math.cos(a) * r, z = rp.z + Math.sin(a) * r, h = heightAt(x, z);
        if (h > -0.3 && h < 1.2 && !nearPath(x, z, 1.0) && free(x, z, 1.1) && cand.every(([cx, cz]) => Math.hypot(cx - x, cz - z) > 1.2)) { cand.push([x, z, h]); claim(x, z, 1.1); }
      }
      cand.forEach(([x, z, h], k) => {
        const g = new Group(); g.position.set(x, Math.max(h, -0.15) + 0.05, z); g.rotation.y = XR(0, 6.28);
        const sh = new Mesh(new THREE.SphereGeometry(0.24, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), k % 2 ? shellM : shellM2); sh.scale.set(1.25, 0.75, 1); g.add(sh);
        const sh2 = new Mesh(new THREE.SphereGeometry(0.18, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), k % 2 ? shellM2 : shellM); sh2.scale.set(1.2, 0.7, 1); sh2.position.set(0.34, 0, 0.12); g.add(sh2);
        addHit(g, 0.8, 0.7, 0.25);
        root.add(g);
        reg(`shell-${40 + k}`, "shell", new Vector3(x, h + 0.1, z), g, { reach: 1.9, hideWhenDepleted: true });
      });
    }
    const logM = std(0x8b7a62), logM2 = std(0x6e5f4b);
    scatterX(8, (x, z, h) => h > 0.2 && h < 0.9 && !nearAnchor(x, z, 3) && !nearPath(x, z, 1.5) && free(x, z, 2.2)).forEach(([x, z, h], i) => {
      claim(x, z, 2.2);
      const g = new Group(); g.position.set(x, h + 0.2, z); g.rotation.y = XR(0, 6.28);
      const a = new Mesh(new THREE.CylinderGeometry(0.17, 0.2, 2.2, 7), logM); a.rotation.z = Math.PI / 2; g.add(a);
      const b = new Mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.4, 6), logM2); b.rotation.z = Math.PI / 2; b.rotation.y = 0.6; b.position.set(0.3, 0.12, 0.35); g.add(b);
      g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      addHit(g, 1.1, 0.8, 0.3);
      root.add(g);
      reg(`wood-${i}`, "wood", new Vector3(x, h + 0.3, z), g, { reach: 1.9, hideWhenDepleted: true });
    });
  }

  // 물고기 (얕은 바다)
  const fishes = [];
  {
    const mats = [std(0xe8a23a, { roughness: 0.5 }), std(0x7fb8d8, { roughness: 0.5 }), std(0xd45a5a, { roughness: 0.5 })];
    const spot = () => { for (let t = 0; t < 600; t++) { const x = XR(-54, 54), z = XR(-54, 54), h = heightAt(x, z); if (h < -0.45 && h > -1.7 && Math.hypot(x, z - 3) < 56) return [x, z]; } return null; };
    for (let i = 0; i < 14; i++) {
      const sp = spot(); if (!sp) break;
      const g = new Group();
      const body = new Mesh(new THREE.SphereGeometry(0.3, 8, 6), mats[i % 3]); body.scale.set(1.7, 0.7, 0.55); g.add(body);
      const tail = new Group(); tail.position.x = -0.5;
      const fin = new Mesh(new THREE.ConeGeometry(0.2, 0.4, 4), mats[i % 3]); fin.rotation.z = Math.PI / 2; fin.position.x = -0.2; tail.add(fin); g.add(tail);
      const eye = new Mesh(new THREE.SphereGeometry(0.04, 5, 4), new THREE.MeshBasicMaterial({ color: 0x111111 })); eye.position.set(0.34, 0.08, 0.14); g.add(eye);
      const hit = new Mesh(new THREE.SphereGeometry(1.1, 8, 6), hitMat()); g.add(hit);
      g.position.set(sp[0], -0.4, sp[1]);
      root.add(g);
      const f = { g, tail, heading: XR(0, 6.28), speed: XR(0.8, 1.6), flee: 0, ph: XR(0, 6), respawn: 0 };
      f.thing = reg(`fish-${i}`, "fish", g.position, g, { reach: 7, ringR: 0.9 });
      f.spot = spot;
      fishes.push(f);
    }
    anim.push((t, dt) => {
      for (const f of fishes) {
        if (f.respawn > 0) {
          f.respawn -= dt;
          if (f.respawn <= 0) { const sp = f.spot(); if (sp) { f.g.position.set(sp[0], -0.4, sp[1]); f.g.visible = true; f.thing.active = true; } else f.respawn = 5; }
          continue;
        }
        f.flee = Math.max(0, f.flee - dt);
        const spd = f.speed * (f.flee > 0 ? 4.5 : 1);
        const nx = f.g.position.x + Math.cos(f.heading) * spd * dt, nz = f.g.position.z + Math.sin(f.heading) * spd * dt, h = heightAt(nx, nz);
        if (h < -0.4 && h > -1.9) { f.g.position.x = nx; f.g.position.z = nz; } else f.heading += Math.PI * (0.6 + Math.random() * 0.8);
        if (Math.random() < dt * 0.25) f.heading += (Math.random() - 0.5) * 1.6;
        f.g.position.y = waterLevel - 0.32 + Math.sin(t * 2.6 + f.ph) * 0.05;
        f.g.rotation.y = -f.heading;
        f.tail.rotation.y = Math.sin(t * (f.flee > 0 ? 24 : 11) + f.ph) * 0.55;
      }
    });
  }

  // 동물 (강아지·고양이·원숭이)
  const animals = {};
  {
    const M = (c) => std(c, { roughness: 0.92 });
    const eyes = (g, x, y, z) => { for (const s of [-1, 1]) { const e = new Mesh(new THREE.SphereGeometry(0.035, 5, 4), new THREE.MeshBasicMaterial({ color: 0x111111 })); e.position.set(x, y, z * s); g.add(e); } };
    const legSet = (g, mat, pts, len, r) => pts.map(([x, z]) => { const lg = new Group(); lg.position.set(x, len + 0.05, z); const l = new Mesh(new THREE.CylinderGeometry(r * 0.8, r, len, 6), mat); l.position.y = -len / 2; lg.add(l); g.add(lg); return lg; });
    const makers = {
      dog() {
        const g = new Group(), fur = M(0xc79a5a), dark = M(0x6b4a2a), light = M(0xf0dcb8);
        const body = new Mesh(new THREE.SphereGeometry(0.5, 10, 8), fur); body.scale.set(1.35, 0.72, 0.7); body.position.y = 0.78; g.add(body);
        const head = new Group(); head.position.set(0.68, 1.02, 0);
        head.add(new Mesh(new THREE.SphereGeometry(0.29, 10, 8), fur));
        const sn = new Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.2), light); sn.position.set(0.27, -0.06, 0); head.add(sn);
        const nose = new Mesh(new THREE.SphereGeometry(0.05, 6, 5), M(0x1a1a1a)); nose.position.set(0.43, -0.02, 0); head.add(nose);
        for (const s of [-1, 1]) { const ear = new Mesh(new THREE.BoxGeometry(0.12, 0.26, 0.1), dark); ear.position.set(-0.04, 0.2, 0.2 * s); ear.rotation.x = 0.4 * s; head.add(ear); }
        eyes(head, 0.2, 0.08, 0.13);
        g.add(head);
        const tail = new Group(); tail.position.set(-0.66, 0.95, 0);
        const tm = new Mesh(new THREE.CylinderGeometry(0.04, 0.07, 0.5, 6), fur); tm.position.y = 0.25; tail.add(tm); tail.rotation.z = 0.7; g.add(tail);
        const legs = legSet(g, fur, [[0.4, 0.2], [0.4, -0.2], [-0.38, 0.2], [-0.38, -0.2]], 0.5, 0.075);
        return { g, legs, tail, head, scale: 1 };
      },
      cat() {
        const g = new Group(), fur = M(0xd98a3d), stripe = M(0x9a5a22), white = M(0xf4efe6);
        const body = new Mesh(new THREE.SphereGeometry(0.4, 10, 8), fur); body.scale.set(1.5, 0.65, 0.62); body.position.y = 0.6; g.add(body);
        const chest = new Mesh(new THREE.SphereGeometry(0.2, 8, 6), white); chest.position.set(0.42, 0.52, 0); g.add(chest);
        const head = new Group(); head.position.set(0.6, 0.86, 0);
        head.add(new Mesh(new THREE.SphereGeometry(0.24, 10, 8), fur));
        for (const s of [-1, 1]) { const ear = new Mesh(new THREE.ConeGeometry(0.08, 0.2, 4), stripe); ear.position.set(0, 0.24, 0.15 * s); head.add(ear); }
        const nose = new Mesh(new THREE.SphereGeometry(0.03, 5, 4), M(0xd98a8a)); nose.position.set(0.23, -0.02, 0); head.add(nose);
        eyes(head, 0.19, 0.06, 0.1);
        g.add(head);
        const tail = new Group(); tail.position.set(-0.58, 0.7, 0);
        const t1 = new Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.55, 6), fur); t1.position.set(-0.1, 0.22, 0); t1.rotation.z = 0.5; tail.add(t1);
        const t2 = new Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.4, 6), stripe); t2.position.set(-0.27, 0.56, 0); t2.rotation.z = 0.15; tail.add(t2); g.add(tail);
        for (let k = 0; k < 3; k++) { const st = new Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.5), stripe); st.position.set(-0.15 + k * 0.17, 0.88 - Math.abs(k - 1) * 0.04, 0); g.add(st); }
        const legs = legSet(g, fur, [[0.34, 0.15], [0.34, -0.15], [-0.34, 0.15], [-0.34, -0.15]], 0.38, 0.055);
        return { g, legs, tail, head, scale: 1 };
      },
      monkey() {
        const g = new Group(), fur = M(0x7a5232), face = M(0xd9b48a), belly = M(0xb98f62);
        const body = new Mesh(new THREE.SphereGeometry(0.4, 10, 8), fur); body.scale.set(1.15, 1.1, 0.8); body.position.y = 0.85; body.rotation.z = -0.35; g.add(body);
        const bl = new Mesh(new THREE.SphereGeometry(0.26, 8, 6), belly); bl.position.set(0.14, 0.82, 0); bl.scale.set(0.8, 1, 0.9); g.add(bl);
        const head = new Group(); head.position.set(0.4, 1.38, 0);
        head.add(new Mesh(new THREE.SphereGeometry(0.28, 10, 8), fur));
        const fc = new Mesh(new THREE.SphereGeometry(0.2, 8, 6), face); fc.position.set(0.14, -0.02, 0); fc.scale.set(0.8, 1, 1); head.add(fc);
        for (const s of [-1, 1]) { const ear = new Mesh(new THREE.SphereGeometry(0.1, 6, 5), face); ear.position.set(-0.02, 0.02, 0.27 * s); head.add(ear); }
        eyes(head, 0.28, 0.07, 0.09);
        g.add(head);
        const tail = new Group(); tail.position.set(-0.4, 0.75, 0);
        let prev = tail, ang = 0.6;
        for (let k = 0; k < 4; k++) { const seg = new Group(); const m = new Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.34, 5), fur); m.position.y = 0.17; seg.add(m); seg.rotation.z = ang; seg.position.y = k ? 0.32 : 0; prev.add(seg); prev = seg; ang = 0.45; }
        g.add(tail);
        const arms = legSet(g, fur, [[0.2, 0.3], [0.2, -0.3]], 0.62, 0.06);
        arms.forEach((a) => { a.position.y = 1.15; });
        const legs = legSet(g, fur, [[-0.12, 0.2], [-0.12, -0.2]], 0.5, 0.07);
        return { g, legs: [...legs, ...arms], tail, head, scale: 0.85 };
      },
    };
    // 동물은 나무가 빽빽한 곳이 아니라 눈에 띄는 열린 땅에 산다
    const crowded = (px, pz, r) => spots.some(([tx, tz]) => Math.hypot(tx - px, tz - pz) < r) || rockSpots.some(([tx, tz]) => Math.hypot(tx - px, tz - pz) < 1.6);
    const landNear = (x, z, minH = 0.5) => {
      for (let r = 0; r < 26; r += 1.2) for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2 + r, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (heightAt(px, pz) > minH && heightAt(px, pz) < 5 && !nearAnchor(px, pz, 4) && !nearPath(px, pz, 1.2) && !crowded(px, pz, 4.2)) return [px, pz]; }
      return [x, z];
    };
    const emojiSprite = (emoji) => {
      const c = document.createElement("canvas"); c.width = 64; c.height = 64;
      const ctx = c.getContext("2d"); ctx.clearRect(0, 0, 64, 64); ctx.font = "44px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(emoji, 32, 36);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
      sp.scale.set(0.95, 0.95, 1); sp.renderOrder = 9;
      return sp;
    };
    const homes = { dog: PW("beach", -8, -7), cat: PW("cave", 6, 5), monkey: PW("jungle", -6, 4) };
    for (const kind of Object.keys(makers)) {
      const a = makers[kind]();
      a.g.scale.setScalar(a.scale);
      const hit = new Mesh(new THREE.CylinderGeometry(0.95, 0.95, 1.8, 8), hitMat()); hit.position.y = 0.9; a.g.add(hit);
      a.g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      const [hx, hz] = landNear(homes[kind][0], homes[kind][1], 0.7);
      a.home = new Vector3(hx, 0, hz);
      a.icon = emojiSprite({ dog: "🐶", cat: "🐱", monkey: "🐵" }[kind]);
      a.icon.position.y = 2.4 / a.scale;
      a.g.add(a.icon);
      a.g.position.set(hx, heightAt(hx, hz), hz);
      a.g.visible = false;
      root.add(a.g);
      Object.assign(a, { kind, present: false, tamed: false, heading: XR(0, 6.28), timer: XR(1, 4), moving: false, tx: hx, tz: hz, errand: null, hop: 0, ph: XR(0, 6), spd: 0 });
      a.thing = reg(`pet-${kind}`, "pet", a.g.position, a.g, { reach: 4.5, ringR: 1.0, active: false, petKind: kind }); // 주의: extra의 kind가 thing.kind("pet")를 덮어쓰지 않게 한다
      animals[kind] = a;
    }
    anim.push((t, dt, focus) => {
      for (const a of Object.values(animals)) {
        if (!a.present) continue;
        const g = a.g, dx = focus.x - g.position.x, dz = focus.z - g.position.z, dist = Math.hypot(dx, dz);
        let spd = 0, tx = null, tz = null, minH = a.tamed ? -0.1 : 0.3;
        if (a.errand) {
          a.errand.t += dt;
          if (a.errand.t < 1.5) { tx = a.errand.x; tz = a.errand.z; spd = 7; }
          else if (a.errand.t < 3.2) { tx = focus.x; tz = focus.z; spd = dist > 3 ? 7 : 0; }
          else a.errand = null;
        } else if (a.tamed) {
          if (dist > 45) { g.position.set(focus.x + 2, focus.y, focus.z + 2); }
          else if (dist > 3.4) { const k = 2.4 / dist; tx = focus.x - dx * k; tz = focus.z - dz * k; spd = Math.min(8, 2.2 + (dist - 3) * 1.4); }
        } else {
          a.timer -= dt;
          if (a.timer <= 0) { const ang = XR(0, 6.28), rr = XR(1, 6); tx = a.home.x + Math.cos(ang) * rr; tz = a.home.z + Math.sin(ang) * rr; if (heightAt(tx, tz) > 0.5 && !crowded(tx, tz, 1.6)) { a.tx = tx; a.tz = tz; a.moving = xr() < 0.7; } a.timer = XR(3, 7); }
          if (dist < 1.2) { const k = 1 / (dist || 1); tx = g.position.x - dx * k * 2; tz = g.position.z - dz * k * 2; spd = 1.8; } // 아주 가까이 다가갔을 때만 한 걸음 물러난다
          else if (a.moving) { tx = a.tx; tz = a.tz; spd = 1.5; if (Math.hypot(tx - g.position.x, tz - g.position.z) < 0.5) a.moving = false; }
        }
        let moved = 0;
        if (spd > 0 && tx !== null) {
          const vx = tx - g.position.x, vz = tz - g.position.z, d = Math.hypot(vx, vz);
          if (d > 0.15) {
            const nx = g.position.x + (vx / d) * spd * dt, nz = g.position.z + (vz / d) * spd * dt;
            if (heightAt(nx, nz) > minH) { g.position.x = nx; g.position.z = nz; moved = spd; } else a.timer = 0;
            let dh = Math.atan2(-vz, vx) - a.heading; dh = ((dh + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; a.heading += dh * Math.min(1, dt * 9);
          }
        } else if (dist < 9) {
          let dh = Math.atan2(-dz, dx) - a.heading; dh = ((dh + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; a.heading += dh * Math.min(1, dt * 4);
        }
        a.icon.visible = !a.tamed && dist < 30;
        a.icon.position.y = (2.3 + Math.sin(t * 2.4 + a.ph) * 0.12) / a.scale;
        a.hop = Math.max(0, a.hop - dt);
        const hopY = a.hop > 0 ? Math.sin((1 - a.hop / 0.6) * Math.PI) * 0.7 : 0;
        const sw = Math.sin(t * (moved > 4 ? 16 : 9) + a.ph) * (moved ? 0.75 : 0);
        a.legs.forEach((l, i) => { l.rotation.z = (i % 2 ? -sw : sw); });
        a.tail.rotation.x = Math.sin(t * (a.tamed ? 9 : 3) + a.ph) * (a.tamed ? 0.5 : 0.18);
        a.head.rotation.z = Math.sin(t * 1.3 + a.ph) * 0.06;
        g.rotation.y = a.heading;
        g.position.y += (heightAt(g.position.x, g.position.z) + hopY - g.position.y) * Math.min(1, dt * 14);
      }
    });
  }
  function setPets(pets) {
    for (const [kind, a] of Object.entries(animals)) {
      const p = pets && pets[kind];
      a.present = !!(p && p.present);
      a.tamed = !!(p && p.tamed);
      a.g.visible = a.present;
      a.thing.active = a.present;
    }
  }
  const petReact = (kind, what) => { const a = animals[kind]; if (a && what === "happy") a.hop = 0.6; };
  const petErrand = (kind) => {
    const a = animals[kind]; if (!a) return;
    for (let t = 0; t < 30; t++) { const ang = XR(0, 6.28), rr = XR(9, 14), x = a.g.position.x + Math.cos(ang) * rr, z = a.g.position.z + Math.sin(ang) * rr; if (heightAt(x, z) > 0.6) { a.errand = { t: 0, x, z }; return; } }
  };
  const fishHit = (id, ok) => {
    const f = fishes.find((q) => q.thing.id === id); if (!f) return;
    if (ok) { f.g.visible = false; f.thing.active = false; f.respawn = 18; } else { f.flee = 1.4; f.heading += Math.PI * (0.7 + Math.random() * 0.6); }
  };

  // 빗물 물통
  const barrelG = new Group();
  const barrelWater = new Mesh(new THREE.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2), new THREE.MeshPhongMaterial({ color: 0x4fb4d8, transparent: true, opacity: 0.85, shininess: 90 }));
  {
    const wood = std(0x8a5a2b), wood2 = std(0x6b4423), band = std(0x3c3c40, { metalness: 0.4, roughness: 0.5 });
    const body = new Mesh(new THREE.CylinderGeometry(0.58, 0.68, 1.3, 16, 1, true), wood); body.position.y = 0.65; barrelG.add(body);
    const inner = new Mesh(new THREE.CylinderGeometry(0.58, 0.68, 1.3, 16, 1, true), wood2); inner.material = std(0x4a2f18, { side: THREE.BackSide }); inner.position.y = 0.65; barrelG.add(inner);
    const bottom = new Mesh(new THREE.CircleGeometry(0.66, 16).rotateX(-Math.PI / 2), wood2); bottom.position.y = 0.05; barrelG.add(bottom);
    for (const y of [0.2, 0.65, 1.1]) { const b = new Mesh(new THREE.TorusGeometry(0.64 + (1.1 - y) * -0.04, 0.035, 6, 20).rotateX(Math.PI / 2), band); b.position.y = y; barrelG.add(b); }
    barrelWater.position.y = 0.4;
    barrelG.add(barrelWater);
    const hit = new Mesh(new THREE.CylinderGeometry(0.9, 0.9, 1.5, 8), hitMat()); hit.position.y = 0.75; barrelG.add(hit);
    barrelG.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    barrelG.visible = false;
    root.add(barrelG);
  }
  const barrelThing = reg("barrel", "barrel", barrelG.position, barrelG, { reach: 2.3, ringR: 1.1, active: false });
  function setBarrel(b) {
    barrelG.visible = !!b;
    barrelThing.active = !!b;
    if (!b) return;
    barrelG.position.set(b.x, heightAt(b.x, b.z), b.z);
    barrelWater.position.y = 0.25 + (Math.max(0, Math.min(3, b.water)) / 3) * 0.95;
    barrelWater.visible = b.water > 0;
  }

  // 건축 미리보기(고스트)
  const ghostOK = new THREE.MeshBasicMaterial({ color: 0x6fe3a1, transparent: true, opacity: 0.5, depthWrite: false });
  const ghostBad = new THREE.MeshBasicMaterial({ color: 0xff6a5a, transparent: true, opacity: 0.5, depthWrite: false });
  let ghost = null;
  function ghostSource(kind) {
    if (kind === "shelter") return shelter.clone(true);
    if (kind === "barrel") return barrelG.clone(true);
    if (kind === "raft") return raftModel.clone(true);
    const g = new Group(); // 모닥불
    g.add(new Mesh(new THREE.TorusGeometry(1.05, 0.12, 6, 20).rotateX(Math.PI / 2), std(0x777b80)).translateY(0.12));
    for (let i = 0; i < 4; i++) { const l = new Mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.4, 6), std(0x5a3a1e)); l.position.y = 0.25; l.rotation.set(Math.PI / 2 - 0.3, (i / 4) * Math.PI * 2, 0); g.add(l); }
    g.add(new Mesh(new THREE.ConeGeometry(0.5, 1.3, 8), std(0xff9a3a)).translateY(0.8));
    return g;
  }
  function showGhost(kind) {
    hideGhost();
    const g = ghostSource(kind);
    g.visible = true;
    g.traverse((o) => { if (o.isMesh) { o.material = ghostOK; o.castShadow = false; o.receiveShadow = false; } o.userData.iid = undefined; });
    g.position.set(0, -50, 0);
    root.add(g);
    ghost = { kind, g, ok: true };
  }
  function moveGhost(x, z, valid, rot = 0) {
    if (!ghost) return;
    const { g } = ghost;
    g.position.set(x, ghost.kind === "raft" ? Math.max(heightAt(x, z), 0.02) : heightAt(x, z), z);
    g.rotation.y = rot;
    if (ghost.ok !== !!valid) { ghost.ok = !!valid; g.traverse((o) => { if (o.isMesh) o.material = valid ? ghostOK : ghostBad; }); }
  }
  function hideGhost() { if (ghost) { root.remove(ghost.g); ghost = null; } }

  // 마우스를 올린 대상 표시 고리 · 채집 파편 · 흔들림
  const hoverRing = new Mesh(new THREE.RingGeometry(0.82, 1, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
  hoverRing.visible = false; hoverRing.renderOrder = 6;
  root.add(hoverRing);
  let hoverId = null;
  function setHover(id) {
    const t = id ? things.get(id) : null;
    hoverId = t && t.active ? id : null;
    hoverRing.visible = !!hoverId;
    if (hoverId) hoverRing.scale.setScalar(t.ringR || Math.max(0.8, Math.min(2.6, (t.reach || 2) * 0.5)));
  }
  const bursts = Array.from({ length: 28 }, () => {
    const m = new Mesh(new THREE.SphereGeometry(0.1, 5, 4), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true }));
    m.visible = false; root.add(m);
    return { m, v: new Vector3(), life: 0 };
  });
  function burst(pos, color = 0xcfe8a0, n = 10) {
    let k = 0;
    for (const b of bursts) {
      if (b.life > 0) continue;
      b.m.position.copy(pos); b.m.material.color.setHex(color); b.m.material.opacity = 1; b.m.visible = true;
      b.v.set(XR(-1.6, 1.6), XR(2.4, 4.6), XR(-1.6, 1.6)); b.life = XR(0.6, 1);
      if (++k >= n) break;
    }
  }
  const shakeThing = (id) => { const t = things.get(id); if (t) t.shakeT = 0.5; };
  anim.push((t, dt) => {
    for (const b of bursts) {
      if (b.life <= 0) continue;
      b.life -= dt; b.v.y -= 9 * dt; b.m.position.addScaledVector(b.v, dt);
      b.m.material.opacity = Math.max(0, b.life * 1.6);
      if (b.life <= 0) b.m.visible = false;
    }
    for (const th of things.values()) {
      if (th.shakeT > 0 && th.obj) {
        th.shakeT = Math.max(0, th.shakeT - dt);
        const a = Math.sin(th.shakeT * 46) * th.shakeT * 0.12;
        th.obj.scale.set(1 + a, 1 - a * 0.6, 1 + a);
        if (th.shakeT === 0) th.obj.scale.set(1, 1, 1);
      }
    }
    if (hoverId) {
      const th = things.get(hoverId);
      if (!th || !th.active) { hoverId = null; hoverRing.visible = false; } // 주워서 사라진 아이템 등: 고리도 함께 치운다
      else {
        hoverRing.position.set(th.pos.x, heightAt(th.pos.x, th.pos.z) + 0.18, th.pos.z);
        hoverRing.material.opacity = 0.65 + Math.sin(t * 7) * 0.25;
      }
    }
  });

  // ════════ 탐험 장소: 난파선 · 속삭이는 동굴 · 잊힌 유적 · 숨은 샘 · 보물 구덩이 ════════
  // 위치는 섬 번호(시드)로만 정해진다. 서버는 장소 id만 알고, 숨은 장소가 '보이는지'는 서버 상태(setSites)가 정한다.
  const siteInfo = {}; // id → { pos, obj, thing, radius }
  const clearAround = (cx, cz, rTree, rRock) => { // 장소를 지을 자리의 나무·바위를 치운다
    const zero = new THREE.Object3D();
    zero.scale.set(0, 0, 0); zero.position.set(0, -80, 0); zero.updateMatrix();
    spots.forEach(([x, z], i) => {
      if (Math.hypot(x - cx, z - cz) < rTree) {
        trunkI.setMatrixAt(i, zero.matrix); canopyI.setMatrixAt(i * 2, zero.matrix); canopyI.setMatrixAt(i * 2 + 1, zero.matrix);
        const t = things.get(`tree-${i}`); if (t) t.active = false;
      }
    });
    rockSpots.forEach(([x, z], i) => {
      if (Math.hypot(x - cx, z - cz) < rRock) { rockI.setMatrixAt(i, zero.matrix); const t = things.get(`rock-${i}`); if (t) t.active = false; }
    });
    trunkI.instanceMatrix.needsUpdate = true; canopyI.instanceMatrix.needsUpdate = true; rockI.instanceMatrix.needsUpdate = true;
  };
  const farFromPlaces = (x, z, r) => Object.values(PLACES).every((p) => Math.hypot(p.x - x, p.z - z) > r);
  const farFromSites = (x, z, r) => Object.values(siteInfo).every((s) => Math.hypot(s.pos.x - x, s.pos.z - z) > r);
  const flatness = (x, z, d = 2.2) => { const h = [heightAt(x + d, z), heightAt(x - d, z), heightAt(x, z + d), heightAt(x, z - d)]; return Math.max(...h) - Math.min(...h); };
  const bestOf = (cands, score) => { let best = null, bs = -Infinity; for (const c of cands) { const sc = score(c); if (sc > bs) { bs = sc; best = c; } } return best; };
  const mkMat = (c, o = {}) => std(c, { flatShading: true, roughness: 0.95, ...o });

  // 1) 난파선 — 해변 가까운 해안선에 비스듬히 얹혀 있다
  {
    const cands = [];
    const a0 = XR(0, 6.28);
    for (let k = 0; k < 36; k++) {
      const a = a0 + (k / 36) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
      let r = 8, last = null;
      for (; r < 62; r += 0.6) { const x = dx * r, z = 3 + dz * r; if (heightAt(x, z) < 0.25) break; last = [x, z, r]; }
      if (last && r < 62 && heightAt(last[0], last[1]) > 0.2 && flatness(last[0], last[1], 2) < 1.6) cands.push({ x: last[0], z: last[1], dx, dz });
    }
    // 난파선은 해변 가까이(해변 중심에서 약 17m)의 해안선에 얹는다. 선체가 해변의 뗏목 자리·은신처 자리와 겹치지 않을 만큼은 떨어뜨린다.
    const bp = PLACES.beach;
    const withD = cands.map((c) => ({ ...c, db: Math.hypot(bp.x - c.x, bp.z - c.z), dp: Math.min(...Object.entries(PLACES).filter(([k]) => k !== "beach").map(([, p]) => Math.hypot(p.x - c.x, p.z - c.z))) }));
    const best = bestOf(withD.filter((c) => c.db >= 14 && c.dp > 11), (c) => -Math.abs(c.db - 17) + XR(0, 0.8))
      || bestOf(withD.filter((c) => c.db >= 10), (c) => -c.db)
      || { x: bp.x - 17, z: bp.z - 4, dx: -1, dz: 0 };
    const g = new Group();
    const wood = mkMat(0x6b4a2c), dark = mkMat(0x3f2b1b), deckM = mkMat(0x8a6a44), cloth = mkMat(0xe8dcc0, { side: THREE.DoubleSide, transparent: true, opacity: 0.93 }), stone = mkMat(0x70767c);
    const shape = new THREE.Shape();
    shape.moveTo(-7.5, -2.2); shape.lineTo(3, -2.6); shape.quadraticCurveTo(7.4, -1.4, 8.4, 0); shape.quadraticCurveTo(7.4, 1.4, 3, 2.6); shape.lineTo(-7.5, 2.2); shape.closePath();
    const hull = new Mesh(new THREE.ExtrudeGeometry(shape, { depth: 2.4, bevelEnabled: false }).rotateX(-Math.PI / 2), wood);
    g.add(hull);
    const deck = new Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: false }).rotateX(-Math.PI / 2).scale(0.93, 1, 0.9), deckM); deck.position.y = 2.4; g.add(deck);
    for (let i = 0; i < 9; i++) { const pl = new Mesh(new THREE.BoxGeometry(14, 0.04, 0.05), dark); pl.position.set(0, 2.57, -1.8 + i * 0.45); g.add(pl); }
    const cab = new Mesh(new THREE.BoxGeometry(3.2, 1.9, 3.8), wood); cab.position.set(-5.2, 3.5, 0); g.add(cab);
    const roof = new Mesh(new THREE.BoxGeometry(3.6, 0.15, 4.1), dark); roof.position.set(-5.2, 4.5, 0.2); roof.rotation.z = 0.12; g.add(roof);
    for (const z of [-1.2, 1.2]) { const w = new Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.7), mkMat(0x101820)); w.position.set(-3.58, 3.7, z); g.add(w); }
    const door = new Mesh(new THREE.BoxGeometry(0.06, 1.3, 0.8), mkMat(0x1b120b)); door.position.set(-3.6, 3.2, 0); g.add(door);
    const mast = new Mesh(new THREE.CylinderGeometry(0.2, 0.28, 8, 7), dark); mast.position.set(1.4, 6.2, 0); mast.rotation.z = 0.22; g.add(mast);
    const yard = new Mesh(new THREE.CylinderGeometry(0.1, 0.1, 5, 6), dark); yard.position.set(2.0, 8.0, 0); yard.rotation.set(Math.PI / 2, 0, 0.22); g.add(yard);
    const sail = new Mesh(new THREE.PlaneGeometry(4.2, 4.4, 6, 6), cloth); sail.position.set(2.15, 5.7, 0); sail.rotation.y = Math.PI / 2; g.add(sail);
    const sp = sail.geometry.attributes.position; for (let i = 0; i < sp.count; i++) { sp.setZ(i, Math.sin(sp.getX(i) * 1.6 + sp.getY(i)) * 0.25); if (sp.getY(i) < -1.2) sp.setY(i, sp.getY(i) + Math.abs(Math.sin(sp.getX(i) * 3)) * 0.7); } sail.geometry.computeVertexNormals();
    const stump = new Mesh(new THREE.CylinderGeometry(0.15, 0.2, 3.4, 6), dark); stump.position.set(-0.6, 2.9, 1.1); stump.rotation.set(0.1, 0, Math.PI / 2 - 0.12); g.add(stump);
    const bow = new Mesh(new THREE.CylinderGeometry(0.1, 0.16, 4, 6), dark); bow.position.set(9.4, 2.7, 0); bow.rotation.z = -Math.PI / 2 + 0.35; g.add(bow);
    for (let i = 0; i < 6; i++) { const rib = new Mesh(new THREE.TorusGeometry(2.1, 0.09, 5, 10, Math.PI * 0.75), dark); rib.position.set(-6 + i * 2.2, 0.2, 2.45); rib.rotation.set(0, 0, 0.2); g.add(rib); }
    const hole = new Mesh(new THREE.BoxGeometry(2.6, 1.3, 0.3), mkMat(0x0c0805)); hole.position.set(1.2, 1.0, -2.55); g.add(hole);
    for (let i = 0; i < 6; i++) {
      const crate = new Mesh(i % 2 ? new THREE.BoxGeometry(0.9, 0.8, 0.9) : new THREE.CylinderGeometry(0.4, 0.45, 0.9, 8), i % 2 ? wood : mkMat(0x7b5530));
      crate.position.set(XR(-1, 5), 2.9, XR(-1.5, 1.5)); crate.rotation.y = XR(0, 3); g.add(crate);
    }
    for (let i = 0; i < 9; i++) { const rk = new Mesh(new THREE.DodecahedronGeometry(XR(0.7, 1.4), 0), stone); rk.position.set(XR(-8, 8), XR(-0.1, 0.5), (i % 2 ? 1 : -1) * XR(2.2, 3.4)); g.add(rk); }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const hit = new Mesh(new THREE.BoxGeometry(18, 8, 6.2), hitMat()); hit.position.set(0, 3.6, 0); g.add(hit);
    // 위치: 해안선에서 바다 쪽으로 조금 걸쳐 놓는다. 선체의 긴 축은 해안선과 나란히.
    const cx = best.x + best.dx * 3.2, cz = best.z + best.dz * 3.2;
    g.position.set(cx, Math.max(heightAt(cx, cz), -0.9) - 0.35, cz);
    g.rotation.set(0.05, Math.atan2(-best.dz, best.dx) * 1 + Math.PI / 2 * 0, 0.13);
    g.rotation.y = Math.atan2(-best.dx, best.dz); // 긴 축(x)이 해안선과 나란하도록
    root.add(g);
    claim(cx, cz, 9);
    const pos = new Vector3(best.x, heightAt(best.x, best.z) + 1, best.z); // 해안선의 마른 땅 쪽 (여기서 선체가 바다 쪽으로 이어진다)
    siteInfo.wreck = { pos, obj: g, radius: 0 };
    siteInfo.wreck.thing = reg("site-wreck", "site", pos, g, { site: "wreck", reach: 6, ringR: 3.2, active: true });
  }

  // 2) 속삭이는 동굴 — 산자락 비탈의 바위벽 (덩굴에 가려져 있다)
  {
    const cm = toW(ISL.mtn.x, ISL.mtn.z);
    const cands = [];
    for (let k = 0; k < 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      for (let r = 5; r <= 14; r += 1) {
        const x = cm[0] + Math.cos(a) * r, z = cm[1] + Math.sin(a) * r, h = heightAt(x, z);
        const inward = heightAt(x - Math.cos(a) * 1.8, z - Math.sin(a) * 1.8), outward = heightAt(x + Math.cos(a) * 1.8, z + Math.sin(a) * 1.8);
        if (h > 2.4 && h < 7 && inward - outward > 0.9 && farFromPlaces(x, z, 7.5) && !nearPath(x, z, 2.2) && farFromSites(x, z, 14)) cands.push({ x, z, h, a, steep: inward - outward });
      }
    }
    const best = bestOf(cands, (c) => c.steep + XR(0, 0.6)) || { x: cm[0] + 8, z: cm[1], h: heightAt(cm[0] + 8, cm[1]), a: 0 };
    clearAround(best.x, best.z, 3.4, 2.6);
    const g = new Group();
    const rock = mkMat(0x6c7078), rock2 = mkMat(0x565a61), vineM = mkMat(0x2f7f44), crystalM = new THREE.MeshStandardMaterial({ color: 0x66e0ff, emissive: 0x2aa8d8, emissiveIntensity: 0.9, roughness: 0.2, flatShading: true });
    for (const s of [-1, 1]) { const p = new Mesh(new THREE.DodecahedronGeometry(1.5, 0), rock); p.scale.set(0.9, 1.9, 1.1); p.position.set(s * 1.7, 1.6, 0); p.rotation.y = s; g.add(p); const q = new Mesh(new THREE.DodecahedronGeometry(1, 0), rock2); q.position.set(s * 2.4, 0.5, 0.5); g.add(q); }
    const lintel = new Mesh(new THREE.DodecahedronGeometry(1.6, 0), rock); lintel.scale.set(1.8, 0.7, 1); lintel.position.set(0, 3.4, 0); g.add(lintel);
    const back = new Mesh(new THREE.BoxGeometry(2.6, 3.2, 0.3), mkMat(0x05070a)); back.position.set(0, 1.5, -0.7); g.add(back);
    for (let i = 0; i < 8; i++) { const v = new Mesh(new THREE.CylinderGeometry(0.03, 0.04, XR(1.2, 2.6), 4), vineM); v.position.set(-1.5 + i * 0.43, 3 - 0.8, 0.9); g.add(v); }
    for (let i = 0; i < 6; i++) { const c = new Mesh(new THREE.OctahedronGeometry(XR(0.2, 0.42), 0), crystalM); c.scale.y = 2; c.position.set(XR(-1, 1), XR(0.2, 0.7), XR(-0.3, 0.4)); c.rotation.z = XR(-0.5, 0.5); g.add(c); }
    const glow = new THREE.PointLight(0x66e0ff, 0.0, 9); glow.position.set(0, 1.2, 0.3); g.add(glow);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    addHit(g, 2.6, 4, 2);
    g.position.set(best.x, best.h - 0.2, best.z);
    g.rotation.y = Math.atan2(Math.cos(best.a), Math.sin(best.a)); // 입구가 산 바깥쪽을 향한다
    g.visible = false;
    root.add(g);
    claim(best.x, best.z, 5);
    const pos = new Vector3(best.x, best.h + 1, best.z);
    siteInfo.cave2 = { pos, obj: g, radius: 11, glow };
    siteInfo.cave2.thing = reg("site-cave2", "site", pos, g, { site: "cave2", reach: 3.6, ringR: 2.6, active: false });
  }

  // 3) 잊힌 유적 — 밀림 안쪽의 이끼 낀 돌기둥 원
  {
    const J = PLACES.jungle, cands = [];
    for (let t = 0; t < 700; t++) {
      const a = XR(0, 6.28), r = XR(9, 24), x = J.x + Math.cos(a) * r, z = J.z + Math.sin(a) * r, h = heightAt(x, z);
      if (h > 2 && h < 5.4 && rockiness(x, z) < 0.2 && farFromPlaces(x, z, 10) && !nearPath(x, z, 3.5) && farFromSites(x, z, 13) && flatness(x, z, 3) < 0.9) {
        const trees = spots.filter(([tx, tz]) => Math.hypot(tx - x, tz - z) < 6).length;
        cands.push({ x, z, h, trees });
      }
    }
    const best = bestOf(cands, (c) => -c.trees + XR(0, 1.2)) || { x: J.x + 12, z: J.z + 8, h: heightAt(J.x + 12, J.z + 8), trees: 0 };
    clearAround(best.x, best.z, 6.2, 3.8);
    const g = new Group();
    const stone = mkMat(0x8d9096), moss = mkMat(0x4d8a4a), dark = mkMat(0x5a5d62);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, broken = i % 3 === 0, h = broken ? XR(0.9, 1.5) : XR(2.2, 3);
      const p = new Mesh(new THREE.BoxGeometry(0.75, h, 0.75), stone); p.position.set(Math.cos(a) * 4, h / 2, Math.sin(a) * 4); p.rotation.set(XR(-0.06, 0.06), a, XR(-0.06, 0.06)); g.add(p);
      const m = new Mesh(new THREE.BoxGeometry(0.8, 0.22, 0.8), moss); m.position.set(p.position.x, h - 0.05, p.position.z); g.add(m);
    }
    const fall = new Mesh(new THREE.BoxGeometry(0.7, 2.4, 0.7), stone); fall.position.set(2.2, 0.35, 5.2); fall.rotation.set(Math.PI / 2 - 0.1, 0.5, 0.3); g.add(fall);
    for (const s of [-1, 1]) { const p = new Mesh(new THREE.BoxGeometry(0.9, 3.8, 0.9), stone); p.position.set(s * 1.4, 1.9, 4.7); g.add(p); }
    const arch = new Mesh(new THREE.BoxGeometry(4, 0.7, 1), dark); arch.position.set(0, 3.95, 4.7); g.add(arch);
    for (let i = 0; i < 3; i++) { const st = new Mesh(new THREE.CylinderGeometry(1.7 - i * 0.45, 1.9 - i * 0.45, 0.28, 10), i % 2 ? dark : stone); st.position.y = 0.14 + i * 0.28; g.add(st); }
    const glyphs = [["sun", 0xffd34a], ["wave", 0x4fb4ff], ["peak", 0xb8c0c8]];
    const tablets = [];
    glyphs.forEach(([k, col], i) => {
      const t = new Group(); t.position.set((i - 1) * 0.85, 1.2, -0.2); t.rotation.x = -0.25;
      t.add(new Mesh(new THREE.BoxGeometry(0.62, 0.8, 0.12), dark));
      const em = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.25, roughness: 0.4 });
      const sym = k === "sun" ? new Mesh(new THREE.CircleGeometry(0.2, 14), em) : k === "wave" ? new Mesh(new THREE.TorusGeometry(0.17, 0.045, 5, 10, Math.PI), em) : new Mesh(new THREE.ConeGeometry(0.22, 0.4, 3), em);
      sym.position.z = 0.075; t.add(sym); g.add(t); tablets.push(em);
    });
    for (let i = 0; i < 14; i++) { const v = new Mesh(new THREE.IcosahedronGeometry(XR(0.3, 0.6), 0), moss); v.position.set(XR(-4.5, 4.5), XR(0.1, 0.4), XR(-4.5, 4.5)); v.scale.y = 0.45; g.add(v); }
    const beam = new Mesh(new THREE.CylinderGeometry(0.35, 0.8, 7, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide })); beam.position.y = 3.6; beam.visible = false; g.add(beam);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    addHit(g, 4.6, 4.2, 2);
    g.position.set(best.x, best.h - 0.05, best.z);
    g.rotation.y = XR(0, 6.28);
    g.visible = false;
    root.add(g);
    claim(best.x, best.z, 7);
    const pos = new Vector3(best.x, best.h + 1.2, best.z);
    siteInfo.ruins = { pos, obj: g, radius: 12, tablets, beam };
    siteInfo.ruins.thing = reg("site-ruins", "site", pos, g, { site: "ruins", reach: 5.2, ringR: 3.4, active: false });
  }

  // 4) 숨은 샘 — 바위와 고사리가 둘러싼 작은 못
  {
    const J = PLACES.jungle, cands = [];
    for (let t = 0; t < 700; t++) {
      const a = XR(0, 6.28), r = XR(6, 22), x = J.x + Math.cos(a) * r, z = J.z + Math.sin(a) * r, h = heightAt(x, z);
      if (h > 1.8 && h < 4.8 && rockiness(x, z) < 0.25 && farFromPlaces(x, z, 8) && !nearPath(x, z, 3) && farFromSites(x, z, 10) && flatness(x, z, 2.2) < 0.8) cands.push({ x, z, h, trees: spots.filter(([tx, tz]) => Math.hypot(tx - x, tz - z) < 4.5).length });
    }
    const best = bestOf(cands, (c) => -c.trees + XR(0, 1)) || { x: J.x - 9, z: J.z + 9, h: heightAt(J.x - 9, J.z + 9), trees: 0 };
    clearAround(best.x, best.z, 3.4, 2.2);
    const g = new Group();
    const rock = mkMat(0x77808a), fern = mkMat(0x3e9a4c);
    const pool = new Mesh(new THREE.CylinderGeometry(1.7, 1.7, 0.12, 20), new THREE.MeshPhongMaterial({ color: 0x4fc3e8, transparent: true, opacity: 0.82, shininess: 120, emissive: 0x0a3d52 })); pool.position.y = 0.08; g.add(pool);
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2, r = new Mesh(new THREE.DodecahedronGeometry(XR(0.4, 0.75), 0), rock); r.position.set(Math.cos(a) * 1.9, 0.25, Math.sin(a) * 1.9); r.rotation.set(XR(0, 3), XR(0, 3), 0); g.add(r); }
    for (let i = 0; i < 8; i++) { const a = XR(0, 6.28), f = new Mesh(new THREE.ConeGeometry(0.2, 1.1, 5), fern); f.position.set(Math.cos(a) * 2.5, 0.5, Math.sin(a) * 2.5); f.rotation.set(XR(-0.4, 0.4), 0, XR(-0.4, 0.4)); g.add(f); }
    const sparkles = Array.from({ length: 8 }, (_, i) => { const s = new Mesh(new THREE.SphereGeometry(0.05, 5, 4), new THREE.MeshBasicMaterial({ color: 0xcff4ff })); g.add(s); return s; });
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    addHit(g, 2.3, 1.2, 0.5);
    g.position.set(best.x, best.h, best.z);
    g.visible = false;
    root.add(g);
    claim(best.x, best.z, 4);
    const pos = new Vector3(best.x, best.h + 0.4, best.z);
    siteInfo.spring = { pos, obj: g, radius: 9.5, sparkles };
    siteInfo.spring.thing = reg("site-spring", "site", pos, g, { site: "spring", reach: 3.6, ringR: 2.3, active: false });
  }

  // 5) 보물 구덩이 — 탁 트인 모래 언덕. 보물 지도가 있어야 ✖ 표시가 보인다.
  {
    const cands = [];
    for (let t = 0; t < 900; t++) {
      const x = XR(-40, 40), z = XR(-34, 40), h = heightAt(x, z);
      if (h > 1 && h < 2.7 && rockiness(x, z) < 0.15 && farFromPlaces(x, z, 9) && !nearPath(x, z, 3) && farFromSites(x, z, 12) && flatness(x, z, 2) < 0.7) {
        const trees = spots.filter(([tx, tz]) => Math.hypot(tx - x, tz - z) < 3).length;
        cands.push({ x, z, h, trees });
      }
    }
    const best = bestOf(cands, (c) => -c.trees * 3 + XR(0, 1)) || { x: PLACES.jungle.x + 14, z: PLACES.jungle.z - 10, h: 2, trees: 0 };
    clearAround(best.x, best.z, 1.6, 1.4);
    const g = new Group();
    const markM = new THREE.MeshStandardMaterial({ color: 0xb02a2a, emissive: 0x801010, emissiveIntensity: 0.6 });
    const mark = new Group();
    for (const s of [-1, 1]) { const b = new Mesh(new THREE.BoxGeometry(1.6, 0.06, 0.2), markM); b.rotation.y = s * Math.PI / 4; mark.add(b); }
    mark.position.y = 0.1; g.add(mark);
    const chest = new Group();
    const wood = mkMat(0x7a4a22), gold = new THREE.MeshStandardMaterial({ color: 0xffcf3a, emissive: 0xcc9a10, emissiveIntensity: 0.7, metalness: 0.6, roughness: 0.3 });
    const box = new Mesh(new THREE.BoxGeometry(1.1, 0.55, 0.7), wood); box.position.y = 0.3; chest.add(box);
    const lid = new Group(); lid.position.set(0, 0.58, -0.35); lid.rotation.x = -1.7; const lm = new Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.7), wood); lm.position.z = 0.35; lid.add(lm); chest.add(lid);
    for (let i = 0; i < 12; i++) { const c = new Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 8), gold); c.position.set(XR(-0.4, 0.4), 0.58 + XR(0, 0.08), XR(-0.22, 0.22)); c.rotation.x = XR(-0.3, 0.3); chest.add(c); }
    const mound = new Mesh(new THREE.CylinderGeometry(1.1, 1.4, 0.18, 10), mkMat(0x7b5a36)); mound.position.y = 0.05; chest.add(mound);
    chest.visible = false; g.add(chest);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    addHit(g, 1.5, 1.2, 0.5);
    g.position.set(best.x, best.h, best.z);
    g.visible = false;
    root.add(g);
    claim(best.x, best.z, 3);
    const pos = new Vector3(best.x, best.h + 0.4, best.z);
    siteInfo.cache = { pos, obj: g, radius: 0, mark, chest };
    siteInfo.cache.thing = reg("site-cache", "site", pos, g, { site: "cache", reach: 2.4, ringR: 1.5, active: false });
  }

  // 장소 이름표 (가까이 갔을 때만 보인다)
  const SITE_LABEL = { wreck: "난파선", cave2: "속삭이는 동굴", ruins: "잊힌 유적", spring: "숨은 샘", cache: "✖ 보물 구덩이" };
  for (const [id, s] of Object.entries(siteInfo)) {
    const lab = makeLabel(SITE_LABEL[id], "#ffe9a8");
    lab.scale.set(4.2, 1.6, 1);
    lab.position.set(0, id === "wreck" ? 11 : id === "ruins" ? 6.4 : id === "cave2" ? 5.4 : 3, 0);
    s.obj.add(lab);
    s.label = lab;
  }
  let siteState = {};
  function setSites(sites = {}) {
    siteState = sites;
    for (const [id, s] of Object.entries(siteInfo)) {
      const st = sites[id] || { found: id === "wreck", done: false };
      s.obj.visible = !!st.found;
      s.thing.active = !!st.found;
      if (id === "cave2" && s.glow) s.glow.intensity = st.found ? 0.6 : 0;
      if (id === "ruins") { s.beam.visible = !!st.done; s.tablets.forEach((m) => { m.emissiveIntensity = st.done ? 1.1 : 0.25; }); }
      if (id === "cache") { s.mark.visible = !st.done; s.chest.visible = !!st.done; }
    }
  }
  const hiddenSites = () => Object.entries(siteInfo).filter(([id, s]) => s.radius > 0 && !(siteState[id] && siteState[id].found)).map(([id, s]) => ({ id, x: s.pos.x, z: s.pos.z, r: s.radius }));
  const sitePositions = () => Object.fromEntries(Object.entries(siteInfo).map(([id, s]) => [id, { x: s.pos.x, z: s.pos.z }]));
  setSites({});
  anim.push((t, dt, focus) => {
    for (const [id, s] of Object.entries(siteInfo)) {
      if (!s.obj.visible) continue;
      const d = Math.hypot(s.pos.x - focus.x, s.pos.z - focus.z);
      s.label.visible = d < 24;
    }
    const sp = siteInfo.spring;
    if (sp.obj.visible) sp.sparkles.forEach((m, i) => { m.position.set(Math.cos(t * 0.7 + i * 0.8) * (0.4 + (i % 4) * 0.35), 0.3 + ((t * 0.5 + i * 0.37) % 1) * 1.2, Math.sin(t * 0.7 + i * 0.8) * (0.4 + (i % 4) * 0.35)); m.material.opacity = 1; });
    const rn = siteInfo.ruins;
    if (rn.obj.visible && rn.beam.visible) rn.beam.material.opacity = 0.28 + Math.sin(t * 2) * 0.08;
  });

  // 바닥에 떨어진 아이템 — 서버가 알려 주는 목록대로 놓고, 눌러서 줍는다
  const dropObjs = new Map(); // id → { g, thing }
  const DROP_COLOR = { 바나나: 0xf2d03b };
  const dropPos = (d) => { // 장소 중심 가까이에서 id로 정해지는 자리 (다시 접속해도 같은 자리)
    const num = Number(String(d.id).slice(5)) || 1, P = PLACES[d.place] || PLACES.jungle;
    for (let k = 0; k < 30; k++) {
      const a = num * 2.399963 + k * 0.7, r = 3.4 + (num % 3) * 0.8 + k * 0.25, x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r;
      if (heightAt(x, z) > 0.5 && !nearPath(x, z, 0.5)) return [x, z];
    }
    return [P.x + 3, P.z + 3];
  };
  function setDrops(list = []) {
    const keep = new Set(list.map((d) => d.id));
    for (const [id, o] of dropObjs) {
      if (keep.has(id)) continue;
      if (hoverId === id) { hoverId = null; hoverRing.visible = false; }
      root.remove(o.g); things.delete(id);
      const i = pickRoots.indexOf(o.g); if (i >= 0) pickRoots.splice(i, 1);
      o.g.traverse((m) => {
        if (m.geometry) m.geometry.dispose();
        if (m.material) { if (m.material.map) m.material.map.dispose(); m.material.dispose(); }
      });
      dropObjs.delete(id);
    }
    for (const d of list) {
      if (dropObjs.has(d.id)) continue;
      const [x, z] = dropPos(d), g = new Group(), col = DROP_COLOR[d.item] || 0xffffff;
      const mat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.18, roughness: 0.6 });
      for (let k = 0; k < Math.min(d.n, 5); k++) {
        const b = new Mesh(new THREE.CapsuleGeometry(0.09, 0.46, 3, 6), mat);
        b.position.set(Math.cos(k * 2.1) * 0.28, 0.1, Math.sin(k * 2.1) * 0.28); b.rotation.set(Math.PI / 2, 0, k * 1.1);
        b.castShadow = true; g.add(b);
      }
      const ring = new Mesh(new THREE.RingGeometry(0.62, 0.78, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff0a0, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }));
      ring.position.y = 0.04; g.add(ring);
      const hm = new Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.7, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      hm.position.y = 0.25; g.add(hm);
      const lab = makeLabel(`${d.item} ×${d.n}`, "#ffe9a8"); lab.scale.set(3.4, 1.3, 1); lab.position.y = 1.3; g.add(lab);
      g.position.set(x, heightAt(x, z), z);
      root.add(g);
      const th = reg(d.id, "drop", new Vector3(x, heightAt(x, z) + 0.3, z), g, { reach: 1.9, ringR: 0.9, item: d.item, n: d.n });
      dropObjs.set(d.id, { g, thing: th, ring });
    }
  }
  anim.push((t) => { for (const o of dropObjs.values()) { o.ring.scale.setScalar(1 + Math.sin(t * 4) * 0.08); o.g.children[0].position.y = 0.1; } });
  const dropIds = () => [...dropObjs.keys()];

  // 소진/재생 상태 반영
  function setDepleted(list = []) {
    const set = new Set(list);
    for (const th of things.values()) {
      const dep = set.has(th.id);
      if (th.depleted === dep) continue;
      th.depleted = dep;
      if (th.hideWhenDepleted) { th.active = !dep; if (th.obj) th.obj.visible = !dep; }
      if (th.onDepleted) th.onDepleted(dep);
    }
  }
  function resolveHit(hit) {
    let o = hit.object;
    if (hit.instanceId !== undefined && instMaps.has(o.uuid)) return instMaps.get(o.uuid)(hit.instanceId);
    while (o) { if (o.userData && o.userData.iid) return o.userData.iid; o = o.parent; }
    return null;
  }
  function pickThing(raycaster) {
    const hits = raycaster.intersectObjects(pickRoots, true);
    // 동물은 나무·덤불에 가려져 있어도(머리 위 아이콘이 보이므로) 가장 먼저 잡는다
    for (const h of hits) {
      const id = resolveHit(h), th = id && things.get(id);
      if (th && th.kind === "pet" && th.active) return { thing: th, point: h.point, distance: h.distance };
    }
    for (const h of hits) {
      const id = resolveHit(h);
      const th = id && things.get(id);
      if (th && th.active) return { thing: th, point: h.point, distance: h.distance };
    }
    return null;
  }
  function dispose() {
    scene.remove(root);
    root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
      if (o.isInstancedMesh) o.dispose();
    });
  }

  const anchor = (p) => new Vector3(PLACES[p].x, heightAt(PLACES[p].x, PLACES[p].z), PLACES[p].z);
  return {
    root, sun, terrain, hits, markers, update, snapEnv: (focus) => applyEnv(10, focus), setEnv, setMarker, setFire, setShelter, setShelters, setRaft, setLifeboat, setBoar, anchor, pathPoints: (a, b) => pathPts[`${a}>${b}`] || null, heightAt, boarState: boarSt,
    pickThing, thing: (id) => things.get(id), setDrops, dropIds, setSites, hiddenSites, sitePositions, setDepleted, setHover, burst, shakeThing, setPets, petReact, petErrand, fishHit, setBarrel, showGhost, moveGhost, hideGhost, ghostKind: () => (ghost ? ghost.kind : null), dispose,
  };
}

// 월드는 섬(시드)이 바뀔 때마다 통째로 다시 만든다. 바깥에서는 하나의 객체로 보이게 감싼다.
export function createWorld(scene) {
  let w = null;
  const api = {};
  const FORWARD = ["update", "snapEnv", "setEnv", "setMarker", "setFire", "setShelter", "setShelters", "setRaft", "setLifeboat", "setBoar", "anchor", "pathPoints", "pickThing", "thing", "setDrops", "dropIds", "setSites", "hiddenSites", "sitePositions", "setDepleted", "setHover", "burst", "shakeThing", "setPets", "petReact", "petErrand", "fishHit", "setBarrel", "showGhost", "moveGhost", "hideGhost", "ghostKind"];
  for (const k of FORWARD) api[k] = (...a) => w[k](...a);
  api.heightAt = heightAt;
  api.rebuild = (seed = 0) => {
    if (w) w.dispose();
    w = buildWorld(scene, seed);
    for (const k of ["root", "sun", "terrain", "hits", "markers", "boarState"]) api[k] = w[k];
    api.seed = seed;
    return api;
  };
  api.rebuild(0);
  return api;
}
