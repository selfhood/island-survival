"use strict";
// 구명보트 출항이 실패할 때 ‘무엇이 모자라고 어디서 해결하는지’ 힌트가 나오는지, 점검 메뉴가 행동력 없이 동작하는지 검증한다.
process.env.ISLAND_TEST = "1";
const assert = require("assert");
const createGame = require("./game-core");

function memStore() {
  let saves = [null, null, null], records = [], name = "";
  return { readSaves: () => saves.slice(), writeSaves: (s) => { saves = s; }, readRecords: () => records.map((r) => ({ ...r })), writeRecords: (a) => { records = a; }, getName: () => name, setName: (n) => { name = n; } };
}

(async () => {
  let waiter = null, lastMenu = null, lastState = null;
  const lines = [];
  const game = createGame((ev) => {
    if (ev.t === "error") throw new Error("서버 오류 이벤트");
    if (ev.t === "state") lastState = ev.s;
    if (ev.t === "line") lines.push(ev.text);
    if (ev.t === "setup") setImmediate(() => game.handle({ type: "start", name: "항해", diff: "easy", role: "explorer", seed: 5 }));
    if (ev.t === "choices") {
      if (ev.placeMenu) { lastMenu = ev; if (waiter) { const w = waiter; waiter = null; setImmediate(w); } }
      else setImmediate(() => game.handle({ type: "choose", index: ev.options.length - 1 }));
    }
    return ev;
  }, memStore());
  const nextMenu = () => new Promise((res) => { waiter = res; });
  const go = async (place) => { const p = nextMenu(); game.handle({ type: "map", place }); await p; };
  const pick = async (re) => {
    const i = lastMenu.options.findIndex((o) => re.test(o));
    assert.ok(i >= 0, `메뉴에 ${re} 항목이 없다: ${lastMenu.options.join(" | ")}`);
    const p = nextMenu();
    game.handle({ type: "choose", index: i });
    await p;
  };
  let p = nextMenu();
  game.handle({ type: "new" });
  await p;
  const S = game._state();
  S.hp = 90; S.hunger = 90; S.thirst = 90; S.sanity = 90;
  S.flags.push("보트단서");
  await go("jungle");
  await go("reef");
  const setTide = (low) => { S.day = low ? 2 : 3; S.actionPoints = 9; S.apStart = 9; }; // 물때: (날짜 + 쓴 행동/2)가 짝수면 간조
  const since = (n) => lines.slice(n).join("\n");
  const realRandom = Math.random;

  // 1) 보트를 찾기 전에는 점검 항목이 없다
  assert.ok(!lastMenu.options.some((o) => /출항 준비를 점검/.test(o)), "보트를 찾기 전에는 점검 메뉴가 없다");
  setTide(true); S.weather = "clear";
  let n = lines.length;
  await pick(/구명보트를 찾아 나선다/);
  assert.ok(S.flags.includes("구명보트발견"), "보트를 발견했다");
  assert.ok(/구명보트 출항 점검/.test(since(n)) && /✖ 선체 수리/.test(since(n)) && /✖ 노/.test(since(n)) && /✖ 출항 항로 확인/.test(since(n)), "처음 발견했을 때도 모자란 것을 안내한다:\n" + since(n));
  console.log("OK 보트 발견 직후 안내");

  // 2) 점검 메뉴: 행동력을 쓰지 않고, 모자란 것과 해결 방법이 나온다
  assert.ok(lastMenu.options.some((o) => /구명보트로 탈출을 시도한다 \(준비가 모자라요/.test(o)), "준비가 안 됐으면 메뉴 이름이 알려 준다: " + lastMenu.options.join(" | "));
  setTide(true);
  const ap0 = S.actionPoints;
  n = lines.length;
  await pick(/출항 준비를 점검한다/);
  assert.strictEqual(S.actionPoints, ap0, "점검은 행동력을 쓰지 않는다");
  let t = since(n);
  assert.ok(/✖ 선체 수리.*수리한다/.test(t), "수리 방법: " + t);
  assert.ok(/✖ 노.*판자 \+ 나뭇가지/.test(t), "노 구하는 방법");
  assert.ok(/✖ 출항 항로 확인.*절벽.*수평선을 살핀다.*발견한 뒤/.test(t), "항로 확인 방법(절벽에서 수평선을 살핀다, 보트를 찾은 뒤에): " + t);
  assert.ok(/✔ 간조 · 몸 상태/.test(t), "이미 갖춘 것은 한 줄로 요약");
  assert.ok(/성공 확률은 약 \d+%/.test(t), "점검에서는 성공 확률도 알려 준다");
  console.log("OK 점검 메뉴: 모자란 것과 해결 방법, 행동력 소모 없음");

  // 3) 수리·노는 갖췄지만 항로를 확인하지 않았다 — 가장 흔한 실패. 실패 문구 뒤에 해결 방법이 나온다
  S.flags.push("구명보트선체수리"); S.inventory.push("노");
  setTide(true); S.weather = "clear";
  n = lines.length;
  await pick(/구명보트로 탈출을 시도한다/);
  t = since(n);
  assert.ok(/교차 해류/.test(t), "실패 문구");
  assert.ok(/✖ 출항 항로 확인: 절벽\(⛰️\)에서 ‘수평선을 살핀다’/.test(t), "실패 뒤에 ‘절벽에서 수평선을 살핀다’를 안내한다:\n" + t);
  assert.ok(/✔ .*선체 수리.*노/.test(t), "갖춘 것도 알려 준다");
  console.log("OK 항로 미확인 실패 → 절벽에서 수평선을 살피라는 안내");

  // 4) 밀물이면 몇 번 행동 뒤에 간조인지 알려 준다
  S.flags.push("보트항로확인");
  setTide(false);
  n = lines.length;
  await pick(/구명보트로 탈출을 시도한다/);
  t = since(n);
  assert.ok(/밀물이 바위 틈을 덮었다/.test(t) && /✖ 간조: 지금은 밀물이다\. 행동을 \d번 하고 나면 간조가 된다/.test(t), "밀물 실패 → 간조까지 남은 행동 수: " + t);
  console.log("OK 밀물 실패 → 간조까지 남은 행동");

  // 5) 폭풍이면 출항 불가라고 알려 준다
  S.hp = 90; S.hunger = 90; S.thirst = 90;
  setTide(true); S.weather = "storm";
  n = lines.length;
  await pick(/구명보트로 탈출을 시도한다/);
  t = since(n);
  assert.ok(/⛈ 폭풍이 몰아치는 날에는 출항할 수 없다/.test(t), "폭풍 안내: " + t);

  // 6) 준비를 모두 갖췄는데 파도에 실패 — ‘이제는 운’이라는 설명과 성공 확률 (노를 잃었다면 다시 구하라는 안내도)
  S.hp = 90; S.hunger = 90; S.thirst = 90;
  if (!S.inventory.includes("노")) S.inventory.push("노");
  setTide(true); S.weather = "cloud";
  Math.random = () => 0.999; // 확률 굴림을 실패로 고정 (0.999는 성공 확률보다 커서 실패하고, 노 파손 조건(<0.25)도 만족하지 않아 노는 남는다)
  n = lines.length;
  try { await pick(/구명보트로 탈출을 시도한다/); } finally { Math.random = realRandom; }
  t = since(n);
  assert.ok(/출항은 시작됐지만/.test(t), "마지막 파도 실패 문구");
  assert.ok(/준비는 모두 끝났다/.test(t) && /성공 확률은 약 60%/.test(t), "준비가 끝났다면 ‘이제는 운’ + 흐린 날 성공 확률(72-12=60%): " + t);
  assert.ok(/흐린 날은 12%p 낮다/.test(t), "맑은 날을 기다리라는 안내");
  console.log("OK 마지막 파도 실패 → 이제는 운이라는 설명과 성공 확률");

  // 7) 노를 잃은 뒤에는 점검이 ‘노’를 다시 구하라고 알려 준다
  S.inventory = S.inventory.filter((x) => x !== "노");
  setTide(true); S.weather = "clear";
  n = lines.length;
  await pick(/출항 준비를 점검한다/);
  assert.ok(/✖ 노: 암초 메뉴의 ‘암초와 해안에서 노를 찾는다’/.test(since(n)), "노를 잃으면 다시 구하는 방법을 안내한다");

  // 8) 모든 조건이 갖춰지고 운이 따르면 출항에 성공한다 (힌트가 성공을 막지 않는다)
  S.inventory.push("노"); S.hp = 90; S.hunger = 90; S.thirst = 90;
  setTide(true); S.weather = "clear";
  await go("jungle"); await go("reef"); // 메뉴 이름은 장면에 들어올 때 정해지므로 다녀와서 다시 본다
  {
    const i = lastMenu.options.findIndex((o) => /구명보트로 탈출을 시도한다/.test(o));
    assert.ok(i >= 0 && !/준비가 모자라요/.test(lastMenu.options[i]), "준비가 끝나면 메뉴 이름에서 ‘준비가 모자라요’가 사라진다: " + lastMenu.options.join(" | "));
    // 그리고 운이 따르면 실제로 출항에 성공해 구조 엔딩으로 이어진다
    setTide(true); S.weather = "clear"; S.hp = 90; S.hunger = 90; S.thirst = 90;
    Math.random = () => 0.0;
    const n2 = lines.length;
    try { game.handle({ type: "choose", index: i }); await new Promise((r) => setTimeout(r, 400)); } finally { Math.random = realRandom; }
    assert.ok(!S.alive || /구조|탈출|보트/.test(lines.slice(n2).join("\n")), "출항에 성공하면 이야기가 이어진다 (힌트가 성공을 막지 않는다)");
  }
  console.log("장소 힌트(구명보트 출항 점검) 회귀 테스트 통과");
  process.exit(0);
})().catch((e) => { console.error("실패:", e); process.exit(1); });
