"use strict";
// 하루 행동력이 늘어도(예전 4~5 → 6~7) 하루에 쓰는 허기·수분의 총량은 예전과 같아야 한다.
process.env.ISLAND_TEST = "1";
const assert = require("assert");
const createGame = require("./game-core");
function memStore() {
  let saves = [null, null, null], records = [];
  return { readSaves: () => saves.slice(), writeSaves: (s) => { saves = s; }, readRecords: () => records.map((r) => ({ ...r })), writeRecords: (a) => { records = a; }, getName: () => "", setName() {} };
}
const DIFF = { easy: 0.75, normal: 1, hard: 1.3 };
(async () => {
  let ran = 0, skipped = [];
  const roles = [["explorer", 7, 5, 1.1], ["survivalist", 6, 4, 0.85], ["fisher", 6, 4, 1], ["sailor", 6, 4, 1]];
  for (const [role, newBase, oldBase, roleF] of roles) for (const diff of ["easy", "normal", "hard"]) {
    let waiter = null, lastState = null;
    const game = createGame((ev) => {
      if (ev.t === "error") throw new Error("서버 오류");
      if (ev.t === "state") lastState = ev.s;
      if (ev.t === "setup") setImmediate(() => game.handle({ type: "start", name: "t", diff, role, seed: 5 }));
      if (ev.t === "choices") { if (ev.placeMenu) { if (waiter) { const w = waiter; waiter = null; setImmediate(w); } } else setImmediate(() => game.handle({ type: "choose", index: ev.options.length - 1 })); }
    }, memStore());
    const p = new Promise((r) => { waiter = r; });
    game.handle({ type: "new" });
    await p;
    const S = game._state();
    if (S.role !== role) { skipped.push(`${role}/${diff}`); game.dispose(); continue; }
    ran++; // 이 판에서 고를 수 없는 직업이면 건너뛴다
    assert.ok(lastState && lastState.apMax === newBase && lastState.ap <= lastState.apMax && lastState.ap >= 0, `상태에 하루 최대 행동력(apMax)이 실려 온다: ap=${lastState && lastState.ap} apMax=${lastState && lastState.apMax}`);
    assert.strictEqual(game._base(), newBase, `${role}: 하루 행동력 ${game._base()} (기대 ${newBase})`);
    assert.ok(S.actionPoints <= newBase && S.actionPoints >= newBase - 2, "시작 행동력은 하루 행동력(시작 사건으로 조금 줄 수 있음) 범위");
    S.actionPoints = newBase; S.apAcc = 0; // 아침 상태로 맞춰 놓고 하루치를 모두 쓴다
    S.hunger = 100; S.thirst = 100; S.hp = 100; S.sanity = 100;
    const f = DIFF[diff] * (role === "survivalist" ? 0.85 : 1) * (role === "explorer" ? 1.1 : 1);
    for (let i = 0; i < newBase; i++) game._spend(1);
    const oldHungerPerDay = oldBase * Math.round(1.2 * f), oldThirstPerDay = oldBase * Math.round(2 * f);
    assert.strictEqual(100 - S.hunger, oldHungerPerDay, `${role}/${diff}: 하루 허기 소모 ${100 - S.hunger} (예전 ${oldHungerPerDay})`);
    assert.strictEqual(100 - S.thirst, oldThirstPerDay, `${role}/${diff}: 하루 수분 소모 ${100 - S.thirst} (예전 ${oldThirstPerDay})`);
    assert.strictEqual(S.actionPoints, 0);
    game.dispose();
  }
  assert.ok(ran >= 6, `검사한 조합이 너무 적다 (${ran})`);
  console.log(`OK 하루 행동력 +2, 하루 허기·수분 소모 총량은 예전과 동일 (${ran}개 조합 검사${skipped.length ? ", 잠긴 직업 건너뜀: " + [...new Set(skipped.map((x) => x.split("/")[0]))].join(",") : ""})`);
  process.exit(0);
})().catch((e) => { console.error("실패:", e); process.exit(1); });
