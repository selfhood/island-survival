"use strict";
// 3D 월드 직접 상호작용(채집·조합·건축·동물 길들이기)과 파일 저장/불러오기를 서버 규칙 수준에서 검증한다.
process.env.ISLAND_TEST = "1";
const assert = require("assert");
const createGame = require("./game-core");

function memStore() {
  let saves = [null, null, null], records = [], name = "";
  return { readSaves: () => saves.slice(), writeSaves: (s) => { saves = s; }, readRecords: () => records.map((r) => ({ ...r })), writeRecords: (a) => { records = a; }, getName: () => name, setName: (n) => { name = n; } };
}

function harness(seed = 4242, role = "survivalist") {
  const events = [];
  let waiter = null, lastMenu = null, lastState = null, stateWaiter = null, hold = false, held = null;
  const game = createGame((ev) => {
    events.push(ev);
    if (ev.t === "error") throw new Error("서버 오류 이벤트");
    if (ev.t === "state") { lastState = ev.s; if (stateWaiter) { const w = stateWaiter; stateWaiter = null; setImmediate(w); } }
    if (ev.t === "setup") setImmediate(() => game.handle({ type: "start", name: "테스트", diff: "easy", role, seed }));
    if (ev.t === "choices") {
      lastMenu = ev;
      if (ev.placeMenu && waiter) { const w = waiter; waiter = null; setImmediate(w); }
      else if (!ev.placeMenu) { if (hold) held = ev; else setImmediate(() => game.handle({ type: "choose", index: 0 })); }
    }
    return ev;
  }, memStore());
  const nextMenu = () => new Promise((res) => { waiter = res; });
  return {
    game, events,
    get state() { return lastState; },
    st: () => game._state(),
    start: async () => { const p = nextMenu(); game.handle({ type: "new" }); await p; },
    act: async (a) => { const p = nextMenu(); game.handle({ type: "act", ...a }); await p; },
    // 동물과의 상호작용은 행동 메뉴와 상관없이 곧바로 처리된다 → 다음 상태 갱신을 기다린다
    free: (a) => new Promise((res) => { stateWaiter = res; game.handle({ type: "act", ...a }); setTimeout(res, 1500); }),
    setHold: (v) => { hold = v; },
    get held() { return held; }, clearHeld: () => { held = null; },
    waitMenu: () => nextMenu(),
    lines: () => events.filter((e) => e.t === "line").map((e) => e.text),
  };
}

(async () => {
  // 1) 시드: 섬의 동물 구성이 시드로 결정되고 최소 두 종이 산다
  const h = await (async () => { const x = harness(4242); await x.start(); return x; })();
  assert.strictEqual(h.state.island.seed, 4242);
  const present = Object.values(h.state.pets).filter((p) => p.present).length;
  assert.ok(present >= 2, "동물이 최소 두 종은 살아야 한다");
  const h2 = harness(4242); await h2.start();
  assert.deepStrictEqual(Object.values(h2.state.pets).map((p) => p.present), Object.values(h.state.pets).map((p) => p.present), "같은 시드는 같은 동물 구성");
  console.log("OK 무작위 섬 시드·동물 구성");

  // 2) 채집: 얻은 뒤 같은 오브젝트는 재생될 때까지 비어 있다
  const inv = () => h.st().inventory;
  let tries = 0;
  while (!inv().includes("돌") && tries < 60) { await h.act({ kind: "gather", id: `rock-${tries}` }); tries++; }
  assert.ok(inv().includes("돌"), "바위에서 돌을 얻어야 한다");
  const rockId = Object.keys(h.st().depleted)[0];
  assert.ok(rockId && h.state.depleted.includes(rockId), "채집한 바위는 비워진다");
  // (채집 직후 무작위 사건이 금화 등을 줄 수 있으므로 ‘돌’만 센다)
  const stones0 = inv().filter((x) => x === "돌").length;
  await h.act({ kind: "gather", id: rockId });
  assert.strictEqual(inv().filter((x) => x === "돌").length, stones0, "비워진 바위에서는 더 얻을 수 없다");
  console.log("OK 바위 채집·재생 대기");

  // 3) 잘못된 요청은 무시된다
  const evCount = h.events.length;
  h.game.handle({ type: "act", kind: "gather", id: "rock-999" });
  h.game.handle({ type: "act", kind: "gather", id: "../etc" });
  h.game.handle({ type: "act", kind: "build", what: "castle", x: 1, z: 1 });
  h.game.handle({ type: "act", kind: "build", what: "fire", x: 9999, z: 1 });
  assert.ok(!h.events.slice(evCount).some((e) => e.t === "state"), "잘못된 act는 상태를 바꾸지 않는다");
  console.log("OK 잘못된 요청 차단");

  // 4) 조합 (재료는 테스트 훅으로 넣는다)
  const S = h.st();
  S.inventory.push("돌", "나뭇가지", "나뭇가지", "나뭇가지", "덩굴", "덩굴", "덩굴", "덩굴", "대나무");
  S.inventory = S.inventory.filter((x) => x !== "칼"); // 생존 전문가의 칼을 빼고 시험
  await h.act({ kind: "combine", items: ["나뭇가지", "돌"] });
  assert.ok(inv().includes("칼"), "돌 + 나뭇가지 = 칼");
  await h.act({ kind: "combine", items: ["칼", "대나무"] });
  assert.ok(inv().includes("창") && inv().includes("칼"), "칼 + 대나무 = 창 (칼은 남는다)");
  await h.act({ kind: "combine", items: ["덩굴", "덩굴", "덩굴"] });
  assert.ok(inv().includes("밧줄"), "덩굴 ×3 = 밧줄");
  assert.strictEqual(inv().filter((x) => x === "덩굴").length, 1);
  const n = inv().length;
  await h.act({ kind: "combine", items: ["칼", "밧줄"] });
  assert.strictEqual(inv().length, n, "맞지 않는 조합은 아무것도 소모하지 않는다");
  assert.ok(h.state.recipes.length >= 3, "알아낸 조합법이 기록된다");
  console.log("OK 조합");

  // 5) 건축: 모닥불은 나뭇가지 3개가 든다 / 은신처 / 물통
  S.inventory.push("나뭇가지", "나뭇가지", "나뭇가지", "성냥");
  S.flags = S.flags.filter((f) => f !== "오늘모닥불");
  S.weather = "clear";
  await h.act({ kind: "build", what: "fire", x: 3, z: 3, rot: 0 });
  assert.ok(h.state.fx.fire && h.state.spots.fire && h.state.spots.fire.x === 3, "모닥불이 지정한 자리에 생긴다");
  S.inventory.push("물고기", "조개");
  await h.act({ kind: "use", item: "물고기", target: { type: "fire" } });
  assert.ok(inv().includes("구운 물고기") && !inv().includes("물고기"), "불에 올린 물고기는 구워진다");
  S.inventory.push("나뭇가지", "나뭇가지", "나뭇가지", "나뭇가지", "나뭇가지", "나뭇가지", "덩굴", "덩굴");
  await h.act({ kind: "build", what: "shelter", x: 5, z: 5, rot: 0.3 });
  assert.ok(h.state.shelters.includes(S.place) && h.state.spots.shelters[S.place], "은신처가 지어진다");
  S.inventory.push("나뭇가지", "나뭇가지", "나뭇가지", "나뭇가지", "덩굴", "덩굴");
  S.place = S.place === "cave" ? "beach" : S.place;
  await h.act({ kind: "build", what: "barrel", x: 6, z: 6, rot: 0 });
  assert.ok(h.state.spots.barrel, "물통이 놓인다");
  S.inventory.push("빈 물병");
  S.spots.barrel.water = 2;
  await h.act({ kind: "use", item: "빈 물병", target: { type: "barrel" } });
  assert.ok(inv().includes("물병(가득)") && h.state.spots.barrel.water === 1, "빈 병을 물통에 끌어다 놓으면 물이 담긴다");
  console.log("OK 건축(모닥불·은신처·물통)·요리·물 담기");

  // 6) 동물 길들이기
  const kind = Object.keys(h.state.pets).find((k) => h.state.pets[k].present);
  const food = kind === "monkey" ? "바나나" : "구운 물고기";
  S.inventory.push(food, food, food, food);
  await h.free({ kind: "use", item: "손수건", target: { type: "animal", id: kind } });
  const trustBefore = h.state.pets[kind].trust;
  for (let i = 0; i < 3 && !h.state.pets[kind].tamed; i++) {
    S.pets[kind].feedDay = 0; S.pets[kind].feedCount = 0;
    S.inventory.push(food);
    await h.free({ kind: "use", item: food, target: { type: "animal", id: kind } });
  }
  assert.ok(h.state.pets[kind].tamed, `${kind} 길들이기`);
  assert.ok(h.state.pets[kind].trust >= trustBefore);
  await h.free({ kind: "pet", animal: kind, cmd: "pat" });
  console.log("OK 동물 길들이기:", kind);

  // 6-2) 먹이를 끌어다 놓지 않아도: 야생 동물을 눌렀을 때 좋아하는 먹이를 들고 있으면 바로 준다 (신뢰가 오른다)
  const wildKind = Object.keys(h.state.pets).find((k) => h.state.pets[k].present && !h.state.pets[k].tamed);
  if (wildKind) {
    const wfood = wildKind === "monkey" ? "바나나" : "구운 물고기";
    S.inventory.push(wfood);
    S.pets[wildKind].feedDay = 0; S.pets[wildKind].feedCount = 0;
    const t0 = S.pets[wildKind].trust, n0 = S.inventory.filter((x) => x === wfood).length;
    await h.free({ kind: "pet", animal: wildKind, cmd: "inspect" });
    assert.ok(S.inventory.filter((x) => x === wfood).length < n0 && S.pets[wildKind].trust >= t0, "눌렀을 때 먹이를 자동으로 건넨다");
    S.inventory = S.inventory.filter((x) => x !== wfood);
    const before = h.lines().length;
    await h.free({ kind: "pet", animal: wildKind, cmd: "inspect" });
    assert.ok(h.lines().slice(before).some((l) => /먹이|경계/.test(l)), "먹이가 없으면 안내 문구가 나온다");
  }
  // 길들인 동물: 먹이 주기 버튼
  S.inventory.push(kind === "monkey" ? "바나나" : "구운 물고기");
  const tr = S.pets[kind].trust;
  await h.free({ kind: "pet", animal: kind, cmd: "feed" });
  assert.ok(S.pets[kind].trust > tr, "길들인 동물에게 ‘먹이 주기’");
  console.log("OK 눌러서 먹이 주기 (자동 선택)");

  // 6-3) 언제든 가능: 장면(선택지)이 열려 있는 도중에도, 밤에도 동물과 상호작용할 수 있다
  S.flags.push("발견:wreck");
  h.setHold(true);
  h.game.handle({ type: "act", kind: "site", id: "wreck" }); // 난파선 장면이 열리고 선택을 기다린다
  await new Promise((r) => { const iv = setInterval(() => { if (h.held) { clearInterval(iv); r(); } }, 10); });
  S.pets[kind].patDay = 0;
  const san0 = S.sanity;
  S.sanity = 40;
  await h.free({ kind: "pet", animal: kind, cmd: "pat" });
  assert.ok(S.sanity > 40, "장면이 열려 있는 도중에도 쓰다듬을 수 있다");
  assert.ok(h.held, "진행 중이던 장면은 그대로 기다리고 있다");
  h.setHold(false);
  const heldEv = h.held; h.clearHeld();
  const back = h.waitMenu();
  h.game.handle({ type: "leave" }); // 난파선에서 멀어져 메뉴가 닫힌다
  await back;
  S.phase = "night"; S.pets[kind].patDay = 0; S.sanity = 40;
  await h.free({ kind: "pet", animal: kind, cmd: "pat" });
  assert.ok(S.sanity > 40, "밤에도 쓰다듬을 수 있다");
  S.phase = "day";
  const ap = S.actionPoints;
  S.pets[kind].patDay = 0;
  await h.free({ kind: "pet", animal: kind, cmd: "pat" });
  assert.strictEqual(S.actionPoints, ap, "동물과의 상호작용은 행동력을 쓰지 않는다");
  console.log("OK 장면 중·밤에도 동물 상호작용");

  // 6-4) 게 잡기 · 암초 조개 · 바닥에 떨어진 아이템 줍기
  {
    S.depleted = {};
    let crabGot = 0;
    for (let i = 0; i < 30 && !crabGot; i++) { S.actionPoints = 9; S.phase = "day"; await h.act({ kind: "gather", id: `crab-${i % 8}` }); crabGot = S.inventory.filter((x) => x === "게").length; }
    assert.ok(crabGot >= 1, "게를 눌러 잡을 수 있다");
    assert.ok(Object.keys(S.depleted).some((k) => k.startsWith("crab-")), "잡은 게는 오늘 다시 나타나지 않는다");
    h.game.handle({ type: "act", kind: "gather", id: "crab-99" });
    h.game.handle({ type: "act", kind: "fish", id: "crab-1" });
    // 날것으로 먹으면 배가 차고, 모닥불에서 구우면 구운 게가 된다
    if (!S.flags.includes("오늘모닥불")) S.flags.push("오늘모닥불");
    S.actionPoints = 9;
    await h.act({ kind: "use", item: "게", target: { type: "fire" } });
    assert.ok(S.inventory.includes("구운 게") && !S.inventory.includes("게"), "모닥불에 올린 게는 구워진다");
    const hunger0 = S.hunger = 40;
    S.actionPoints = 9;
    await h.act({ kind: "use", item: "구운 게", target: { type: "player" } });
    assert.ok(S.hunger >= hunger0 + 25, "구운 게는 든든하다");
    // 암초 조개(번호 40~): 해변 모래밭 조개와 같은 방식으로 직접 채집한다
    const sh0 = S.inventory.filter((x) => x === "조개").length;
    S.actionPoints = 9;
    await h.act({ kind: "gather", id: "shell-40" });
    assert.ok(S.inventory.filter((x) => x === "조개").length >= sh0 + 1, "암초 조개를 눌러 채집한다");
    assert.ok(S.depleted["shell-40"], "채집한 암초 조개는 한동안 사라진다");
    // 바닥에 떨어진 바나나: 떨어뜨려 놓기만 하고, 눌러서 주워야 소지품이 된다
    const b0 = S.inventory.filter((x) => x === "바나나").length;
    h.game._spawnDrop("바나나", 2);
    assert.strictEqual(S.drops.length, 1);
    assert.strictEqual(S.inventory.filter((x) => x === "바나나").length, b0, "떨어뜨리는 것만으로는 소지품이 늘지 않는다");
    await h.free({ kind: "pet", animal: "dog", cmd: "inspect" }); // 상태 갱신을 한 번 받아 둔다
    assert.ok(h.state.drops.length === 1 && h.state.drops[0].item === "바나나" && h.state.drops[0].n === 2, "클라이언트에 바닥 아이템 목록이 전달된다");
    const did = S.drops[0].id;
    await h.free({ kind: "pickup", id: did });
    assert.strictEqual(S.inventory.filter((x) => x === "바나나").length, b0 + 2, "주우면 소지품이 된다");
    assert.strictEqual(S.drops.length, 0);
    await h.free({ kind: "pickup", id: did });
    assert.strictEqual(S.inventory.filter((x) => x === "바나나").length, b0 + 2, "이미 주운 것은 다시 줍지 못한다");
    h.game.handle({ type: "act", kind: "pickup", id: "../x" });
    // 장면이 열려 있는 중에도(메뉴 없이도) 주울 수 있다
    h.game._spawnDrop("바나나", 1);
    S.phase = "night";
    await h.free({ kind: "pickup", id: S.drops[0].id });
    S.phase = "day";
    assert.strictEqual(S.inventory.filter((x) => x === "바나나").length, b0 + 3, "밤·장면 중에도 줍는다");
    // 저장 파일에 바닥 아이템이 담긴다
    h.game._spawnDrop("바나나", 3);
    console.log("OK 게 잡기·구이 / 암초 조개 / 바닥 바나나 줍기");
  }

  // 7) 파일 저장 → 불러오기 → 변조 거부
  h.game.handle({ type: "export" });
  const dl = h.events.filter((e) => e.t === "download").pop();
  assert.ok(dl && /\.island\.json$/.test(dl.filename), "내려받기 이벤트");
  const file = JSON.parse(dl.data);
  assert.strictEqual(file.game, "island-survival-3d");
  const h3 = harness(1); await h3.start();
  const p = new Promise((res) => { const iv = setInterval(() => { const m = h3.events.filter((e) => e.t === "state").pop(); if (m && m.s.island.seed === 4242) { clearInterval(iv); res(m.s); } }, 20); });
  h3.game.handle({ type: "import", data: dl.data });
  const loaded = await p;
  assert.strictEqual(loaded.island.seed, 4242, "파일에서 섬 시드가 복원된다");
  assert.ok(loaded.pets[kind].tamed, "길들인 동물이 복원된다");
  assert.ok(loaded.spots.barrel, "지은 구조물 위치가 복원된다");
  assert.ok(Array.isArray(loaded.drops) && loaded.drops.some((d) => d.item === "바나나" && d.n === 3), "바닥에 떨어진 아이템이 복원된다");
  const tampered = JSON.parse(dl.data); tampered.save.state.hp = 100; tampered.save.state.day = 1;
  const nBefore = h3.events.length;
  h3.game.handle({ type: "import", data: JSON.stringify(tampered) });
  h3.game.handle({ type: "import", data: "not json at all, definitely not" });
  h3.game.handle({ type: "import", data: JSON.stringify({ game: "other" }).padEnd(40, " ") });
  const notices = h3.events.slice(nBefore).filter((e) => e.t === "notice");
  assert.strictEqual(notices.length, 3, "변조·잘못된 파일은 모두 거부된다");
  console.log("OK 파일 저장·불러오기·변조 거부");

  console.log("3D 월드 상호작용·파일 저장 회귀 테스트 통과");
  process.exit(0);
})().catch((e) => { console.error("실패:", e); process.exit(1); });
