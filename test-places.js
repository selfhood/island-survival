"use strict";
// 동굴·절벽은 처음부터 활성화: 첫날부터 지도·이동 목록에 있고, 밀림의 예전 발견 선택지는 없다.
process.env.ISLAND_TEST = "1";
const assert = require("assert");
const createGame = require("./game-core");

function memStore() {
  let saves = [null, null, null], records = [], name = "";
  return { readSaves: () => saves.slice(), writeSaves: (s) => { saves = s; }, readRecords: () => records.map((r) => ({ ...r })), writeRecords: (a) => { records = a; }, getName: () => name, setName: (n) => { name = n; } };
}

(async () => {
  let waiter = null, lastState = null, lastMenu = null;
  const lines = [];
  const game = createGame((ev) => {
    if (ev.t === "error") throw new Error("서버 오류 이벤트");
    if (ev.t === "state") lastState = ev.s;
    if (ev.t === "line") lines.push(ev.text);
    if (ev.t === "setup") setImmediate(() => game.handle({ type: "start", name: "탐사", diff: "easy", role: "explorer", seed: 11 }));
    if (ev.t === "choices") {
      if (ev.placeMenu) { lastMenu = ev; if (waiter) { const w = waiter; waiter = null; setImmediate(w); } }
      else setImmediate(() => game.handle({ type: "choose", index: ev.options.length - 1 }));
    }
    return ev;
  }, memStore());
  const nextMenu = () => new Promise((res) => { waiter = res; });
  const go = async (place) => { const p = nextMenu(); game.handle({ type: "map", place }); await p; };

  let p = nextMenu();
  game.handle({ type: "new" });
  await p;

  // 1) 첫날 해변에서 이미 동굴·절벽이 발견된 상태
  assert.strictEqual(lastState.place, "beach");
  assert.deepStrictEqual(lastState.found, { cave: true, cliff: true }, "동굴·절벽은 처음부터 활성화");
  assert.ok(lastMenu.travel.includes("cave") && lastMenu.travel.includes("cliff"), "첫날부터 동굴·절벽으로 갈 수 있다");
  console.log("OK 시작하자마자 동굴·절벽이 이동 목록에 있다");
  // 1-2) 해변 행동 메뉴에서 ‘난파선 잔해를 뒤진다’는 없어졌다 (3D 난파선을 눌러 하는 메뉴로 통합)
  assert.ok(!lastMenu.options.some((o) => /난파선|잔해/.test(o)), `해변 메뉴에 난파선 수색이 남아 있다: ${lastMenu.options.join(" | ")}`);
  assert.ok(/바닷물을 마신다/.test(lastMenu.options[0]) && /쉰다|휴식/.test(lastMenu.options[1]), "해변 메뉴는 바닷물·휴식·뗏목·은신처 순서로 시작한다: " + lastMenu.options.slice(0, 4).join(" | "));
  console.log("OK 해변 메뉴에서 난파선 수색 제거");

  // 2) 밀림: 예전 발견 선택지('발자국을 따라간다', '언덕 위로 올라가 본다')가 없다
  await go("jungle");
  assert.strictEqual(lastState.place, "jungle");
  const opts = lastMenu.options.join(" | ");
  assert.ok(!/발자국을 따라간다|언덕 위로 올라가 본다/.test(opts), `밀림 선택지에 예전 발견 항목이 남아 있다: ${opts}`);
  assert.ok(/과일을 찾아 딴다/.test(opts) && /대나무를 벤다/.test(opts), "밀림의 다른 선택지는 그대로");
  console.log("OK 밀림 메뉴에서 발자국·언덕 선택지 제거");

  // 3) 밀림에서 동굴로, 동굴에서 절벽으로 (발견 절차 없이 곧바로)
  await go("cave");
  assert.strictEqual(lastState.place, "cave", "동굴로 이동");
  assert.ok(lastMenu.prompt === "동굴에서…" || lastMenu.placeMenu === "cave");
  await go("cliff");
  assert.strictEqual(lastState.place, "cliff", "절벽으로 이동");
  assert.ok(lines.some((l) => /섬 전체가 한눈에/.test(l)), "절벽 첫 방문 문구는 그대로 나온다");
  const before = lines.length;
  await go("jungle");
  await go("cliff");
  assert.ok(!lines.slice(before).some((l) => /섬 전체가 한눈에/.test(l)), "두 번째부터는 첫 방문 문구가 나오지 않는다");
  console.log("OK 동굴·절벽으로 바로 이동, 절벽 첫 방문 문구는 한 번만");

  // 3-2) 암초 메뉴에서 ‘조개를 줍는다’는 없어졌다 (암초 주변 조개를 3D에서 직접 채집)
  await go("jungle");
  await go("reef");
  assert.strictEqual(lastState.place, "reef");
  assert.ok(!lastMenu.options.some((o) => /조개를 줍는다/.test(o)), `암초 메뉴에 조개 줍기가 남아 있다: ${lastMenu.options.join(" | ")}`);
  assert.ok(lastMenu.options.some((o) => /물고기를 잡는다/.test(o)) && lastMenu.options.some((o) => /표류목/.test(o)), "암초의 다른 선택지는 그대로");
  console.log("OK 암초 메뉴에서 조개 줍기 제거");

  // 4) 같은 판에서 해변→절벽처럼 길이 없는 곳도 밀림을 거쳐 갈 수 있다
  await go("beach");
  assert.strictEqual(lastState.place, "beach");
  await go("cave");
  assert.strictEqual(lastState.place, "cave", "해변에서 동굴로 (밀림을 거쳐)");
  // 5) 이미 은신처가 있으면 행동 메뉴에 은신처 항목이 없다 (보강은 3D에서 끌어다 놓기로만)
  {
    const S = game._state();
    const shelterOpt = (m) => m.options.find((o) => /은신처/.test(o));
    await go("beach");
    assert.ok(shelterOpt(lastMenu), "은신처가 없으면 ‘짓는다’ 항목이 있다: " + lastMenu.options.join(" | "));
    // 3D에서 은신처를 지으면 (메뉴는 아직 예전 그대로 남아 있다)
    S.inventory.push("나뭇가지", "나뭇가지", "나뭇가지", "나뭇가지", "나뭇가지", "나뭇가지", "덩굴", "덩굴");
    S.actionPoints = 9;
    p = nextMenu();
    game.handle({ type: "act", kind: "build", what: "shelter", x: 3, z: 3, rot: 0 });
    await p;
    assert.ok(S.flags.includes("은신처") && S.flags.some((f) => f.startsWith("은신처위치:")), "3D에서 은신처를 지었다");
    // 남아 있던 ‘짓는다’를 눌러도 보강되거나 행동력이 소모되지 않는다
    const staleIdx = lastMenu.options.findIndex((o) => /은신처/.test(o));
    assert.ok(staleIdx >= 0, "남아 있던 메뉴 항목");
    const ap = S.actionPoints, flagsBefore = S.flags.filter((f) => /보강/.test(f) || /:1$|:2$/.test(f)).length;
    const lineCount = lines.length;
    p = nextMenu();
    game.handle({ type: "choose", index: staleIdx });
    await p;
    assert.strictEqual(S.actionPoints, ap, "이미 있는 은신처를 메뉴에서 눌러도 행동력이 쓰이지 않는다");
    assert.strictEqual(S.flags.filter((f) => /보강/.test(f) || /:1$|:2$/.test(f)).length, flagsBefore, "메뉴로는 보강되지 않는다");
    assert.ok(lines.slice(lineCount).some((l) => /이미 은신처가 있다/.test(l)), "안내 문구");
    // 장소를 다녀오면 메뉴가 새로 만들어져 은신처 항목이 사라진다
    await go("jungle");
    await go("beach");
    assert.ok(!shelterOpt(lastMenu), "은신처가 있는 장소의 행동 메뉴에는 은신처 항목이 없다: " + lastMenu.options.join(" | "));
    // 3D에서 나뭇가지·덩굴을 은신처 위로 끌어다 놓는 보강은 그대로 된다 (2단계까지)
    const upgrades = () => S.flags.filter((f) => /^은신처보강단계:beach:/.test(f)).length;
    const u0 = upgrades();
    S.inventory.push("나뭇가지", "나뭇가지", "나뭇가지", "나뭇가지", "나뭇가지", "나뭇가지", "나뭇가지", "덩굴", "덩굴", "덩굴");
    for (let i = 0; i < 3; i++) { S.actionPoints = 9; p = nextMenu(); game.handle({ type: "act", kind: "use", item: "나뭇가지", target: { type: "shelter" } }); await p; }
    assert.strictEqual(upgrades() - u0, 2, "끌어다 놓기 보강은 2단계까지 된다");
    // 가장 튼튼한 뒤에는 아무 효과도 없다 (예전에는 ‘손질’로 체력이 회복됐다)
    const hp0 = S.hp = 50, sup = S.inventory.filter((x) => x === "나뭇가지").length;
    S.actionPoints = 9; p = nextMenu();
    game.handle({ type: "act", kind: "use", item: "나뭇가지", target: { type: "shelter" } });
    await p;
    assert.strictEqual(S.hp, hp0, "보강이 끝난 은신처는 ‘손질’로 체력을 회복시켜 주지 않는다");
    assert.strictEqual(S.inventory.filter((x) => x === "나뭇가지").length, sup, "재료도 쓰이지 않는다");
    // 다른 장소(밀림·절벽·동굴·암초)의 메뉴도 같다: 없을 때는 ‘짓는다’, 있으면 항목이 없다
    for (const place of ["jungle", "cliff", "cave", "reef"]) {
      await go(place);
      assert.strictEqual(lastState.place, place);
      assert.ok(shelterOpt(lastMenu), `${place}: 은신처가 없으면 ‘짓는다’ 항목이 있다: ` + lastMenu.options.join(" | "));
      S.flags.push("은신처", `은신처위치:${place}`);
      await go(place === "jungle" ? "beach" : "jungle");
      await go(place);
      assert.ok(!shelterOpt(lastMenu), `${place}: 은신처가 있으면 항목이 없다: ` + lastMenu.options.join(" | "));
      assert.ok(lastMenu.options.length >= 2, `${place}: 다른 메뉴는 그대로`);
    }
    console.log("OK 은신처가 있으면 행동 메뉴에 은신처 항목이 없다 (3D 보강은 그대로)");
  }
  console.log("장소 활성화 회귀 테스트 통과");
  process.exit(0);
})().catch((e) => { console.error("실패:", e); process.exit(1); });
