// 브라우저 없이 3D 월드 생성 코드를 돌려 본다: 시드별 섬 생성, 장소 위치, 상호작용 오브젝트 수, 한 프레임 갱신.
import * as THREE from "./public/vendor/three.module.min.js";
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ clearRect() {}, strokeText() {}, fillText() {} }) }) };
const { createWorld, PLACES, heightAt, islandInfo, toW, toL } = await import("./public/js/world.js");
import assert from "node:assert";

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xcfe8ef, 0.0065);
const world = createWorld(scene);
const results = {};
const seeds = [0, 1, 7, 4242, 123456, 987654321, 31337, 555555];
for (const seed of seeds) {
  world.rebuild(seed);
  assert.strictEqual(islandInfo().seed, seed);
  for (const [k, p] of Object.entries(PLACES)) {
    const h = heightAt(p.x, p.z);
    assert.ok(h > (k === "reef" ? 0 : 0.3), `seed ${seed}: ${k} 중심이 물에 잠김 (h=${h.toFixed(2)})`);
  }
  // 장소 간 거리가 너무 가깝지 않다
  const ks = Object.keys(PLACES);
  for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) assert.ok(Math.hypot(PLACES[ks[i]].x - PLACES[ks[j]].x, PLACES[ks[i]].z - PLACES[ks[j]].z) > 14, `seed ${seed}: ${ks[i]}-${ks[j]} 너무 가깝다`);
  // 좌표 변환은 서로 역
  const [wx, wz] = toW(12.3, -4.5), [lx, lz] = toL(wx, wz);
  assert.ok(Math.abs(lx - 12.3) < 1e-9 && Math.abs(lz + 4.5) < 1e-9);
  // 상호작용 오브젝트가 충분히 생겼다
  const cnt = {};
  for (const id of ["palm", "tree", "rock", "banana", "fruit", "bamboo", "shell", "wood", "fish"]) {
    let n = 0; while (world.thing(`${id}-${n}`)) n++;
    cnt[id] = n;
  }
  assert.ok(cnt.tree >= 60 && cnt.rock >= 30 && cnt.palm >= 5 && cnt.bamboo >= 8 && cnt.banana >= 4 && cnt.fruit >= 5 && cnt.shell >= 8 && cnt.fish >= 6, `seed ${seed}: 오브젝트 부족 ${JSON.stringify(cnt)}`);
  assert.ok(cnt.tree <= 400 && cnt.rock <= 200 && cnt.palm <= 40 && cnt.bamboo <= 80 && cnt.banana <= 60 && cnt.fruit <= 60 && cnt.shell <= 80 && cnt.wood <= 60 && cnt.fish <= 80, "서버가 허용하는 번호 범위를 넘었다");
  results[seed] = cnt;
  // 탐험 장소: 다섯 곳이 모두 생겼고, 장소·서로와 충분히 떨어져 있으며 물 위가 아니다
  const sp = world.sitePositions();
  assert.deepStrictEqual(Object.keys(sp).sort(), ["cache", "cave2", "ruins", "spring", "wreck"], `seed ${seed}: 탐험 장소 누락`);
  for (const [id, p] of Object.entries(sp)) {
    assert.ok(heightAt(p.x, p.z) > (id === "wreck" ? 0 : 1.0), `seed ${seed}: ${id}가 물에 잠겼다 (h=${heightAt(p.x, p.z).toFixed(2)})`);
    for (const [k, pl] of Object.entries(PLACES)) assert.ok(Math.hypot(pl.x - p.x, pl.z - p.z) > (id === "wreck" ? 10 : 6), `seed ${seed}: ${id}가 ${k}와 너무 가깝다`);
    for (const [id2, p2] of Object.entries(sp)) if (id2 < id) assert.ok(Math.hypot(p.x - p2.x, p.z - p2.z) > 7, `seed ${seed}: ${id}-${id2} 너무 가깝다`);
  }
  { const wr = sp.wreck, bp = PLACES.beach; const d = Math.hypot(wr.x - bp.x, wr.z - bp.z); assert.ok(d >= 10 && d <= 30, `seed ${seed}: 난파선이 해변에서 ${d.toFixed(1)}m — 해변 가까이(10~30m)여야 한다`); }
  assert.strictEqual(world.hiddenSites().length, 3, "숨은 장소는 동굴·유적·샘 세 곳");
  assert.strictEqual(world.thing("site-wreck").active, true);
  assert.strictEqual(world.thing("site-ruins").active, false, "발견 전에는 눌러도 반응하지 않는다");
  world.setSites({ wreck: { found: true }, cave2: { found: true }, ruins: { found: true, done: true }, spring: { found: true }, cache: { found: true, done: true } });
  assert.strictEqual(world.thing("site-ruins").active, true);
  assert.strictEqual(world.hiddenSites().length, 0);
  world.setSites({});
  // 모든 상호작용 대상의 종류(kind)가 약속된 값이어야 화면 쪽 처리(동물·사이트·채집)가 맞게 갈린다
  for (const k of ["dog", "cat", "monkey"]) { const th = world.thing("pet-" + k); assert.strictEqual(th.kind, "pet", `pet-${k}의 kind가 'pet'이 아니다 (${th.kind})`); assert.strictEqual(th.petKind, k); }
  for (const id of ["site-wreck", "site-cave2", "site-ruins", "site-spring", "site-cache"]) assert.strictEqual(world.thing(id).kind, "site", id);
  for (const [id, kind] of [["palm-0", "palm"], ["tree-0", "tree"], ["rock-0", "rock"], ["banana-0", "banana"], ["fruit-0", "fruit"], ["bamboo-0", "bamboo"], ["shell-0", "shell"], ["fish-0", "fish"], ["fire", "fire"], ["barrel", "barrel"], ["raft", "raft"], ["shelter-beach", "shelter"]]) assert.strictEqual(world.thing(id).kind, kind, `${id}의 kind`);
  // 해변을 돌아다니는 게는 모두 눌러서 잡을 수 있다 (번호 0~7)
  { let nc = 0; while (world.thing(`crab-${nc}`)) { assert.strictEqual(world.thing(`crab-${nc}`).kind, "crab"); nc++; } assert.ok(nc >= 6 && nc <= 40, `게 ${nc}마리`); }
  // 암초 주변 조개(번호 40~): 암초 가까이에 충분히 있다
  {
    const rf = PLACES.reef; let nr = 0, far = 0;
    for (let i = 40; i < 80; i++) { const t = world.thing(`shell-${i}`); if (!t) continue; nr++; if (Math.hypot(t.pos.x - rf.x, t.pos.z - rf.z) > 16) far++; }
    assert.ok(nr >= 8, `seed ${seed}: 암초 조개가 ${nr}개뿐이다`);
    assert.strictEqual(far, 0, "암초 조개는 암초 가까이에 있다");
  }
  // 바닥에 떨어진 아이템: 서버 목록대로 놓이고, 사라지면 치워진다
  {
    world.setDrops([{ id: "drop-1", item: "바나나", n: 2, place: "jungle" }, { id: "drop-2", item: "바나나", n: 1, place: "jungle" }]);
    assert.deepStrictEqual(world.dropIds().sort(), ["drop-1", "drop-2"]);
    const t1 = world.thing("drop-1"); assert.strictEqual(t1.kind, "drop"); assert.strictEqual(t1.n, 2); assert.ok(t1.active);
    const jp = PLACES.jungle; assert.ok(Math.hypot(t1.pos.x - jp.x, t1.pos.z - jp.z) < 14, "밀림 중심 가까이에 놓인다");
    world.setDrops([{ id: "drop-2", item: "바나나", n: 1, place: "jungle" }]);
    assert.deepStrictEqual(world.dropIds(), ["drop-2"]);
    assert.strictEqual(world.thing("drop-1"), undefined, "주운 아이템은 치워진다");
    world.setDrops([]);
    assert.strictEqual(world.dropIds().length, 0);
    // 회귀: 마우스를 올려 둔(hover) 바닥 아이템을 주워서 사라지게 해도 월드 갱신이 멈추지 않는다 (예전엔 매 프레임 오류로 3D 화면이 멈췄다)
    world.setDrops([{ id: "drop-9", item: "바나나", n: 1, place: "beach" }]);
    world.setHover("drop-9");
    world.setDrops([]); // 주운 직후: 서버 목록에서 사라진다
    for (let i = 0; i < 5; i++) world.update(i / 30, 1 / 30, new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, 10, 20));
    // 목록에서 지워지기 전에 hover만 남은 경우(= 다른 방식으로 대상이 사라진 경우)도 견딘다
    world.setDrops([{ id: "drop-10", item: "바나나", n: 1, place: "beach" }]);
    world.setHover("drop-10");
    world.thing("drop-10").active = false;
    for (let i = 0; i < 5; i++) world.update(i / 30, 1 / 30, new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, 10, 20));
    world.setDrops([]);
  }
  // 클릭 판정용 메쉬는 그려지지 않지만(visible=false) 레이캐스트에는 잡혀야 한다
  {
    scene.updateMatrixWorld(true); // 렌더러가 하는 일을 대신한다
    const sh = world.thing("shell-0"), r2 = new THREE.Raycaster(); r2.camera = new THREE.PerspectiveCamera();
    r2.set(new THREE.Vector3(sh.pos.x + 0.45, sh.pos.y + 3, sh.pos.z), new THREE.Vector3(0, -1, 0));
    assert.ok(r2.intersectObject(sh.obj, true).length > 0, "조개의 판정 메쉬가 클릭에 잡혀야 한다");
    let hiddenHits = 0; sh.obj.traverse((o) => { if (o.isMesh && !o.visible) hiddenHits++; });
    assert.ok(hiddenHits >= 1, "판정 메쉬는 그려지지 않는다");
  }
  // 소진·재생·구조물·동물·고스트가 오류 없이 동작
  world.setDepleted([`tree-0`, `rock-0`, `palm-0`, `bamboo-0`, `shell-0`]);
  assert.strictEqual(world.thing("bamboo-0").active, false);
  world.setDepleted([]);
  assert.strictEqual(world.thing("bamboo-0").active, true);
  world.setFire(true, "beach", { x: 3, z: 3 });
  world.setShelters(["beach", "cave"], { beach: 1 }, { beach: { x: 2, z: 2, rot: 0.4 } });
  world.setRaft(true, true, { x: 5, z: 5, rot: 1 });
  world.setBarrel({ x: 4, z: 4, water: 2 });
  world.setPets({ dog: { present: true, tamed: true }, cat: { present: true, tamed: false }, monkey: { present: false } });
  for (const kind of ["fire", "shelter", "barrel", "raft"]) { world.showGhost(kind); world.moveGhost(1, 1, kind !== "raft", 0.3); world.moveGhost(2, 2, false, 0.3); }
  world.hideGhost();
  world.petErrand("dog");
  const focus = new THREE.Vector3(0, 2, 0), cam = new THREE.Vector3(0, 10, 20);
  for (let i = 0; i < 90; i++) world.update(i / 30, 1 / 30, focus, cam);
  // 레이캐스트가 오류 없이 동작
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 30, 0), new THREE.Vector3(0, -1, 0)); ray.camera = new THREE.PerspectiveCamera();
  world.pickThing(ray);
}
console.log("OK 시드별 섬 생성·장소 배치·오브젝트 수 (", seeds.length, "개 시드 )");
console.log(JSON.stringify(results[4242]));
process.exit(0);
