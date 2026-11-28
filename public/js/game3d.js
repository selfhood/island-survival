// 3D 게임 조립: 렌더러·장면·카메라·월드·플레이어를 묶고, 서버 상태(state)를 장면으로 반영한다.
import * as THREE from "../vendor/three.module.min.js";
import { createWorld, PLACES, LINKS, heightAt } from "./world.js";
import { createPlayer } from "./player.js";

export function createGame3D(canvas, hooks) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xcfe8ef, 0.0065);
  const camera = new THREE.PerspectiveCamera(58, 1, 0.3, 1000);
  camera.position.set(0, 40, 90);

  const world = createWorld(scene);
  let targets = { reachable: new Set(), here: "beach", awaiting: false };
  const player = createPlayer({
    scene, world, camera, canvas,
    hooks: {
      getTargets: () => targets,
      interact: (place) => hooks.travel(place),
      onHint: hooks.onHint,
      onView: hooks.onView,
      onPickRay: (ray, e) => onPickRay(ray, e),
      onHover: (cx, cy) => onHover(cx, cy),
      onEKey: (petOnly) => interactNearest(petOnly),
      onCancel: () => cancelPlacement(),
    },
  });
  player.teleportToPlace("beach");

  // 이동 가능한 장소를 화면 가장자리 안내 표(웨이포인트)로 알려준다 — 누르면 걸어가서 이동한다
  const wpBox = document.createElement("div");
  wpBox.id = "waypoints";
  document.body.appendChild(wpBox);
  const chips = {}, pv = new THREE.Vector3();
  function updateWaypoints() {
    const w = window.innerWidth, h = window.innerHeight;
    for (const p of Object.keys(PLACES)) {
      let chip = chips[p];
      if (!chip) {
        chip = chips[p] = document.createElement("button");
        chip.className = "wp";
        chip.type = "button";
        chip.addEventListener("click", () => goTo(p));
        wpBox.appendChild(chip);
      }
      const away = p === targets.here && zone !== targets.here; // 메뉴가 열리는 장소에서 멀어졌다면 돌아갈 표
      const on = targets.awaiting && ((targets.reachable.has(p) && p !== targets.here) || away) && zone !== p && player.rig.mode !== "orbit";
      chip.style.display = on ? "" : "none";
      if (!on) continue;
      const a = world.anchor(p);
      pv.set(a.x, a.y + 7.5, a.z).project(camera);
      let x = (pv.x * 0.5 + 0.5) * w, y = (-pv.y * 0.5 + 0.5) * h;
      if (pv.z > 1) { x = w - x; y = h - y; }
      const panel = document.querySelector(".inventory-panel");
      const minX = panel && w >= 760 && !panel.classList.contains("collapsed") ? panel.getBoundingClientRect().right + 70 : 60; // 왼쪽 정보 패널 위에 겹치지 않게
      const topMin = w < 761 ? 175 : 130;
      const story = document.querySelector(".story-panel");
      const maxX = w >= 761 && story && story.offsetParent ? story.getBoundingClientRect().left - 50 : w - 60; // 오른쪽 이야기 패널 위에 겹치지 않게
      const cx = Math.min(maxX, Math.max(minX, x)), cy = Math.min(h * 0.5, Math.max(topMin, y));
      const arrow = x < minX ? "◀ " : x > maxX ? " ▶" : y < topMin ? "▲ " : y > h * 0.5 ? "▼ " : "";
      const dist = Math.round(Math.hypot(a.x - player.pos.x, a.z - player.pos.z));
      chip.textContent = `${x > maxX ? "" : arrow}${PLACES[p].label} ${dist}m${x > maxX ? arrow : ""}`;
      chip.style.left = `${cx}px`;
      chip.style.top = `${cy}px`;
    }
  }

  const found = { cave: false, cliff: false };
  let lastPlace = null, shake = 0;

  // ── 위치 판정: 3D 화면에서 사용자(플레이어)의 실제 위치로 '어느 장소 안에 있는지'를 판단한다 ──
  let zone = null, dwell = 0, sentFor = null, sentAt = 0;
  const ZONE_R = 7; // 장소 중심에서 이 거리 안이면 그 장소 안
  const isFound = (p) => (p === "cave" ? found.cave : p === "cliff" ? found.cliff : true);
  function zoneAt() {
    let best = null, bd = ZONE_R;
    for (const p of Object.keys(PLACES)) {
      if (!isFound(p) && p !== targets.here) continue; // 서버가 지금 있다고 알려 준 장소는 늘 판정한다
      const d = Math.hypot(PLACES[p].x - player.pos.x, PLACES[p].z - player.pos.z) - (p === zone ? 1.2 : 0); // 경계에서 깜빡이지 않게 나갈 때는 조금 더 여유를 준다
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  function trackZone(dt, t) {
    const z = zoneAt();
    if (z !== zone) { zone = z; dwell = 0; sentFor = null; hooks.onZone?.(zone); }
    // 다른 장소 안에서 멈춰 서면 '도착'으로 보고 서버에 알린다 (지나가기만 하면 도착하지 않는다)
    if (zone && zone !== targets.here && !player.isMoving()) {
      dwell += dt;
      if (sentFor && t - sentAt > 3) sentFor = null; // 응답이 없으면 다시 시도
      if (dwell > 0.45 && sentFor !== zone && hooks.arrive?.(zone)) { sentFor = zone; sentAt = t; }
    } else dwell = 0;
    hooks.onFrame?.(player.pos, zone);
  }

  // 목적지까지 길(흙길)을 따라 걸어가는 경로: 가장 가까운 길 위의 점에서 출발해 발견한 장소만 거쳐 간다
  function routePoints(dest) {
    const open = Object.keys(PLACES).filter(isFound);
    const adj = (a) => LINKS.filter((l) => l.includes(a)).map((l) => (l[0] === a ? l[1] : l[0])).filter((n) => open.includes(n));
    const bfs = (from) => {
      const prev = { [from]: null }, q = [from];
      while (q.length) { const c = q.shift(); if (c === dest) break; for (const n of adj(c)) if (!(n in prev)) { prev[n] = c; q.push(n); } }
      if (!(dest in prev)) return null;
      const path = [];
      for (let k = dest; k !== null; k = prev[k]) path.unshift(k);
      return path;
    };
    let best = null;
    for (const s of open) {
      const places = bfs(s);
      if (!places) continue;
      let pts = [];
      for (let i = 0; i + 1 < places.length; i++) pts = pts.concat(world.pathPoints(places[i], places[i + 1]) || [world.anchor(places[i + 1])]);
      if (!pts.length) pts = [world.anchor(dest)];
      let bi = 0, bd = 1e9;
      pts.forEach((p, i) => { const d = Math.hypot(p.x - player.pos.x, p.z - player.pos.z); if (d < bd) { bd = d; bi = i; } });
      let len = bd;
      for (let i = bi; i + 1 < pts.length; i++) len += pts[i].distanceTo(pts[i + 1]);
      if (!best || len < best.len) best = { len, pts: pts.slice(bi) };
    }
    const a = world.anchor(dest);
    return best ? [...best.pts, a] : [a];
  }
  function goTo(place) { if (isFound(place)) player.walkTo(routePoints(place)); }

  function refreshMarkers() {
    for (const p of ["beach", "jungle", "reef", "cave", "cliff"]) {
      world.setMarker(p, { found: p === "cave" ? found.cave : p === "cliff" ? found.cliff : true, here: p === targets.here, go: targets.reachable.has(p) && p !== targets.here });
    }
  }
  let islandSeed = null, lastState = null;
  function applyState(s, replay) {
    lastState = s;
    if (s.island && s.island.seed !== islandSeed) { // 새 섬: 시드에 맞춰 월드를 처음부터 다시 만든다
      islandSeed = s.island.seed;
      cancelPlacement();
      world.rebuild(islandSeed);
      if (quality < 2) setQuality(quality);
      lastPlace = null;
      hooks.onIsland?.(islandSeed);
    }
    found.cave = !!s.found.cave;
    found.cliff = !!s.found.cliff;
    targets.here = s.place;
    world.setEnv(s.phase === "night", s.weather, s.low);
    if (replay || lastPlace === null) world.snapEnv(player.pos); // 불러오기·재접속 직후엔 하늘을 즉시 맞춘다
    const spots = s.spots || {};
    world.setFire(!!s.fx.fire, s.place, spots.fire || null);
    world.setShelters(Array.isArray(s.shelters) ? s.shelters : (s.fx.shelter ? [s.place] : []), s.shelterUpgrades || {}, spots.shelters || {});
    // 뗏목은 한 번 제작되면 장면을 다시 그리거나 다른 장소로 이동해도 계속 남는다.
    world.setRaft(!!s.raft, !!s.raftDamaged, spots.raft || null);
    world.setBarrel(spots.barrel || null);
    world.setDepleted(s.depleted || []);
    world.setPets(s.pets || {});
    world.setDrops(s.drops || []);
    world.setSites((s.explore && s.explore.sites) || {});
    // 구명보트는 발견 이후 암초의 발견 위치에 유지한다. 노는 현재 소지품이 있을 때만 표시한다.
    world.setLifeboat(!!s.lifeboatFound, !!s.lifeboatHasOars);
    player.setIdentity(s.name, s.role);
    if (s.place !== lastPlace) {
      if (lastPlace === null || replay) player.teleportToPlace(s.place);
      else {
        const a = world.anchor(s.place);
        if (Math.hypot(player.pos.x - a.x, player.pos.z - a.z) >= 2.5) player.walkTo(routePoints(s.place)); // 발자국 길 등 흙길을 따라 이동
      }
      lastPlace = s.place;
      sentFor = null;
    }
    // 새 장소의 이벤트가 이동 시작 전에 도착해도, 이전 장소가 아니라 조우 장소의 플레이어 위치를 기준으로 멧돼지를 배치한다.
    const boarFocus = s.fx.boar && zone !== s.place ? world.anchor(s.place) : player.pos;
    world.setBoar(!!s.fx.boar, boarFocus, camera.position);
    refreshMarkers();
  }
  function setTargets(nav, travel, awaiting) {
    targets = { reachable: new Set([...(nav ? Object.keys(nav) : []), ...(travel || [])]), here: targets.here, awaiting: !!awaiting };
    refreshMarkers();
  }

  // ── 3D 오브젝트 직접 상호작용 ──
  const near2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  // 대상 앞까지 걸어간 뒤 callback을 실행한다. 이미 가까이 있으면 바로 실행.
  function approach(thing, cb) {
    const reach = thing.reach || 2.2;
    if (near2(thing.pos, player.pos) <= reach + 0.7) { player.playWork(thing.pos); cb(); return; }
    let sx, sz;
    if (thing.kind === "fish") { // 물고기: 물가까지만 다가간다
      sx = player.pos.x; sz = player.pos.z;
      const dx = player.pos.x - thing.pos.x, dz = player.pos.z - thing.pos.z, d = Math.hypot(dx, dz) || 1;
      let k = 0;
      for (; k < d; k += 0.8) { if (heightAt(thing.pos.x + (dx / d) * k, thing.pos.z + (dz / d) * k) > 0.05) break; }
      k = Math.min(d, k + 1.4);
      sx = thing.pos.x + (dx / d) * k; sz = thing.pos.z + (dz / d) * k;
    } else {
      const dx = player.pos.x - thing.pos.x, dz = player.pos.z - thing.pos.z, d = Math.hypot(dx, dz) || 1, k = Math.min(reach * 0.8, 2.2);
      sx = thing.pos.x + (dx / d) * k; sz = thing.pos.z + (dz / d) * k;
    }
    player.walkTo([new THREE.Vector3(sx, heightAt(sx, sz), sz)], () => { player.playWork(thing.pos); cb(); });
  }
  function interact(thing) {
    if (!thing || !thing.active) return;
    hooks.onThing?.(thing, (cb) => approach(thing, cb));
  }
  function nearestThing(maxD = 3.2) {
    // 동물이 가까이(6m 안) 있으면 다른 오브젝트보다 동물을 먼저 고른다 — E 키로 언제든 동물과 상호작용할 수 있도록
    let pet = null, pd = 6;
    for (const k of ["dog", "cat", "monkey"]) {
      const th = world.thing(`pet-${k}`);
      if (!th || !th.active) continue;
      const d = near2(th.pos, player.pos);
      if (d < pd) { pd = d; pet = th; }
    }
    if (pet) return pet;
    // 바닥에 떨어진 아이템(주울 수 있는 것)은 다른 오브젝트보다 먼저 고른다
    let dropT = null, dd = 4.5;
    for (const id of world.dropIds()) { const th = world.thing(id); if (!th) continue; const d = near2(th.pos, player.pos); if (d < dd) { dd = d; dropT = th; } }
    if (dropT) return dropT;
    let best = null, bd = maxD;
    for (const id of NEAR_IDS()) {
      const t = world.thing(id);
      if (!t || !t.active || t.kind === "fish") continue;
      const d = near2(t.pos, player.pos) - (t.kind === "shelter" || t.kind === "raft" ? 1.2 : t.id === "site-wreck" ? 3 : t.kind === "site" ? 2 : t.kind === "pet" ? 2.6 : t.kind === "drop" ? 1.5 : 0);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }
  let nearCache = [], nearCacheAt = -1;
  function NEAR_IDS() { // 가까운 후보만 추려 둔다 (0.4초마다 갱신)
    if (t - nearCacheAt > 0.4) {
      nearCacheAt = t;
      nearCache = [];
      for (const kind of ["palm", "tree", "rock", "banana", "fruit", "bamboo", "shell", "wood", "crab"]) {
        const cap = { palm: 40, tree: 200, rock: 120, banana: 20, fruit: 30, bamboo: 60, shell: 70, wood: 20, crab: 12 }[kind];
        for (let i = 0; i < cap; i++) { const th = world.thing(`${kind}-${i}`); if (!th) break; if (near2(th.pos, player.pos) < 6) nearCache.push(th.id); }
      }
      for (const id of world.dropIds()) { const th = world.thing(id); if (th && near2(th.pos, player.pos) < 6) nearCache.push(id); }
      for (const id of ["fire", "barrel", "raft", ...Object.keys(PLACES).map((p) => `shelter-${p}`), "pet-dog", "pet-cat", "pet-monkey", "site-wreck", "site-cave2", "site-ruins", "site-spring", "site-cache"]) { const th = world.thing(id); if (th && near2(th.pos, player.pos) < 6) nearCache.push(id); }
    }
    return nearCache;
  }
  function interactNearest(petOnly = false) {
    const th = nearestThing();
    if (!th || (petOnly && th.kind !== "pet")) return false;
    interact(th);
    return true;
  }
  const pproj = new THREE.Vector3();
  function petNearScreen(cx, cy, r = 64) {
    let best = null, bd = r;
    const rect = canvas.getBoundingClientRect();
    for (const k of ["dog", "cat", "monkey"]) {
      const th = world.thing(`pet-${k}`);
      if (!th || !th.active) continue;
      pproj.set(th.pos.x, th.pos.y + 0.9, th.pos.z).project(camera);
      if (pproj.z > 1) continue;
      const sx = rect.left + (pproj.x * 0.5 + 0.5) * rect.width, sy = rect.top + (-pproj.y * 0.5 + 0.5) * rect.height;
      const d = Math.hypot(sx - cx, sy - cy);
      if (d < bd) { bd = d; best = th; }
    }
    return best;
  }
  let hoverAt = 0;
  function onHover(cx, cy) {
    const now = performance.now();
    if (now - hoverAt < 40) return;
    hoverAt = now;
    const ray = player.makeRay(cx, cy);
    if (placement) { moveGhostTo(ray); return; }
    const hit = world.pickThing(ray);
    const th = (hit && hit.thing.kind === "pet" ? hit.thing : petNearScreen(cx, cy)) || (hit && hit.thing);
    world.setHover(th ? th.id : null);
    canvas.style.cursor = th ? "pointer" : "";
    hooks.onTip?.(th || null, cx, cy);
  }
  function onPickRay(ray, e) {
    if (placement) { placementClick(ray); return true; }
    const hit = world.pickThing(ray);
    const th = (hit && hit.thing.kind === "pet" ? hit.thing : e ? petNearScreen(e.clientX, e.clientY) : null) || (hit && hit.thing);
    if (!th) return false;
    interact(th);
    return true;
  }

  // 소지품을 3D 화면에 끌어다 놓았을 때: 어떤 대상 위인지 알려 준다
  function dropTarget(cx, cy) {
    const ray = player.makeRay(cx, cy);
    const hit = world.pickThing(ray);
    const g = ray.intersectObject(world.terrain, false)[0];
    const ground = g ? { x: g.point.x, z: g.point.z } : null;
    const nearPet = petNearScreen(cx, cy); // 먹이를 동물 '근처'에 놓아도 동물에게 준다
    if (nearPet && !(hit && hit.thing.kind === "pet")) return { type: "animal", id: nearPet.id.slice(4), thing: nearPet, ...(ground || {}) };
    if (hit) {
      const th = hit.thing;
      const map = { fire: { type: "fire" }, barrel: { type: "barrel" }, raft: { type: "raft" }, shelter: { type: "shelter", id: th.place }, pet: { type: "animal", id: th.kind === "pet" ? th.id.slice(4) : "" } };
      if (map[th.kind]) return { ...map[th.kind], thing: th, ...(ground || {}) };
    }
    if (ground) return { type: "ground", ...ground };
    return null;
  }

  // ── 건축: 미리보기를 보며 자리를 고른다 ──
  let placement = null;
  const REACH = { fire: 11, shelter: 13, barrel: 13 }; // 서버 규칙과 같은 값 (장소 중심에서 이 거리 안)
  const PLACE_NAME = { fire: "모닥불", shelter: "은신처", barrel: "물통", raft: "뗏목" };
  function startPlacement(kind) {
    cancelPlacement();
    placement = { kind, rot: 0, x: 0, z: 0, ok: false, auto: true };
    world.showGhost(kind);
    canvas.style.cursor = "crosshair";
    hooks.onPlacement?.(kind);
    // 처음엔 플레이어 앞에 놓아 둔다
    moveGhostXZ(player.pos.x - Math.sin(player.rig.yaw) * 3.2, player.pos.z - Math.cos(player.rig.yaw) * 3.2);
  }
  function cancelPlacement() {
    if (!placement) return false;
    placement = null;
    world.hideGhost();
    canvas.style.cursor = "";
    hooks.onPlacement?.(null);
    return true;
  }
  function slope(x, z) {
    const h = [heightAt(x + 1.3, z), heightAt(x - 1.3, z), heightAt(x, z + 1.3), heightAt(x, z - 1.3)];
    return Math.max(...h) - Math.min(...h);
  }
  function placeCheck(kind, x, z) {
    const h = heightAt(x, z);
    if (kind === "raft") {
      if (h > 0.5 || h < -0.95) return "뗏목은 바닷물과 맞닿은 물가(젖은 모래~얕은 물)에 놓아야 합니다.";
    } else {
      if (h < 0.4) return "물가보다 높은 마른 땅에 지어야 합니다.";
      if (slope(x, z) > 1.5) return "경사가 너무 가팔라 지을 수 없습니다.";
      const a = PLACES[lastState ? lastState.place : "beach"], reach = REACH[kind] || 12;
      if (Math.hypot(x - a.x, z - a.z) > reach) return `지금 있는 장소(${a.label}) 중심에서 ${reach}m 안에 지어야 합니다.`;
    }
    for (const id of ["fire", "barrel", "raft", ...Object.keys(PLACES).map((p) => `shelter-${p}`)]) {
      const th = world.thing(id);
      if (th && th.active && Math.hypot(th.pos.x - x, th.pos.z - z) < (id === "raft" || kind === "raft" ? 4.2 : 3.2)) return "다른 구조물과 너무 가깝습니다.";
    }
    return null;
  }
  function seaward(x, z) { // 뗏목: 바다 쪽(내리막)으로 길게 놓는다
    const dx = heightAt(x - 1.5, z) - heightAt(x + 1.5, z), dz = heightAt(x, z - 1.5) - heightAt(x, z + 1.5);
    return Math.atan2(dx, dz);
  }
  function moveGhostXZ(x, z) {
    if (!placement) return;
    placement.x = x; placement.z = z;
    const base = placement.kind === "raft" ? seaward(x, z) : placement.kind === "shelter" ? -player.rig.yaw + Math.PI * 0.5 : 0;
    placement.err = placeCheck(placement.kind, x, z);
    placement.ok = !placement.err;
    placement.angle = base + placement.rot;
    world.moveGhost(x, z, placement.ok, placement.angle);
    hooks.onPlacementState?.(placement);
  }
  function moveGhostTo(ray) {
    const g = ray.intersectObject(world.terrain, false)[0];
    if (g) moveGhostXZ(g.point.x, g.point.z);
  }
  function placementClick(ray) {
    moveGhostTo(ray);
    if (!placement) return;
    if (!placement.ok) { hooks.toast?.(placement.err || "여기에는 놓을 수 없습니다."); return; }
    const spec = { what: placement.kind, x: placement.x, z: placement.z, rot: placement.angle };
    cancelPlacement();
    hooks.build?.(spec);
  }
  window.addEventListener("keydown", (e) => {
    if (placement && e.code === "KeyT" && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { placement.rot += Math.PI / 4; moveGhostXZ(placement.x, placement.z); }
  });

  // 서버가 알려 준 '효과'(채집 성공·요리 등)를 3D 연출로 바꾼다
  const BURST_COL = { crab: 0xe0624a, palm: 0x8fd18a, tree: 0x6fbf6f, rock: 0xc9c9c9, bamboo: 0xb7d567, banana: 0xf2d03b, fruit: 0xd63a4a, shell: 0xf5e8dc, wood: 0xb08a58, fish: 0x9fd8e8 };
  const up = new THREE.Vector3(0, 0.8, 0);
  function playFx(ev) {
    const th = ev.id ? world.thing(ev.id) : null;
    if (ev.kind === "gather" && th) {
      world.shakeThing(th.id);
      world.burst(th.pos.clone().add(up), ev.ok ? BURST_COL[th.kind] : 0x999999, ev.ok ? 12 : 4);
    } else if (ev.kind === "fish" && th) {
      world.burst(th.pos.clone().add(new THREE.Vector3(0, 0.4, 0)), 0xbfe8f5, ev.ok ? 14 : 6);
      world.fishHit(th.id, !!ev.ok);
    } else if (ev.kind === "build") {
      const id = ev.what === "shelter" ? `shelter-${lastState ? lastState.place : "beach"}` : ev.what;
      const b = world.thing(id);
      if (b) world.burst(b.pos.clone().add(up), 0xffe9a0, 16);
    } else if (ev.kind === "cook") {
      const f = world.thing("fire");
      if (f && f.active) world.burst(f.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), 0xffc860, 10);
    } else if (ev.kind === "feed" || ev.kind === "pat") {
      world.petReact(ev.animal, "happy");
      const a = world.thing(`pet-${ev.animal}`);
      if (a) world.burst(a.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), ev.ok === false ? 0x999999 : 0xff8fb0, ev.ok === false ? 3 : 9);
    } else if (ev.kind === "fetch") {
      world.petErrand(ev.animal);
    } else if (ev.kind === "pickup" || ev.kind === "drop") {
      const d = world.thing(ev.id);
      if (d) world.burst(d.pos.clone().add(up), 0xfff0a0, ev.kind === "pickup" ? 14 : 8);
    } else if (ev.kind === "reveal") {
      const s = world.thing(`site-${ev.id}`);
      if (s) { world.burst(s.pos.clone().add(up), 0xfff0a0, 28); world.burst(s.pos.clone().add(new THREE.Vector3(0, 2, 0)), 0x9fe8ff, 14); }
    } else if (ev.kind === "ruinsOpen" || ev.kind === "treasure") {
      const s = world.thing(ev.kind === "treasure" ? "site-cache" : "site-ruins");
      if (s) world.burst(s.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), 0xffd34a, 30);
    } else if (ev.kind === "water" && lastState) {
      const b = world.thing("barrel");
      if (b && b.active) world.burst(b.pos.clone().add(up), 0x7fd0ff, 8);
    }
  }
  const proj = new THREE.Vector3();
  function screenOf(id) {
    const th = world.thing(id);
    if (!th) return null;
    proj.set(th.pos.x, th.pos.y + 1.6, th.pos.z).project(camera);
    if (proj.z > 1) return null;
    return { x: (proj.x * 0.5 + 0.5) * window.innerWidth, y: (-proj.y * 0.5 + 0.5) * window.innerHeight };
  }

  // 이야기 패널이 화면 아래를 가리므로, 플레이 중에는 장면을 위로 조금 밀어 올려 캐릭터가 가려지지 않게 한다
  let shiftTarget = 0, shiftCur = 0, xTarget = 0, xCur = 0;
  // PC: 좌측 정보 패널과 우측 이야기 패널 사이의 빈 곳이 화면 중앙이 되도록 장면을 가로로 민다
  function calcXTarget() {
    const w = window.innerWidth;
    if (!shiftTarget || w < 761) return 0;
    const panel = document.querySelector(".inventory-panel"), story = document.querySelector(".story-panel");
    const l = panel && !panel.classList.contains("collapsed") ? panel.getBoundingClientRect().right + 10 : 0;
    const r = story && story.offsetParent ? w - story.getBoundingClientRect().left + 10 : 0;
    return (l - r) / 2; // 양수면 장면이 오른쪽으로
  }
  function applyShift() {
    const w = window.innerWidth, h = window.innerHeight;
    if (Math.abs(shiftCur) < 0.002 && Math.abs(xCur) < 0.5 && shiftTarget === 0) camera.clearViewOffset();
    else camera.setViewOffset(w, h, -Math.round(xCur), Math.round(shiftCur * h), w, h);
  }
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    applyShift();
  }
  window.addEventListener("resize", resize);
  resize();

  // 자동 화질: 프레임이 느리면 해상도·그림자 품질을 단계적으로 낮춘다
  let quality = 2, accT = 0, accN = 0;
  function setQuality(q) {
    quality = q;
    if (q <= 1) { renderer.setPixelRatio(1); resize(); world.sun.shadow.mapSize.set(1024, 1024); world.sun.shadow.map?.dispose(); world.sun.shadow.map = null; }
    if (q <= 0) world.sun.castShadow = false;
  }
  const qParam = new URLSearchParams(location.search).get("q"); // ?q=0|1|2 로 화질을 직접 지정할 수 있다
  if (qParam !== null) setQuality(Math.max(0, Math.min(2, Number(qParam) || 0)));
  const clock = new THREE.Clock();
  let t = 0, frame = 0, thingHintId = null;
  const scoutAt = {};
  let updateErrLogged = false;
  let debugCam = null;
  renderer.setAnimationLoop(() => {
    const raw = clock.getDelta();
    const dt = Math.min(raw, 0.1);
    t += dt;
    accT += raw; accN++;
    if (accN >= 45) { if (accT / accN > 0.055 && quality > 0) setQuality(quality - 1); accT = 0; accN = 0; }
    player.update(dt, t);
    if (debugCam) { camera.position.set(...debugCam.pos); camera.lookAt(...debugCam.look); } // 자동 시험용 고정 카메라 (?debug=1)
    trackZone(dt, t);
    if ((frame++ & 15) === 0) xTarget = calcXTarget();
    if (Math.abs(shiftTarget - shiftCur) > 0.0005 || Math.abs(xTarget - xCur) > 0.5) {
      const k = Math.min(1, dt * 4);
      shiftCur += (shiftTarget - shiftCur) * k; xCur += (xTarget - xCur) * k; applyShift();
    }
    try {
      world.update(t, dt, player.pos, camera.position);
    } catch (err) { // 한 프레임의 오류 하나로 3D 화면 전체가 멈추지 않도록 한다 (처음 한 번만 기록)
      if (!updateErrLogged) { updateErrLogged = true; console.error("world.update 오류:", err); }
    }
    updateWaypoints();
    if ((frame & 15) === 0 && hooks.onScout) { // 숨은 장소 근처를 지나가면 서버에 알려 '발견'을 굴린다 (장소마다 20초 간격)
      for (const h of world.hiddenSites()) {
        if (Math.hypot(h.x - player.pos.x, h.z - player.pos.z) < h.r && t - (scoutAt[h.id] || -99) > 20) { if (hooks.onScout(h.id)) scoutAt[h.id] = t; }
      }
    }
    if ((frame & 7) === 0 && hooks.onThingHint) {
      const nt = !placement && !hooks.isBusy?.() ? nearestThing() : null;
      if ((nt && nt.id) !== thingHintId) { thingHintId = nt ? nt.id : null; hooks.onThingHint(nt); }
    }
    if (shake > 0.002) {
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      shake *= Math.pow(0.03, dt);
    }
    renderer.render(scene, camera);
  });

  const api = {
    applyState, setTargets, resize, goTo,
    resetPlace: () => { lastPlace = null; }, // 새 게임·불러오기 때 사용자를 서버가 알려 주는 장소에 다시 세운다
    setScreen: (name) => { player.setMode(name); shiftTarget = name === "play" ? (window.innerWidth < 761 ? 0.2 : 0.001) : 0; xTarget = calcXTarget(); }, // PC는 이야기 패널이 오른쪽에 있어 세로로는 밀지 않는다
    cycleView: () => player.cycleView(),
    startPlacement, cancelPlacement, placementActive: () => !!placement, dropTarget, approach, playFx, screenOf, checkPlace: placeCheck,
    distanceTo: (id) => { const th = world.thing(id); return th ? near2(th.pos, player.pos) : Infinity; }, nearestThingId: () => { const th = nearestThing(); return th ? th.id : null; }, setDebugCam: (c) => { debugCam = c; }, thing: (id) => world.thing(id), sitePositions: () => world.sitePositions(), interactNearest, playerPos: () => player.pos, _world: world,
    shake: (v = 0.5) => { shake = Math.max(shake, v); },
    _debug: { scene, camera, world, player, renderer, getQuality: () => quality },
  };
  if (/[?&]debug/.test(location.search)) window.__island = api._debug;
  return api;
}
