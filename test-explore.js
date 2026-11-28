"use strict";
// 탐험 시스템(난파선·동굴·유적·샘·보물·무작위 사건) 서버 규칙 검증
process.env.ISLAND_TEST = "1";
const assert = require("assert");
const createGame = require("./game-core");

function memStore() {
  let saves = [null, null, null], records = [], name = "";
  return { readSaves: () => saves.slice(), writeSaves: (s) => { saves = s; }, readRecords: () => records.map((r) => ({ ...r })), writeRecords: (a) => { records = a; }, getName: () => name, setName: (n) => { name = n; } };
}

function harness(seed = 4242, role = "explorer") {
  let waiter = null, lastState = null, picker = null, hold = false, held = null;
  const lines = [], evs = [];
  const game = createGame((ev) => {
    if (ev.t === "error") throw new Error("서버 오류 이벤트");
    evs.push(ev);
    if (ev.t === "state") lastState = ev.s;
    if (ev.t === "line") lines.push(ev.text);
    if (ev.t === "setup") setImmediate(() => game.handle({ type: "start", name: "탐험", diff: "easy", role, seed }));
    if (ev.t === "choices") {
      if (ev.placeMenu) { if (waiter) { const w = waiter; waiter = null; setImmediate(w); } }
      else {
        if (hold) { held = ev; }
        else setImmediate(() => {
          let i = picker ? picker(ev.prompt, ev.options) : -1;
          const leavable = /난파선에서|동굴 깊은 곳에서|유적에서|숨은 샘에서|돌릴 석판은/.test(ev.prompt);
          if (!(i >= 0 && i < ev.options.length)) {
            if (leavable) { game.handle({ type: "leave" }); return; } // 이 장소 메뉴에는 '물러난다'가 없다 — 멀어지면(leave) 닫힌다
            i = ev.options.length - 1;
          }
          game.handle({ type: "choose", index: i });
        });
      }
    }
    return ev;
  }, memStore());
  const nextMenu = () => new Promise((res) => { waiter = res; });
  const byLabel = (...keys) => { const q = [...keys]; return (prompt, opts) => { const k = q.shift(); const i = k === undefined ? -1 : opts.findIndex((o) => o.includes(k)); return i >= 0 ? i : /난파선에서|동굴 깊은 곳에서|유적에서|숨은 샘에서|돌릴 석판은/.test(prompt) ? -1 : opts.length - 1; }; };
  return {
    game, lines, evs, byLabel,
    get state() { return lastState; },
    st: () => game._state(), ex: () => game._explore,
    setPicker: (f) => { picker = f; },
    setHold: (v) => { hold = v; },
    get held() { return held; }, clearHeld: () => { held = null; },
    waitMenu: () => nextMenu(),
    start: async () => { const p = nextMenu(); game.handle({ type: "new" }); await p; },
    act: async (a) => { const p = nextMenu(); game.handle({ type: "act", ...a }); await p; },
  };
}

(async () => {
  const h = await (async () => { const x = harness(); await x.start(); return x; })();
  const S = h.st();
  const inv = () => S.inventory;
  const cnt = (n) => inv().filter((x) => x === n).length;
  const flag = (f) => S.flags.includes(f);
  S.actionPoints = 9; S.apStart = 9;

  // 1) 숨은 장소는 처음엔 보이지 않고, 단서가 있으면 지나가기만 해도 발견된다
  assert.strictEqual(h.state.explore.sites.wreck.found, true, "난파선은 처음부터 보인다");
  assert.strictEqual(h.state.explore.sites.cave2.found, false);
  await h.act({ kind: "site", id: "ruins" }); // 모르는 곳
  assert.ok(!flag("글리프:1:sun") && !flag("유적:방문"), "발견하지 못한 곳에는 들어갈 수 없다");
  S.flags.push("단서:cave2");
  await h.act({ kind: "scout", id: "cave2" });
  assert.strictEqual(h.state.explore.sites.cave2.found, true, "단서가 있으면 숨은 동굴이 발견된다");
  console.log("OK 숨은 장소 발견 (단서)");

  // 2) 난파선: 갑판·선장실·화물칸(간조 + 횃불)
  S.day = 3; S.apStart = S.actionPoints; // 갑판·선장실에 행동력 2를 쓴 뒤(홀수 날 + 1) = 간조
  S.inventory.push("횃불", "칼");
  h.setPicker(h.byLabel("갑판", "선장실", "화물칸", "물러난다"));
  await h.act({ kind: "site", id: "wreck" });
  assert.ok(inv().includes("선장의 일지") && inv().includes("녹슨 열쇠"), "선장실에서 일지·열쇠");
  assert.ok(cnt("지도 조각") >= 1, "해도 조각 A");
  assert.ok(flag("단서:cave2") && S.flags.some((f) => f.startsWith("글리프:1:")), "일지가 첫 글리프를 알려 준다");
  assert.ok(cnt("금화") >= 3 && inv().includes("구급상자"), "화물칸 보물상자");
  assert.ok(!inv().includes("횃불"), "횃불은 소모된다");
  console.log("OK 난파선 탐사");

  // 3) 새 동굴: 횃불 + 성냥 필요. 벽화에서 유적 단서와 마지막 글리프
  S.inventory = S.inventory.filter((x) => x !== "성냥");
  await h.act({ kind: "site", id: "cave2" });
  assert.ok(!flag("동굴2:벽화"), "횃불 없이는 들어갈 수 없다");
  S.inventory.push("횃불", "성냥", "돌");
  h.setPicker(h.byLabel("벽화", "호수", "수정", "나간"));
  await h.act({ kind: "site", id: "cave2" });
  assert.ok(flag("단서:ruins") && S.flags.some((f) => f.startsWith("글리프:3:")), "벽화가 유적 단서와 마지막 글리프를 준다");
  assert.ok(cnt("지도 조각") >= 2, "해도 조각 B");
  assert.ok(inv().includes("수정"), "수정 채취");
  console.log("OK 새로운 동굴");

  // 4) 유적: 비문 → 석판 퍼즐 (틀리면 피해, 맞추면 보상)
  await h.act({ kind: "scout", id: "ruins" });
  assert.strictEqual(h.state.explore.sites.ruins.found, true);
  const GL = { "☀️": "sun", "🌊": "wave", "⛰️": "peak" };
  const order = h.ex().glyphOrder();
  const wrongFirst = order[0] === "sun" ? "wave" : "sun";
  const hp0 = S.hp;
  let altarTried = false;
  h.setPicker((prompt, opts) => {
    if (/유적에서/.test(prompt)) { if (altarTried) return -1; altarTried = true; return opts.findIndex((o) => o.includes("석판을 돌린다")); }
    return opts.findIndex((o) => o.includes({ sun: "태양", wave: "파도", peak: "산봉우리" }[wrongFirst]));
  });
  S.actionPoints = 9;
  await h.act({ kind: "site", id: "ruins" });
  assert.ok(S.hp < hp0, "틀린 순서는 함정 피해");
  assert.ok(!flag("완료:ruins"));
  // 이제 비문을 읽고, 정답 순서로
  let turn = 0, altarDone = false;
  h.setPicker((prompt, opts) => {
    if (/유적에서/.test(prompt)) {
      const w = opts.findIndex((o) => o.includes("비문")); if (w >= 0) return w;
      const a = opts.findIndex((o) => o.includes("석판을 돌린다")); if (a >= 0 && !altarDone) { altarDone = true; return a; }
      return -1;
    }
    const name = { sun: "태양", wave: "파도", peak: "산봉우리" }[order[turn++ % 3]];
    return opts.findIndex((o) => o.includes(name));
  });
  S.actionPoints = 9;
  await h.act({ kind: "site", id: "ruins" });
  assert.ok(flag("유적:비문") && S.flags.some((f) => f.startsWith("글리프:2:")), "비문이 둘째 글리프를 알려 준다");
  assert.ok(flag("완료:ruins") && inv().includes("황금 태양상"), "퍼즐 성공 보상");
  assert.strictEqual(cnt("지도 조각"), 3, "해도 조각은 세 조각");
  console.log("OK 숨겨진 유적(퍼즐)");

  // 5) 보물: 세 조각을 합쳐 지도 → ✖ 표시 → 파기
  assert.strictEqual(h.state.explore.sites.cache.found, false);
  S.actionPoints = 9;
  await h.act({ kind: "combine", items: ["지도 조각", "지도 조각", "지도 조각"] });
  assert.ok(inv().includes("보물 지도") && cnt("지도 조각") === 0, "세 조각이 보물 지도로 합쳐진다");
  assert.strictEqual(h.state.explore.sites.cache.found, true, "지도가 있으면 보물 구덩이가 나타난다");
  const gold0 = cnt("금화");
  await h.act({ kind: "dig", id: "cache" });
  assert.ok(flag("완료:cache") && cnt("금화") >= gold0 + 6 && inv().includes("보석"), "보물을 파낸다");
  await h.act({ kind: "dig", id: "cache" });
  assert.strictEqual(cnt("보석"), 2, "두 번 파도 보물이 늘지 않는다");
  console.log("OK 보물 지도·발굴");

  // 6) 숨은 샘
  S.flags.push("발견:spring");
  S.thirst = 10;
  S.inventory.push("빈 물병");
  h.setPicker(h.byLabel("마신다", "채운다", "물러난다"));
  S.actionPoints = 9;
  await h.act({ kind: "site", id: "spring" });
  assert.ok(S.thirst >= 60 && inv().includes("물병(가득)"), "샘물을 마시고 병을 채운다");
  console.log("OK 숨은 샘");

  // 7) 모든 무작위 사건이 오류 없이 끝까지 진행된다 (선택은 첫 번째 / 마지막)
  for (const pickMode of ["first", "last"]) {
    for (const ev of h.ex().EVENTS) {
      S.hp = 80; S.sanity = 80; S.hunger = 80; S.thirst = 80; S.actionPoints = 9; S.weather = "cloud"; S.place = ["beach", "jungle", "cliff", "cave", "reef"].find((p) => { try { return ev.cond(); } catch { return true; } }) || S.place;
      h.setPicker((p, o) => (pickMode === "first" ? 0 : o.length - 1));
      await ev.run();
      assert.ok(S.hp >= 0 && S.sanity >= -50, `사건 ${ev.id} 이후 상태 이상`);
    }
  }
  console.log("OK 무작위 사건", h.ex().EVENTS.length, "종 ×2 선택 경로");

  // 7-2) 예전 해변 메뉴의 ‘난파선 잔해 수색’은 3D 난파선 메뉴로 통합됐다 (성냥을 찾을 때까지 되풀이 가능)
  {
    const hs = harness(7);
    await hs.start();
    const S2 = hs.st();
    S2.inventory = S2.inventory.filter((x) => !["성냥", "칼", "밧줄", "빈 물병"].includes(x));
    S2.flags = S2.flags.filter((f) => f !== "잔해수색");
    // 난파선 장면에 들어갈 때마다 '잔해 수색을 한 번 하고 나온다'
    const visit = async (doSalvage) => {
      S2.actionPoints = 9;
      let firstOpts = null, picked = false;
      hs.setPicker((prompt, opts) => {
        if (!/난파선에서/.test(prompt)) return opts.length - 1;
        if (!firstOpts) firstOpts = opts;
        if (doSalvage && !picked) { const i = opts.findIndex((o) => o.includes("잔해 속")); if (i >= 0) { picked = true; return i; } }
        return -1; // 멀리 걸어가서 메뉴를 닫는다
      });
      const ap = S2.actionPoints;
      await hs.act({ kind: "site", id: "wreck" });
      return { firstOpts, spent: ap - S2.actionPoints };
    };
    let r = await visit(true);
    assert.ok(/잔해 속 상자와 난간 밑/.test(r.firstOpts[0]), "난파선 메뉴 맨 위에 잔해 수색이 있다: " + r.firstOpts.join(" | "));
    assert.strictEqual(r.spent, 1, "잔해 수색 한 번에 행동력 1");
    assert.ok(S2.flags.includes("잔해수색"), "수색 기록이 남는다");
    assert.ok(["성냥", "칼", "밧줄"].some((x) => S2.inventory.includes(x)), "첫 수색에서 성냥·칼·밧줄 중 하나는 나온다");
    // 성냥이 나올 때까지 되풀이
    for (let i = 0; i < 14 && !S2.inventory.includes("성냥"); i++) {
      r = await visit(true);
      if (S2.inventory.includes("성냥")) break;
      assert.ok(/더 깊이/.test(r.firstOpts[0]), "성냥이 없으면 ‘더 깊이 뒤진다’가 계속 나온다: " + r.firstOpts[0]);
    }
    assert.ok(S2.inventory.includes("성냥"), "되풀이하면 결국 성냥을 찾는다");
    r = await visit(false);
    assert.ok(!r.firstOpts.some((o) => /잔해 속/.test(o)), "성냥을 찾은 뒤에는 잔해 수색 항목이 사라진다: " + r.firstOpts.join(" | "));
    console.log("OK 난파선 잔해 수색이 3D 난파선 메뉴로 통합");
  }

  // 7-3) 난파선·동굴·유적·샘 메뉴에는 ‘물러난다/나간다’가 없고, 사용자가 멀어지면(leave) 닫힌다
  {
    const hl = harness(7);
    await hl.start();
    const S3 = hl.st();
    S3.flags.push("발견:cave2", "발견:ruins", "발견:spring");
    const open = async (id) => {
      S3.actionPoints = 9; S3.inventory.push("횃불", "성냥");
      hl.setHold(true); hl.clearHeld();
      hl.game.handle({ type: "act", kind: "site", id });
      await new Promise((r) => { const iv = setInterval(() => { if (hl.held) { clearInterval(iv); r(); } }, 10); });
      return hl.held;
    };
    for (const [id, re] of [["wreck", /난파선에서/], ["cave2", /동굴 깊은 곳에서/], ["ruins", /유적에서/], ["spring", /숨은 샘에서/]]) {
      const ev = await open(id);
      assert.ok(re.test(ev.prompt), `${id}: 메뉴 제목 ${ev.prompt}`);
      assert.ok(!ev.options.some((o) => /물러난다|나간다/.test(o)), `${id} 메뉴에 ‘물러난다/나간다’가 없다: ` + ev.options.join(" | "));
      assert.ok(/멀리 걸어가면/.test(ev.prompt), `${id}: 닫히는 방법을 안내한다`);
      assert.strictEqual(ev.leave, id, `${id}: 서버가 ‘멀어지면 닫히는 메뉴’라고 알려 준다`);
      const back = hl.waitMenu();
      hl.clearHeld();
      hl.game.handle({ type: "leave" }); // 화면이 ‘그 장소에서 멀어졌다’고 알린다
      await back;
      assert.strictEqual(hl.held, null, `${id}: 메뉴가 닫혔다`);
    }
    // 유적의 석판 퍼즐 도중에 멀어져도 장면 전체가 끝난다 (다시 ‘유적에서…’ 메뉴가 뜨지 않는다)
    {
      hl.setHold(false); hl.clearHeld();
      S3.actionPoints = 9;
      let sawPuzzle = false, ruinsMenus = 0;
      hl.setPicker((prompt, opts) => {
        if (/유적에서/.test(prompt)) { ruinsMenus++; return opts.findIndex((o) => o.includes("석판을 돌린다")); }
        if (/돌릴 석판은/.test(prompt)) { sawPuzzle = true; return -1; } // 퍼즐 도중에 유적에서 멀어진다
        return opts.length - 1;
      });
      await hl.act({ kind: "site", id: "ruins" });
      assert.ok(sawPuzzle, "석판 퍼즐 선택지가 열렸다");
      assert.strictEqual(ruinsMenus, 1, "퍼즐 도중에 멀어지면 ‘유적에서…’ 메뉴가 다시 뜨지 않는다");
    }
    // 장소 메뉴가 열려 있을 때 보낸 leave는 아무 일도 하지 않는다
    hl.game.handle({ type: "leave" });
    // 장소 장면이 아닌 선택지(무작위 사건)는 leave로 닫히지 않는다 — 선택을 계속 기다린다
    hl.setPicker(null); hl.setHold(true); hl.clearHeld();
    const evPromise = hl.ex().runEvent("bottle");
    await new Promise((r) => { const iv = setInterval(() => { if (hl.held) { clearInterval(iv); r(); } }, 10); });
    assert.ok(!hl.held.leave, "무작위 사건 선택지는 ‘멀어지면 닫히는 메뉴’가 아니다");
    const heldEvent = hl.held;
    hl.game.handle({ type: "leave" });
    await new Promise((r) => setTimeout(r, 60));
    assert.strictEqual(hl.held, heldEvent, "무작위 사건은 leave로 닫히지 않는다");
    hl.setHold(false); hl.clearHeld();
    hl.game.handle({ type: "choose", index: 1 });
    await evPromise;
    console.log("OK 난파선·동굴·유적·샘: 물러난다 없음, 멀어지면 닫힘 (사건 선택지는 그대로)");
  }

  // 8) 저장 파일에 탐험 진행(플래그·아이템)이 담기고 다른 판에서 그대로 복원된다
  h.game.handle({ type: "export" });
  const dl = h.evs.filter((e) => e.t === "download").pop();
  assert.ok(dl, "내려받기 이벤트");
  const h2 = harness(1);
  await h2.start();
  const restored = new Promise((res) => { const iv = setInterval(() => { const m = h2.evs.filter((e) => e.t === "state").pop(); if (m && m.s.island.seed === 4242 && m.s.explore.sites.ruins.done) { clearInterval(iv); res(m.s); } }, 20); });
  h2.game.handle({ type: "import", data: dl.data });
  const rs = await restored;
  assert.ok(rs.explore.sites.cave2.found && rs.explore.sites.cache.done, "발견·완료 상태가 복원된다");
  const f2 = h2.st().flags;
  assert.ok(f2.includes("완료:ruins") && f2.some((f) => f.startsWith("글리프:")) && f2.some((f) => f.startsWith("조각:")), "퍼즐 단서와 조각 기록이 복원된다");
  assert.ok(h2.st().inventory.includes("황금 태양상") && h2.st().inventory.includes("금화"), "탐험 아이템이 복원된다");
  console.log("OK 탐험 진행 저장·복원");
  console.log("테스트 완료");
  process.exit(0);
})().catch((e) => { console.error("실패:", e); process.exit(1); });
