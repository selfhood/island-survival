"use strict";
// 탐험 시스템 — 난파선 · 새로운 동굴 · 숨겨진 유적 · 보물과 비밀 장소 · 무작위 사건
// 모든 확률·보상·단서·퍼즐 정답은 서버에서만 판정한다. (브라우저는 '어디를 눌렀는지'만 알려 준다.)
// 3D 화면의 위치는 섬 번호(시드)로 브라우저가 정하고, 서버는 장소 id(wreck, cave2, ruins, spring, cache)만 안다.
module.exports = function createExplore(A) {
  const st = () => A.state;
  const SITES = {
    wreck: { name: "난파선", icon: "🚢", hidden: false },
    cave2: { name: "속삭이는 동굴", icon: "🕳️", hidden: true },
    ruins: { name: "잊힌 유적", icon: "🏛️", hidden: true },
    spring: { name: "숨은 샘", icon: "💧", hidden: true },
    cache: { name: "보물 구덩이", icon: "✖️", hidden: true },
  };
  const GLYPH = { sun: "태양", wave: "파도", peak: "산봉우리" };
  const GLYPH_ICON = { sun: "☀️", wave: "🌊", peak: "⛰️" };
  const ORDINAL = ["첫 번째", "두 번째", "세 번째"];
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const alive = () => st() && st().alive && st().actionPoints > 0;

  // 유적 석판의 정답 순서 (섬 번호로 정해진다)
  function glyphOrder() {
    const seed = (st().island && st().island.seed) || 0;
    const r = A.seededRng(((seed ^ 0x51ed270b) >>> 0) || 7);
    const a = ["sun", "wave", "peak"];
    for (let i = 2; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const knownGlyph = (pos) => { const g = Object.keys(GLYPH).find((k) => A.hasFlag(`글리프:${pos}:${k}`)); return g || null; };
  function learnGlyph(pos) { // pos: 1~3
    const g = glyphOrder()[pos - 1];
    A.addFlag(`글리프:${pos}:${g}`);
    return g;
  }

  const found = (id) => {
    if (!SITES[id].hidden) return true;
    if (id === "cache") return A.hasItem("보물 지도") || A.hasFlag("완료:cache");
    return A.hasFlag(`발견:${id}`);
  };
  const done = (id) => A.hasFlag(`완료:${id}`);

  // 지도 조각은 모두 세 조각. 출처가 겹쳐도 세 조각을 넘기지 않는다.
  function giveMapPiece(tag) {
    if (A.hasFlag(`조각:${tag}`)) return false;
    const total = ["wreck", "cave2", "ruins", "event"].filter((t) => A.hasFlag(`조각:${t}`)).length;
    A.addFlag(`조각:${tag}`);
    if (total >= 3) { A.give("금화", 2); return false; }
    A.give("지도 조각", 1);
    return true;
  }

  function journal() {
    const lines = [];
    if (!A.hasFlag("발견:wreck")) lines.push(["🚢", "해변 가까운 해안에 난파선이 걸려 있다. 눌러서 살펴보자 — 성냥·칼·밧줄 같은 물건이 남아 있을지 모른다."]);
    if (A.hasFlag("단서:cave2")) lines.push(["📖", "선장의 일지: 산자락 바위벽의 덩굴 뒤에 동굴이 있다."]);
    if (A.hasFlag("단서:ruins")) lines.push(["🖼️", "동굴 벽화: 밀림 깊은 곳에 돌기둥의 유적이 있다."]);
    if (A.hasFlag("단서:spring")) lines.push(["✉️", "병 속 편지: 야자나무 아래 바위틈에 맑은 샘이 있다."]);
    const order = [1, 2, 3].map((p) => knownGlyph(p));
    if (order.some(Boolean)) lines.push(["🗿", `석판 순서 단서: ${order.map((g, i) => `${i + 1}번 ${g ? GLYPH_ICON[g] : "❔"}`).join(" · ")}`]);
    const pieces = A.countItem("지도 조각");
    if (pieces || A.hasItem("보물 지도")) lines.push(["🗺️", A.hasItem("보물 지도") ? "보물 지도를 완성했다. 지도에 ✖ 표시가 나타난다." : `지도 조각 ${pieces}/3 — 세 조각을 합치면 보물 지도가 된다.`]);
    return lines;
  }
  function publicState() {
    const s = {};
    for (const id of Object.keys(SITES)) s[id] = { found: found(id), done: done(id), seen: SITES[id].hidden ? found(id) : true };
    return { sites: s, journal: journal() };
  }

  // ───────────── 비밀 장소 발견 ─────────────
  const REVEAL_TEXT = {
    cave2: "바위벽을 덮은 덩굴 사이로 서늘한 바람이 새어 나온다. 덩굴을 걷어내자 어둠 속으로 이어지는 동굴 입구가 드러났다! (횃불이 있어야 들어갈 수 있을 것 같다.)",
    ruins: "무성한 수풀 너머로 이끼 낀 돌기둥들이 줄지어 서 있다. 누군가 오래전에 쌓아 올린 유적이다!",
    spring: "바위 틈에서 졸졸 물소리가 들린다. 이끼 낀 바위 아래 맑은 샘이 숨어 있었다!",
  };
  async function reveal(id) {
    if (!SITES[id] || found(id)) return false;
    A.addFlag(`발견:${id}`);
    await A.typeLine(REVEAL_TEXT[id], "find");
    A.sfx("good");
    A.bonusNote(3, `${SITES[id].name} 발견`);
    A.fxEvent("reveal", { id });
    A.state.sanity += 2;
    A.clamp();
    return true;
  }

  // 3D에서 숨은 장소 근처를 지나갈 때 브라우저가 알려 준다. 하루 두 번까지 굴린다.
  async function scout(id) {
    const S = st();
    const site = SITES[id];
    if (!site || !site.hidden || id === "cache" || found(id)) return;
    const n = [1, 2].find((i) => !A.hasFlag(`탐색:${id}:${S.day}:${i}`));
    if (!n) return;
    A.addFlag(`탐색:${id}:${S.day}:${n}`);
    let chance = 0.3 + (A.hasItem("나침반") ? 0.15 : 0) + (S.role === "explorer" ? 0.2 : 0) - (S.weather === "storm" ? 0.15 : 0);
    if (A.hasFlag(`단서:${id}`)) chance = 1;
    if (Math.random() < chance) await reveal(id);
    else if (n === 2 && Math.random() < 0.5) await A.typeLine("이 근처에 무언가 숨어 있는 듯한 기분이 든다. 조금 더 천천히 살펴보자.", "system");
  }

  // ───────────── 난파선 ─────────────
  const deckTries = () => [1, 2, 3].filter((i) => A.hasFlag(`난파선:갑판${i}`)).length;

  async function wreckDeck() {
    const S = st();
    A.addFlag(`난파선:갑판${deckTries() + 1}`);
    A.spendAction();
    await A.typeLine("기울어진 갑판 위를 조심스레 걷는다. 썩은 널판이 발밑에서 삐걱거린다.");
    if (Math.random() < 0.14) {
      await A.typeLine("우지직! 썩은 갑판이 꺼지며 다리가 빠졌다. 날카로운 나뭇조각에 긁힌다!", "danger");
      S.hp -= 8;
      S.sanity -= 2;
      if (Math.random() < 0.4) A.afflict("injury", 3);
      A.clamp();
      return;
    }
    const loot = [];
    if (!A.hasItem("판자") && Math.random() < 0.45) loot.push("판자");
    if (!A.hasItem("밧줄") && Math.random() < 0.4) loot.push("밧줄");
    if (!A.hasItem("돛천") && Math.random() < 0.3) loot.push("돛천");
    if (Math.random() < 0.5) loot.push("통조림");
    if (!loot.length) loot.push(pick(["나뭇가지", "덩굴", "통조림"]));
    await A.typeLine(loot.includes("돛천") ? "찢어진 돛 한 폭이 마스트에 얽혀 있다. 아직 쓸 만하다." : "갑판 구석의 무너진 상자 더미 속에서 쓸 만한 것이 보인다.", "find");
    for (const item of loot.slice(0, 2)) A.give(item, item === "나뭇가지" ? 2 : 1);
    S.hunger -= 1;
    S.thirst -= 1;
    A.clamp();
  }

  async function wreckCabin() {
    const S = st();
    A.spendAction();
    await A.typeLine("선미의 선장실 문은 뒤틀린 채 단단히 끼어 있다.");
    if (A.hasItem("칼") || A.hasItem("창")) {
      await A.typeLine("칼날을 문틈에 밀어 넣어 경첩을 쳐내자 문이 쿵 하고 넘어간다.");
    } else {
      await A.typeLine("어깨로 몇 번이고 들이받자 문이 부서지며 쓰러진다. 어깨가 얼얼하다.", "danger");
      S.hp -= 4;
    }
    A.addFlag("난파선:선실");
    await A.typeLine("선장실 안은 소금과 곰팡이 냄새로 가득하다. 책상 서랍에서 가죽 표지의 일지와 녹슨 열쇠, 접힌 해도 조각이 나온다.", "find");
    A.give("선장의 일지");
    A.give("녹슨 열쇠");
    if (giveMapPiece("wreck")) await A.typeLine("해도 조각에는 섬의 한쪽 구석과 ✖ 표시 일부가 그려져 있다. 나머지 조각이 더 있는 모양이다.", "find");
    await readJournal(true);
    A.bonusNote(4, "선장실 수색");
    A.clamp();
  }

  async function readJournal(first = false) {
    if (!first) await A.typeLine("낡은 일지를 다시 펼친다.");
    await A.typeLine("“…폭풍에 밀려 이 섬의 암초에 얹혔다. 선원들은 보물을 두고 갈라졌다. 나는 해도를 세 조각으로 찢어 각기 다른 곳에 숨겼다.”", "find");
    await A.typeLine("“산자락 바위벽, 덩굴 뒤의 동굴을 기억하라. 그리고 석판의 순서를 잊지 마라 — 처음은 반드시 ‘" + `${GLYPH[glyphOrder()[0]]}` + "’.”", "find");
    if (!A.hasFlag("단서:cave2")) A.addFlag("단서:cave2");
    if (!knownGlyph(1)) learnGlyph(1);
  }

  async function wreckHold() {
    const S = st();
    if (!A.isLowTide()) {
      await A.typeLine("화물칸으로 이어지는 계단이 바닷물에 잠겨 있다. 물이 빠지는 간조 때 다시 오자.", "system");
      return;
    }
    const hasTorch = A.hasItem("횃불");
    if (!hasTorch && !A.hasItem("성냥")) {
      await A.typeLine("화물칸은 칠흑같이 어둡다. 불을 밝힐 횃불이나 성냥이 있어야 한다.", "system");
      return;
    }
    A.spendAction();
    if (hasTorch) { A.removeN("횃불", 1); await A.typeLine("횃불에 불을 붙이고 젖은 계단을 내려간다. 일렁이는 불빛에 썩은 짐 상자들이 드러난다."); }
    else {
      await A.typeLine("성냥을 켜 들고 더듬더듬 내려간다. 불이 금세 손가락까지 타 들어온다!", "danger");
      S.hp -= 3;
    }
    A.addFlag("난파선:화물칸");
    if (Math.random() < 0.3) {
      await A.typeLine("어둠 속에서 쥐 떼가 찍찍거리며 쏟아져 나온다! 정신없이 쫓아내느라 진이 빠진다.", "danger");
      S.sanity -= 5;
      if (Math.random() < 0.15) A.afflict("fever", 3);
    }
    if (A.hasItem("녹슨 열쇠")) {
      await A.typeLine("선장 표식이 새겨진 쇠 상자를 찾았다. 녹슨 열쇠가 자물쇠에 맞는다. 딸깍!", "find");
    } else {
      await A.typeLine("쇠 상자가 단단히 잠겨 있다. 돌로 자물쇠를 내리쳐 겨우 부수느라 손을 다친다.", "danger");
      S.hp -= 2;
    }
    A.give("금화", 3 + Math.floor(Math.random() * 3));
    A.give("구급상자");
    A.give("통조림", 2);
    A.bonusNote(14, "난파선 보물상자");
    if (Math.random() < 0.2) {
      await A.typeLine("그때 선체가 신음하며 흔들린다. 밀물이 계단 위로 차오르기 시작한다! 허겁지겁 빠져나온다.", "danger");
      S.hp -= 5;
    }
    A.clamp();
  }

  async function sceneWreck() {
    const S = st();
    if (!A.hasFlag("발견:wreck")) {
      A.addFlag("발견:wreck");
      await A.typeLine("해안에 비스듬히 얹힌 거대한 범선의 잔해가 눈앞에 선다. 부러진 돛대가 바람에 삐걱거린다.");
      await A.typeLine("선체에는 이름이 희미하게 남아 있다. 이 배는 이 섬에 도착하기 전, 누군가의 목적지였을 것이다.", "find");
      A.bonusNote(3, "난파선 발견");
    } else {
      await A.typeLine("비스듬히 얹힌 난파선 앞에 다시 선다. 부러진 돛대가 삐걱거린다.");
    }
    A.setLeavable("wreck");
    try {
    for (;;) {
      if (!alive()) return;
      const opts = [], acts = [];
      if (A.salvageAvailable()) { opts.push(A.salvageLabel()); acts.push("salvage"); } // 예전 해변 메뉴의 ‘난파선 잔해를 뒤진다’
      const left = 3 - deckTries();
      if (left > 0) { opts.push(`갑판을 수색한다 (${left}회 남음)`); acts.push("deck"); }
      if (!A.hasFlag("난파선:선실")) { opts.push("선장실 문을 연다"); acts.push("cabin"); }
      if (!A.hasFlag("난파선:화물칸")) { opts.push(A.isLowTide() ? "화물칸으로 내려간다 (간조)" : "화물칸으로 내려간다 (만조 — 잠겨 있다)"); acts.push("hold"); }
      if (A.hasFlag("난파선:선실")) { opts.push("선장의 일지를 다시 읽는다"); acts.push("read"); }
      // '물러난다' 메뉴는 없다 — 난파선에서 멀리 걸어가면 화면이 알려 와서(leave) 이 메뉴가 닫힌다.
      const c = await A.choose("난파선에서… (멀리 걸어가면 메뉴가 닫혀요)", opts);
      const a = acts[c];
      if (c < 0 || !a) break;
      if (a === "salvage") { await A.salvage(); A.spendAction(); A.clamp(); }
      else if (a === "deck") await wreckDeck();
      else if (a === "cabin") await wreckCabin();
      else if (a === "hold") await wreckHold();
      else if (a === "read") await readJournal(false);
      A.updateHud();
      if (!S.alive) return;
    }
    } finally { A.setLeavable(null); }
    if (A.hasFlag("난파선:선실") && A.hasFlag("난파선:화물칸") && deckTries() >= 1 && !done("wreck")) { A.addFlag("완료:wreck"); A.bonusNote(6, "난파선 탐사 완료"); }
  }

  // ───────────── 속삭이는 동굴 ─────────────
  // 장면이 열려 있는 동안 화면이 '장소에서 멀어졌다'(leave)고 알리면 메뉴가 닫힌다. (‘물러난다’ 항목은 두지 않는다)
  async function withLeave(site, fn) {
    A.setLeavable(site);
    try { return await fn(); } finally { A.setLeavable(null); }
  }
  async function sceneCave2() { return withLeave("cave2", cave2Scene); }
  async function cave2Scene() {
    const S = st();
    if (!A.hasItem("횃불")) {
      await A.typeLine("동굴 입구에서 서늘한 바람이 불어 나온다. 안쪽은 한 치 앞도 보이지 않는다. 불을 밝힐 횃불이 필요하다. (나뭇가지 2개 + 덩굴 1개를 합치면 횃불이 된다)", "system");
      return;
    }
    if (!A.hasItem("성냥") && !A.hasFlag("오늘모닥불")) {
      await A.typeLine("횃불은 있지만 불을 붙일 방법이 없다. 성냥이 있거나 모닥불을 피워 둔 날에 다시 오자.", "system");
      return;
    }
    A.removeN("횃불", 1);
    A.spendAction();
    await A.typeLine("횃불에 불을 붙이고 동굴로 들어선다. 벽이 번들거리고, 어디선가 속삭이는 듯한 바람 소리가 따라온다.");
    if (Math.random() < 0.5) {
      await A.typeLine("천장에 매달려 있던 박쥐 떼가 불빛에 놀라 일제히 날아오른다! 머리를 감싸 쥐고 웅크린다.", "danger");
      S.sanity -= 4;
    }
    let steps = 3;
    const crystals = () => [1, 2, 3].filter((i) => A.hasFlag(`동굴2:수정${i}`)).length;
    for (;;) {
      if (!alive() || steps <= 0 || A.wasLeft()) break;
      const opts = [], acts = [];
      if (!A.hasFlag("동굴2:호수")) { opts.push("지하 호수로 내려간다"); acts.push("lake"); }
      if (crystals() < 3) { opts.push("빛나는 수정 방을 살핀다"); acts.push("crystal"); }
      if (!A.hasFlag("동굴2:벽화")) { opts.push("벽화가 새겨진 벽을 살핀다"); acts.push("mural"); }
      if (!A.hasFlag("동굴2:깊은곳")) { opts.push("더 깊은 통로로 들어간다"); acts.push("deep"); }
      if (!opts.length) { await A.typeLine("이 동굴에서 더 살필 곳은 없다.", "system"); break; }
      const c = await A.choose("동굴 깊은 곳에서… (멀리 걸어가면 메뉴가 닫혀요)", [...opts]);
      const a = acts[c];
      if (c < 0 || !a) break;
      steps -= 1;
      A.spendAction();
      if (a === "lake") {
        A.addFlag("동굴2:호수");
        await A.typeLine("아래쪽에 맑은 지하 호수가 고여 있다. 손으로 떠 마시니 차갑고 달다.", "find");
        S.thirst += 45;
        S.sanity += 3;
      } else if (a === "crystal") {
        const n = crystals() + 1;
        A.addFlag(`동굴2:수정${n}`);
        if (A.hasItem("칼") || A.hasItem("돌") || A.hasItem("창")) {
          await A.typeLine("벽에서 푸르게 빛나는 수정 덩어리를 돌로 조심스레 쳐서 떼어 냈다.", "find");
          A.give("수정", 1);
          A.bonusNote(5, "수정 채취");
        } else {
          await A.typeLine("수정을 맨손으로 떼어 내려다 손만 베인다. 단단한 돌이나 칼이 있어야 하겠다.", "danger");
          S.hp -= 2;
        }
      } else if (a === "mural") {
        A.addFlag("동굴2:벽화");
        await A.typeLine("벽에는 세 개의 표식이 순서대로 새겨져 있다. 해, 물결, 산 — 그리고 마지막 표식 아래에 선명한 손자국이 찍혀 있다.", "find");
        const last = learnGlyph(3);
        await A.typeLine(`“마지막은 ${GLYPH[last]}.” 그림 옆에 누군가 덧그린 문구가 보인다.`, "find");
        if (!A.hasFlag("단서:ruins")) A.addFlag("단서:ruins");
        await A.typeLine("벽화 한쪽에는 밀림 깊은 곳을 가리키는 화살표와 돌기둥 그림이 있다.", "find");
        if (giveMapPiece("cave2")) await A.typeLine("벽 틈에 끼워 둔 해도 조각을 찾았다!", "find");
        A.bonusNote(5, "동굴 벽화");
      } else if (a === "deep") {
        A.addFlag("동굴2:깊은곳");
        if (Math.random() < 0.45) {
          await A.typeLine("좁은 통로에서 발밑이 와르르 무너진다! 굴러 떨어지며 팔꿈치를 찧었다.", "danger");
          S.hp -= 6;
          if (Math.random() < 0.3) A.afflict("injury", 3);
        } else await A.typeLine("좁은 통로 끝에서 오래된 야영의 흔적을 발견했다. 먼저 이 섬에 온 누군가가 남긴 짐이다.", "find");
        if (S.hp > 0) { A.give("통조림", 1); if (!A.hasItem("나침반") && Math.random() < 0.5) A.give("나침반"); A.bonusNote(4, "동굴 깊은 곳"); }
      }
      A.clamp();
      A.updateHud();
      if (!S.alive) return;
      if (steps === 0) await A.typeLine("횃불이 점점 사그라든다. 어둠에 먹히기 전에 서둘러 입구로 돌아간다.", "system");
    }
    if (A.hasFlag("동굴2:벽화") && A.hasFlag("동굴2:호수") && crystals() >= 1 && !done("cave2")) { A.addFlag("완료:cave2"); A.bonusNote(6, "속삭이는 동굴 탐사 완료"); }
  }

  // ───────────── 숨겨진 유적 ─────────────
  async function sceneRuins() { return withLeave("ruins", ruinsScene); }
  async function ruinsScene() {
    const S = st();
    if (!A.hasFlag("유적:방문")) {
      A.addFlag("유적:방문");
      await A.typeLine("돌기둥이 원을 그리며 서 있고, 한가운데에 세 개의 석판이 놓인 제단이 있다. 모든 것이 이끼와 덩굴에 덮여 있다.");
      await A.typeLine("이곳은 오래전 사람들이 의식을 치르던 곳인 듯하다. 발걸음 소리가 이상하게 크게 울린다.", "find");
      A.bonusNote(3, "유적 첫 방문");
    } else await A.typeLine("이끼 낀 돌기둥 사이로 다시 들어선다. 제단의 석판 세 개가 조용히 기다리고 있다.");
    for (;;) {
      if (!alive() || A.wasLeft()) return;
      const opts = [], acts = [];
      if (!A.hasFlag("유적:비문")) { opts.push("기둥의 비문을 읽는다"); acts.push("inscription"); }
      if (!done("ruins")) {
        const tries = [1, 2].filter((i) => A.hasFlag(`유적:시도:${S.day}:${i}`)).length;
        opts.push(tries >= 2 ? "제단의 석판을 돌린다 (오늘은 잠겼다)" : "제단의 석판을 돌린다"); acts.push("altar");
      } else if (!A.hasFlag(`유적:휴식:${S.day}`)) { opts.push("고요한 유적에서 숨을 돌린다"); acts.push("rest"); }
      if (!opts.length) { await A.typeLine("오늘은 이 유적에서 더 할 일이 없다.", "system"); return; }
      const c = await A.choose("유적에서… (멀리 걸어가면 메뉴가 닫혀요)", opts);
      const a = acts[c];
      if (c < 0 || !a) return;
      if (a === "inscription") {
        A.spendAction();
        A.addFlag("유적:비문");
        const g = learnGlyph(2);
        await A.typeLine(`기둥 아래쪽의 비문을 이끼를 긁어 읽는다. “둘째는 ${GLYPH[g]}이 이어받는다.”`, "find");
        if (!A.hasFlag("단서:ruins")) A.addFlag("단서:ruins");
        A.bonusNote(3, "유적 비문");
      } else if (a === "altar") await ruinsAltar();
      else if (a === "rest") {
        A.spendAction();
        A.addFlag(`유적:휴식:${S.day}`);
        await A.typeLine("서늘하고 고요한 돌 그늘에서 눈을 붙인다. 이상하게도 마음이 가라앉는다.", "find");
        S.hp += 10;
        S.sanity += 10;
      }
      A.clamp();
      A.updateHud();
      if (!S.alive) return;
    }
  }

  async function ruinsAltar() {
    const S = st();
    const day = S.day;
    const tries = [1, 2].filter((i) => A.hasFlag(`유적:시도:${day}:${i}`)).length;
    if (tries >= 2) { await A.typeLine("석판이 굳게 잠겨 꿈쩍도 하지 않는다. 오늘은 더 건드리지 않는 편이 좋겠다.", "system"); return; }
    A.addFlag(`유적:시도:${day}:${tries + 1}`);
    A.spendAction();
    await A.typeLine("제단의 석판 세 개에는 각각 태양, 파도, 산봉우리가 새겨져 있다. 순서대로 돌리면 무언가 열릴 것 같다.");
    const order = glyphOrder();
    const known = [1, 2, 3].map(knownGlyph).filter(Boolean).length;
    if (known === 0) await A.typeLine("단서가 아직 없다. 감으로 돌려 볼 수밖에 없다.", "system");
    const labels = Object.keys(GLYPH).map((k) => `${GLYPH_ICON[k]} ${GLYPH[k]} 석판`);
    const keys = Object.keys(GLYPH);
    const used = [];
    for (let i = 0; i < 3; i++) {
      const avail = keys.filter((k) => !used.includes(k));
      const c = await A.choose(`${ORDINAL[i]}로 돌릴 석판은?`, avail.map((k) => `${GLYPH_ICON[k]} ${GLYPH[k]} 석판`));
      if (c < 0 || !avail[c]) { await A.typeLine("석판에서 손을 뗀다.", "system"); return; }
      used.push(avail[c]);
      if (avail[c] !== order[i]) {
        await A.typeLine("석판이 철컥 맞물리지 못하고 튕겨 나온다. 바닥이 흔들리며 기둥 틈에서 돌조각이 쏟아진다!", "danger");
        S.hp -= 6;
        S.sanity -= 3;
        A.clamp();
        return;
      }
      await A.typeLine(i < 2 ? "석판이 낮게 울리며 제자리에 맞물린다. 다음 석판이 희미하게 빛난다." : "마지막 석판이 맞물리자 제단 아래에서 오래 잠들어 있던 장치가 깨어난다!", "find");
    }
    A.addFlag("완료:ruins");
    await A.typeLine("제단이 천천히 갈라지며 작은 석실이 드러난다. 먼지 속에서 황금빛이 반짝인다.", "find");
    A.give("황금 태양상");
    A.give("금화", 2);
    if (giveMapPiece("ruins")) await A.typeLine("석실 벽의 홈에 마지막 해도 조각이 끼워져 있다!", "find");
    A.bonusNote(30, "유적의 비밀");
    A.sfx("good");
    S.sanity += 10;
    A.fxEvent("ruinsOpen", { id: "ruins" });
    A.clamp();
  }

  // ───────────── 숨은 샘 ─────────────
  async function sceneSpring() { return withLeave("spring", springScene); }
  async function springScene() {
    const S = st();
    if (!A.hasFlag("샘:방문")) { A.addFlag("샘:방문"); await A.typeLine("이끼 낀 바위 아래, 투명한 물이 고여 있다. 새소리가 유난히 맑다.", "find"); A.bonusNote(2, "숨은 샘"); }
    else await A.typeLine("숨은 샘의 맑은 물소리가 마음을 가라앉힌다.");
    for (;;) {
      if (!S.alive || A.wasLeft()) return;
      const opts = [], acts = [];
      if (!A.hasFlag(`샘:마심:${S.day}`)) { opts.push("샘물을 마신다"); acts.push("drink"); }
      if ((A.hasItem("빈 물병") || A.hasItem("유리병")) && [1, 2, 3].some((i) => !A.hasFlag(`샘:병:${S.day}:${i}`))) { opts.push("빈 병에 물을 채운다"); acts.push("fill"); }
      if (!A.hasFlag(`샘:휴식:${S.day}`) && S.actionPoints > 0) { opts.push("샘가에서 몸을 씻고 쉰다"); acts.push("rest"); }
      if (!opts.length) { await A.typeLine("오늘은 이 샘에서 더 할 일이 없다.", "system"); return; }
      const c = await A.choose("숨은 샘에서… (멀리 걸어가면 메뉴가 닫혀요)", opts);
      const a = acts[c];
      if (c < 0 || !a) return;
      if (a === "drink") {
        A.addFlag(`샘:마심:${S.day}`);
        await A.typeLine("차고 깨끗한 샘물을 배불리 마신다. 갈증이 말끔히 가신다.", "find");
        S.thirst += 55;
        S.hp += 3;
      } else if (a === "fill") {
        const i = [1, 2, 3].find((n) => !A.hasFlag(`샘:병:${S.day}:${n}`));
        A.addFlag(`샘:병:${S.day}:${i}`);
        if (A.hasItem("빈 물병")) { A.removeN("빈 물병", 1); A.give("물병(가득)", 1); }
        else { A.removeN("유리병", 1); A.give("유리병(물)", 1); }
      } else if (a === "rest") {
        A.addFlag(`샘:휴식:${S.day}`);
        A.spendAction();
        await A.typeLine("샘물로 얼굴과 팔의 소금기를 씻어 낸다. 오랜만에 개운하다.", "find");
        S.sanity += 8;
        S.hp += 4;
        if (S.status && S.status.stomach && Math.random() < 0.5) { delete S.status.stomach; await A.typeLine("맑은 물을 마시자 속이 한결 가라앉는다. 복통이 가셨다.", "find"); }
      }
      if (!done("spring")) A.addFlag("완료:spring");
      A.clamp();
      A.updateHud();
    }
  }

  // ───────────── 보물 ─────────────
  async function digCache() {
    const S = st();
    if (done("cache")) { await A.typeLine("이미 파낸 구덩이다. 빈 상자만 덩그러니 남아 있다.", "system"); return; }
    if (!A.hasItem("보물 지도")) { await A.typeLine("여기를 파 볼 이유가 없다. 해도에 ✖ 표시가 있어야 한다.", "system"); return; }
    const shovel = A.hasItem("삽");
    await A.typeLine(shovel ? "지도의 ✖ 표시와 지형이 꼭 들어맞는다. 삽을 꽂아 흙을 퍼낸다." : "지도의 ✖ 표시와 지형이 꼭 들어맞는다. 삽이 없어 맨손과 돌로 흙을 파헤친다.");
    A.spendAction(shovel ? 1 : 2);
    if (!shovel) { S.hp -= 1; S.hunger -= 3; S.thirst -= 3; }
    if (!alive() && S.actionPoints <= 0 && !S.alive) return;
    await A.typeLine("한참을 파자 ‘턱’ 하고 단단한 것이 걸린다. 쇠테를 두른 낡은 상자다!", "find");
    A.addFlag("완료:cache");
    if (A.hasItem("녹슨 열쇠")) await A.typeLine("녹슨 열쇠가 자물쇠에 딱 들어맞는다. 뚜껑이 삐걱 열린다.", "find");
    else { await A.typeLine("자물쇠를 돌로 내리쳐 부수는 동안 손가락을 찧는다.", "danger"); S.hp -= 2; }
    await A.typeLine("안에는 금화와 보석, 그리고 선장의 낡은 인장 반지가 들어 있다. 먼 옛날의 보물이다.", "find");
    A.give("금화", 6);
    A.give("보석", 2);
    A.give("선장의 반지");
    A.bonusNote(40, "선장의 보물");
    S.sanity += 12;
    A.sfx("good");
    A.fxEvent("treasure", { id: "cache" });
    A.clamp();
  }

  // ───────────── 아이템 사용 / 설명 ─────────────
  const NOTES = {
    횃불: "나뭇가지와 덩굴로 만든 횃불이다. 동굴이나 난파선 안쪽처럼 어두운 곳에 들어갈 때 쓴다. 불을 붙일 성냥이나 모닥불이 필요하다.",
    삽: "돌과 나뭇가지로 만든 거친 삽이다. 보물 구덩이를 팔 때 행동력이 덜 든다.",
    "지도 조각": "찢어진 해도 한 조각이다. 세 조각을 모아 합치면 보물 지도가 된다.",
    "녹슨 열쇠": "선장실에서 나온 녹슨 열쇠다. 쇠 상자 자물쇠에 맞을 것 같다.",
    금화: "오래된 금화다. 당장 쓸 곳은 없지만 이 섬에서 가치 있는 것을 찾았다는 증거다.",
    수정: "푸르게 은은히 빛나는 수정이다. 어둠 속에서 보면 숨을 쉬는 듯하다.",
    "황금 태양상": "유적 제단 아래 석실에서 나온 작은 황금 태양상이다. 손바닥 위에서 따뜻한 느낌이 든다.",
    보석: "붉은 보석이다. 손에 쥐면 묵직하다.",
    "선장의 반지": "선장의 인장이 새겨진 반지다. 이 섬에서 누군가 보물을 지켜 왔음을 알려 준다.",
  };
  async function useItem(item) {
    const S = st();
    if (item === "통조림") {
      A.removeN(item, 1);
      await A.typeLine("낡은 통조림을 따서 안의 내용물을 먹는다. 짭짤하지만 든든하다.");
      S.hunger += 34;
      S.sanity += 2;
      A.clamp();
      A.updateHud();
      return true;
    }
    if (item === "구급상자") {
      A.removeN(item, 1);
      await A.typeLine("구급상자의 붕대와 소독약으로 상처를 정성껏 처치한다.", "find");
      S.hp += 25;
      if (S.status) ["injury", "fever", "stomach"].forEach((k) => { if (S.status[k] && Math.random() < 0.7) delete S.status[k]; });
      A.clamp();
      A.updateHud();
      return true;
    }
    if (item === "선장의 일지") { await readJournal(false); return true; }
    if (item === "보물 지도") {
      await A.typeLine("완성된 보물 지도를 펼친다. 섬의 윤곽 위에 붉은 ✖ 표시가 선명하다. 섬 지도에도 그 자리가 표시된다. 그곳에 가서 땅을 파 보자.", "find");
      return true;
    }
    if (NOTES[item]) { await A.typeLine(NOTES[item], "system"); return true; }
    return false;
  }

  // 조합 결과에 따른 후처리
  function onCraft(out) { if (out === "보물 지도") A.addFlag("발견:cache"); }

  // ───────────── 무작위 사건 ─────────────
  const place = () => st().place;
  async function clue(id, text) {
    if (!SITES[id] || found(id)) return false;
    A.addFlag(`단서:${id}`);
    await A.typeLine(text, "find");
    return true;
  }
  const EVENTS = [
    {
      id: "bottle", w: 3, once: true, cond: () => ["beach", "reef"].includes(place()),
      async run() {
        await A.typeLine("파도가 해안으로 코르크 마개를 닫은 유리병 하나를 밀어 올린다. 안에 접힌 종이가 들어 있다.");
        const c = await A.choose("유리병을 어떻게 할까?", ["병을 열어 편지를 읽는다", "그냥 둔다"]);
        if (c !== 0) { await A.typeLine("병을 모래 위에 도로 세워 두고 돌아선다.", "system"); return; }
        await A.typeLine("젖어 번진 글씨가 겨우 읽힌다. “야자나무 아래 바위틈, 물소리를 따라가라. 맑은 물이 솟는다.”", "find");
        if (!A.hasItem("유리병") && !A.hasItem("빈 물병")) A.give("유리병");
        if (!found("spring")) A.addFlag("단서:spring");
        A.state.sanity += 4;
      },
    },
    {
      id: "footprints", w: 3, once: true, cond: () => ["jungle", "cave", "cliff"].includes(place()),
      async run() {
        await A.typeLine("젖은 흙 위에 낯선 발자국이 찍혀 있다. 맨발이 아니다. 신발 자국이다. 이 섬에 누군가 있었다는 뜻일까.");
        const c = await A.choose("발자국을 어떻게 할까?", ["조용히 따라간다", "모른 척 돌아선다"]);
        if (c !== 0) { A.state.sanity -= 2; await A.typeLine("괜히 마음이 불안해진다. 뒤를 자꾸 돌아보게 된다.", "system"); return; }
        A.spendAction();
        const r = Math.random();
        if (r < 0.5) {
          await A.typeLine("발자국은 덤불 속에서 끊긴다. 대신 무너진 천막과 오래된 야영 흔적이 있다.", "find");
          A.give("통조림");
          if (!A.hasItem("성냥") && Math.random() < 0.6) A.give("성냥");
          if (giveMapPiece("event")) await A.typeLine("낡은 천막 바닥에 접힌 해도 조각이 끼어 있다.", "find");
        } else if (r < 0.8) {
          await A.typeLine("발자국은 바위벽 앞에서 사라진다. 이상하게 덩굴이 한쪽으로만 꺾여 있다.", "find");
          if (!found("cave2")) await reveal("cave2");
          else await A.typeLine("누군가 이곳을 자주 드나든 모양이다.", "system");
        } else {
          await A.typeLine("발자국은 한참 가다 제자리를 맴돌고 있었다. 자신의 발자국이다. 길을 잃고 한참을 헤맨 것이다.", "danger");
          A.state.sanity -= 6;
          A.state.hunger -= 4;
        }
      },
    },
    {
      id: "crate", w: 3, cond: () => ["beach", "reef"].includes(place()) && (A.state.weather === "storm" || A.state.weather === "cloud"),
      async run() {
        await A.typeLine("폭풍이 밀어 올린 나무 상자가 모래톱에 박혀 있다. 소금기에 절었지만 아직 단단하다.");
        const c = await A.choose("나무 상자를 어떻게 할까?", ["뚜껑을 비집어 연다", "건드리지 않는다"]);
        if (c !== 0) return;
        if (Math.random() < 0.2) { await A.typeLine("뚜껑을 비집다 날카로운 못에 손을 찔렸다!", "danger"); A.state.hp -= 3; return; }
        const loot = [];
        if (!A.hasItem("밧줄")) loot.push("밧줄");
        if (!A.hasItem("판자")) loot.push("판자");
        loot.push("통조림");
        if (Math.random() < 0.3) loot.push("구급상자");
        await A.typeLine("상자 속은 마른 짚에 싸인 물건들로 가득하다.", "find");
        for (const it of loot.slice(0, 2)) A.give(it);
      },
    },
    {
      id: "rockfall", w: 2, cond: () => ["cliff", "cave"].includes(place()),
      async run() {
        await A.typeLine("산이 낮게 울리더니 바위벽에서 돌덩이들이 굴러 떨어진다!", "danger");
        const c = await A.choose("어떻게 할까?", ["몸을 던져 피한다", "바위벽을 올려다보며 버틴다"]);
        if (c === 0) { await A.typeLine("옆으로 구르며 간신히 피했다. 무릎이 까졌다.", "system"); A.state.hp -= 2; }
        else { await A.typeLine("파편이 어깨를 때린다! 뼈가 울린다.", "danger"); A.state.hp -= 7; if (Math.random() < 0.3) A.afflict("injury", 3); }
        if (A.state.hp > 0 && !found("cave2")) await reveal("cave2");
        else if (A.state.hp > 0) await A.typeLine("먼지가 가라앉자 바위벽 한쪽이 새로 드러나 있다. 별것은 없다.", "system");
      },
    },
    {
      id: "snake", w: 2, cond: () => place() === "jungle",
      async run() {
        await A.typeLine("발치 풀숲에서 비늘 구르는 소리가 난다. 알록달록한 뱀이 머리를 쳐들고 있다.", "danger");
        const armed = A.hasItem("창") || A.hasItem("칼");
        const opts = ["숨을 죽이고 천천히 물러난다", armed ? "무기를 들고 맞선다" : "돌을 던져 쫓는다"];
        const c = await A.choose("뱀이 노려본다…", opts);
        if (c === 0) {
          if (Math.random() < 0.7) await A.typeLine("한 걸음, 두 걸음. 뱀이 풀숲 속으로 스르륵 사라진다.", "system");
          else { await A.typeLine("뱀이 순식간에 발목을 문다! 독이 퍼지며 다리가 화끈거린다.", "danger"); A.state.hp -= 6; A.afflict("fever", 3); }
        } else if (Math.random() < (armed ? 0.75 : 0.45)) {
          await A.typeLine("빠르게 후려치자 뱀이 몸을 뒤틀며 도망친다. 가슴이 두근거리지만 해냈다.", "find");
          A.state.sanity += 3;
          A.bonusNote(3, "뱀을 물리침");
        } else { await A.typeLine("빗나갔다! 뱀이 팔뚝을 스친다.", "danger"); A.state.hp -= 5; A.afflict("injury", 3); }
      },
    },
    {
      id: "ship", w: 2, once: true, cond: () => ["beach", "cliff", "reef"].includes(place()) && A.state.weather === "clear",
      async run() {
        await A.typeLine("수평선에 작은 점이 보인다. 배다! 연기가 가늘게 피어오른다.", "find");
        const c = await A.choose("배를 발견했다!", ["불을 피우고 연기로 신호한다", "소리치며 손을 흔든다", "지켜보기만 한다"]);
        const fire = A.hasFlag("오늘모닥불");
        if (c === 0) {
          if (!fire && !(A.hasItem("성냥") && A.countItem("나뭇가지") >= 3)) { await A.typeLine("불을 피울 재료가 모자라 연기를 낼 수 없다. 배는 점점 작아진다.", "danger"); A.state.sanity -= 6; return; }
          if (!fire) A.removeN("나뭇가지", 3);
          await A.typeLine("젖은 잎을 불에 얹어 굵은 연기를 올린다. 배가 방향을 틀…지는 않지만, 잠시 멈칫한 듯하다.", "find");
          A.state.sanity += 8;
          A.bonusNote(8, "배를 향해 신호");
        } else if (c === 1) { await A.typeLine("목이 쉴 때까지 소리쳤지만 바람이 소리를 삼킨다. 배는 점이 되어 사라진다.", "danger"); A.state.sanity -= 5; A.state.thirst -= 4; }
        else { await A.typeLine("가슴을 졸이며 배가 사라질 때까지 지켜본다. 이 바다에도 사람이 다닌다는 사실이 위안이 된다.", "system"); A.state.sanity += 2; }
      },
    },
    {
      id: "herbs", w: 2, cond: () => place() === "jungle",
      async run() {
        await A.typeLine("젖은 그늘 속에 향이 짙은 잎과 보랏빛 꽃이 모여 자란다. 약초처럼 보인다.");
        const c = await A.choose("약초를 어떻게 할까?", ["잎을 씹어 삼킨다", "상처에 짓찧어 바른다", "그냥 둔다"]);
        if (c === 2) return;
        if (Math.random() < 0.6) {
          await A.typeLine(c === 0 ? "쌉싸름한 즙이 입안에 퍼지고 몸이 한결 가벼워진다." : "시원한 즙이 상처에 스며든다. 통증이 가라앉는다.", "find");
          A.state.hp += 12;
          if (A.state.status && Math.random() < 0.5) { for (const k of ["injury", "stomach"]) delete A.state.status[k]; }
        } else { await A.typeLine("속이 뒤틀린다. 독초였던 모양이다.", "danger"); A.afflict("stomach", 2); A.state.hp -= 4; }
      },
    },
    {
      id: "glint", w: 3, cond: () => true,
      async run() {
        await A.typeLine("모래와 풀 사이에서 무언가 햇빛을 받아 반짝인다.");
        if (Math.random() < 0.6) { await A.typeLine("흙을 털어내자 낡은 금화 한 닢이 나온다. 이 섬을 지나간 누군가의 흔적이다.", "find"); A.give("금화", 1); A.bonusNote(2, "금화"); }
        else { await A.typeLine("집어 들다 깨진 유리 조각에 손가락을 베였다.", "danger"); A.state.hp -= 1; }
      },
    },
    {
      id: "tremor", w: 1, once: true, cond: () => A.state.day >= 2 && ["cave2", "ruins", "spring"].some((s) => !found(s)),
      async run() {
        await A.typeLine("땅이 낮게 떨린다. 새 떼가 일제히 날아오르고 멀리서 돌 구르는 소리가 들린다. 곧 잠잠해진다.", "danger");
        A.state.sanity -= 3;
        const next = ["ruins", "cave2", "spring"].find((s) => !found(s));
        await A.typeLine("진동이 가라앉자 어딘가의 수풀이 갈라지며 숨은 곳이 드러난 듯하다.", "find");
        await reveal(next);
      },
    },
    {
      id: "birds", w: 2, once: true, cond: () => ["jungle", "beach"].includes(place()) && !found("spring"),
      async run() {
        await A.typeLine("새 떼가 이상하게 한 방향으로만 날아간다. 목마른 짐승들도 같은 쪽으로 발걸음을 옮긴다.");
        const c = await A.choose("새 떼를 따라갈까?", ["새 떼를 따라 걷는다", "신경 쓰지 않는다"]);
        if (c !== 0) return;
        A.spendAction();
        await clue("spring", "새들이 모여 있는 바위틈에서 맑은 물 냄새가 난다. 그 부근을 천천히 살펴보면 샘을 찾을 수 있을 것 같다.");
        A.state.sanity += 2;
      },
    },
    {
      id: "fog", w: 2, cond: () => A.state.weather !== "storm",
      async run() {
        await A.typeLine("짙은 안개가 밀려와 몇 걸음 앞도 보이지 않는다.");
        const c = await A.choose("안개 속에서…", A.hasItem("나침반") ? ["나침반을 믿고 헤쳐 나간다", "안개가 걷힐 때까지 기다린다"] : ["감을 믿고 나아간다", "안개가 걷힐 때까지 기다린다"]);
        if (c === 0 && A.hasItem("나침반")) await A.typeLine("나침반 바늘이 흔들림 없이 북쪽을 가리킨다. 안개를 헤치고 무사히 길을 찾는다.", "find");
        else if (c === 0) { await A.typeLine("방향을 잃고 한참 같은 자리를 돈다. 다리가 풀린다.", "danger"); A.state.hunger -= 4; A.state.sanity -= 3; }
        else { await A.typeLine("젖은 바위에 앉아 안개가 걷히기를 기다린다. 시간이 속절없이 흐른다.", "system"); A.spendAction(); }
      },
    },
    {
      id: "camp", w: 1, once: true, cond: () => ["jungle", "cliff", "cave"].includes(place()) && A.state.day >= 3,
      async run() {
        await A.typeLine("무너진 나뭇가지 틈에 천으로 덮인 작은 돌무더기가 있다. 누군가 오래전 쌓아 둔 표식 같다.");
        const c = await A.choose("돌무더기를 어떻게 할까?", ["돌을 치워 안을 살펴본다", "그대로 둔다"]);
        if (c !== 0) return;
        await A.typeLine("돌을 치우자 기름천에 싼 작은 꾸러미가 나온다.", "find");
        A.give("통조림");
        if (giveMapPiece("event")) await A.typeLine("꾸러미 속에는 찢어진 해도 한 조각이 들어 있다.", "find");
        if (!A.hasItem("나침반")) A.give("나침반");
      },
    },
  ];

  async function maybeEvent(trigger) {
    const S = st();
    if (!S || !S.alive || S.phase !== "day" || S.actionPoints <= 0) return;
    const todayCount = [1, 2, 3].filter((i) => A.hasFlag(`사건:${S.day}:${i}`)).length;
    if (todayCount >= 2) return;
    const chance = trigger === "dawn" ? 0.2 : trigger === "site" ? 0.12 : 0.06;
    if (Math.random() >= chance) return;
    const ok = EVENTS.filter((e) => (!e.once || !A.hasFlag(`사건완료:${e.id}`)) && !A.hasFlag(`사건최근:${e.id}:${S.day}`) && e.cond());
    if (!ok.length) return;
    let r = Math.random() * ok.reduce((s, e) => s + e.w, 0);
    let ev = ok[0];
    for (const e of ok) { r -= e.w; if (r <= 0) { ev = e; break; } }
    A.addFlag(`사건:${S.day}:${todayCount + 1}`);
    A.addFlag(`사건최근:${ev.id}:${S.day}`);
    if (ev.once) A.addFlag(`사건완료:${ev.id}`);
    A.sfx("click");
    await A.typeLine("— 뜻밖의 일 —", "daypart");
    await ev.run();
    A.clamp();
    A.updateHud();
  }

  // 사건을 이름으로 직접 실행 (시험·디버그용)
  async function runEvent(id) { const ev = EVENTS.find((e) => e.id === id); if (ev) await ev.run(); }

  // 하루 단위로만 의미 있는 표식은 밤이 지나면 지운다
  function pruneFlags() {
    const S = st();
    const daily = ["탐색:", "샘:마심:", "샘:병:", "샘:휴식:", "유적:시도:", "유적:휴식:", "사건:", "사건최근:"];
    S.flags = S.flags.filter((f) => !daily.some((d) => f.startsWith(d)));
  }

  return { SITES, publicState, scout, sceneWreck, sceneCave2, sceneRuins, sceneSpring, digCache, useItem, onCraft, maybeEvent, runEvent, found, reveal, glyphOrder, pruneFlags, EVENTS };
};
