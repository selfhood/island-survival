// 진입점: 서버 이벤트(SSE)를 받아 UI(HUD·로그·선택지)와 3D 월드에 반영한다.
// 게임 규칙·확률·시나리오는 서버(game-core.js)에만 있고, 이 파일은 화면 표시와 입력 전달만 한다.
import { createGame3D } from "./game3d.js";
import { sfx, setMuted, isMuted } from "./audio.js";
import { heightAt, PLACES, LINKS } from "./world.js";

(() => {
  "use strict";
  const PLACE_LABEL = {
    beach: "해변",
    jungle: "밀림",
    reef: "암초",
    cave: "동굴",
    cliff: "절벽",
  };

  // 섬 지도 — 장소 좌표(SVG 기준)와 연결 길
  const MAP_NODES = {
    beach: { x: 150, y: 192 },
    jungle: { x: 150, y: 120 },
    reef: { x: 242, y: 170 },
    cave: { x: 66, y: 112 },
    cliff: { x: 150, y: 52 },
  };
  const SPEEDS = [{ n: "느림", d: 28 }, { n: "보통", d: 14 }, { n: "빠름", d: 5 }];

  // 장소·시간·날씨에 따라 장면 일러스트(SVG)를 그린다
  // ================= 클라이언트: 화면 그리기와 입력 전달만 담당한다 =================
  const $ = (id) => document.getElementById(id);
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = $("log");
  const choicesBox = $("choices");
  const VIEW_LABEL = { third: "3인칭", top: "탑뷰", first: "1인칭" };
  const game = createGame3D($("game3d"), {
    travel: (place) => sendMove(place), // E 키 / 빛기둥 클릭
    arrive: (place) => sendMove(place), // 장소 안에서 멈춰 섰을 때
    onZone: (z) => { zoneNow = z; renderChoices(); refreshMap(); },
    onFrame: (pos) => updateMapPlayer(pos),
    onHint: (place) => { placeHintText = place ? `E 키 또는 클릭 — ${PLACE_LABEL[place]}(으)로 이동` : ""; renderHint(); },
    onThingHint: (th) => { const t = th ? tipFor(th)[0] : ""; thingHintText = th ? `E 키 — ${t}` : ""; renderHint(); },
    isBusy: () => !!(drag && drag.active),
    onThing: (th, approachFn) => onThing(th, approachFn),
    onScout: (id) => { if (!canAct()) return false; return sendAct({ kind: "scout", id }); },
    onTip: (th, x, y) => showTip(th, x, y),
    onPlacement: (k) => onPlacement(k),
    onPlacementState: (pl) => onPlacementState(pl),
    onIsland: (seed) => onIsland(seed),
    build: (spec) => doBuild(spec),
    toast: (m) => showToast(m),
    onView: (mode) => { $("btn-view").textContent = `시점: ${VIEW_LABEL[mode]} (V)`; },
  });

  let speedIdx = 1;
  let typing = false;
  let skip = false;
  let awaiting = false;
  let selectionInProgress = false;
  let menu = null; // 서버가 답을 기다리는 선택지 (placeMenu가 있으면 그 장소 안에서만 보인다)
  let zoneNow = null; // 3D 화면에서 사용자가 실제로 들어와 있는 장소
  let curPlace = null, prevPlace = null, arrived = true; // 서버 기준 현재 장소 · 바로 전 장소 · 현재 장소에 실제로 도착했는지(3D)
  let travel = [];
  let last = null;
  let prev = null;
  let artKey = "";
  let slotMode = "load";
  let exitAfterSave = false;
  let pinned = true;

  function makePid() {
    try {
      let p = localStorage.getItem("island-pid");
      if (!p) {
        p = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
        localStorage.setItem("island-pid", p);
      }
      return p;
    } catch {
      return "anon" + Math.random().toString(16).slice(2).padEnd(20, "0");
    }
  }
  const pid = makePid();

  function send(msg) {
    fetch(`/api/msg?pid=${pid}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(msg) }).catch(() => {});
  }

  function mk(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // 판자는 이모지 대신 갈색 목재 SVG로 그려 아이콘 색을 명확하게 표현한다.
  function makePlankIcon() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 32 24");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("plank-icon-svg");
    const add = (tag, attrs) => {
      const el = document.createElementNS(ns, tag);
      for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
      svg.appendChild(el);
    };
    add("path", { d: "M4 6.5 25 3.5 29 7.5 8 11.5Z", fill: "#c58a4b", stroke: "#6d3f20", "stroke-width": "1.2", "stroke-linejoin": "round" });
    add("path", { d: "M8 11.5 29 7.5 29 16.5 8 20.5Z", fill: "#8f542b", stroke: "#5b351c", "stroke-width": "1.2", "stroke-linejoin": "round" });
    add("path", { d: "M4 6.5 8 11.5 8 20.5 4 15.5Z", fill: "#a76a37", stroke: "#5b351c", "stroke-width": "1.2", "stroke-linejoin": "round" });
    add("path", { d: "M10 13.5 25 10.5 M10 17 19 15.3 M8.5 8.5 22.5 6.5", fill: "none", stroke: "#d7a064", "stroke-width": "1", "stroke-linecap": "round", opacity: ".9" });
    return svg;
  }

  function appendItemIcon(parent, itemName, fallbackIcon) {
    if (itemName === "판자") parent.appendChild(makePlankIcon());
    else parent.appendChild(document.createTextNode(fallbackIcon || "▫️"));
  }

  // ---------- 서버 이벤트 수신 (순서대로 하나씩 재생) ----------
  const queue = [];
  let pumping = false;
  let lastId = 0;

  function connect() {
    const es = new EventSource(`/api/stream?pid=${pid}&since=${lastId}`);
    es.onmessage = (e) => {
      const ev = JSON.parse(e.data);
      if (ev.id <= lastId) return;
      lastId = ev.id;
      queue.push(ev);
      pump();
    };
  }
  async function pump() {
    if (pumping) return;
    pumping = true;
    while (queue.length) {
      try {
        await handle(queue.shift());
      } catch (err) {
        console.error(err);
      }
    }
    pumping = false;
  }

  async function handle(ev) {
    switch (ev.t) {
      case "screen": showScreen(ev.name); break;
      case "clear": game.resetPlace(); log.textContent = ""; pinned = true; prev = null; artKey = ""; clearChoices(); break;
      case "line": await addLine(ev); break;
      case "banner": log.appendChild(mk("p", "banner", ev.text)); scrollEnd(); break;
      case "state": applyState(ev.s, !!ev.r); break;
      case "choices": showChoices(ev); break;
      case "askName": askName(ev); break;
      case "setup": showSetup(ev); break;
      case "ending": renderEnding(ev); break;
      case "saves": renderSlots(ev.slots); break;
      case "gallery": renderGallery(ev); break;
      case "sfx": if (!ev.r) sfx(ev.kind); break;
      case "error": await addLine({ text: ev.message, kind: "danger" }); break;
      case "notice": showToast(ev.message); break;
      case "download": downloadFile(ev.filename, ev.data); break;
      case "fx": if (!ev.r) handleFx(ev); break;
    }
  }

  function showScreen(name) {
    for (const n of ["title", "play", "ending"]) $("screen-" + n).classList.toggle("active", n === name);
    if (name === "title") {
      for (const id of ["exit-modal", "save-modal"]) {
        const dlg = $(id);
        if (dlg.open) dlg.close();
      }
      exitAfterSave = false;
    }
    game.setScreen(name);
  }

  let toastTimer = null;
  function showToast(message) {
    const toast = $("toast");
    if (!toast) return;
    toast.textContent = message || "";
    toast.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("on"), 3000);
  }

  // ---------- 로그 ----------
  function scrollEnd() {
    log.scrollTop = log.scrollHeight;
    requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
  }
  log.addEventListener("scroll", () => { pinned = log.scrollHeight - log.scrollTop - log.clientHeight < 48; });
  if (window.ResizeObserver) new ResizeObserver(() => { if (pinned) log.scrollTop = log.scrollHeight; }).observe(log);

  async function addLine(ev) {
    const p = mk("p", ev.kind || "");
    log.appendChild(p);
    if (!ev.typed || ev.r || actBusy) { p.textContent = ev.text; scrollEnd(); return; } // 직접 행동의 결과 문구는 바로 보여 준다
    typing = true;
    skip = false;
    const delay = (ev.kind || "").includes("final") ? 70 : SPEEDS[speedIdx].d;
    for (const ch of ev.text) {
      p.textContent += ch;
      log.scrollTop = log.scrollHeight;
      if (!skip) await sleep(delay);
    }
    typing = false;
  }
  log.addEventListener("click", () => { if (typing) skip = true; });

  // ---------- 상태 표시 ----------
  function applyState(s, replay) {
    last = s;
    if (s.place !== curPlace) { // 장소가 바뀌면 바로 전 장소를 기억해 둔다 (이동 안내 문구에 쓴다)
      prevPlace = replay ? null : curPlace;
      curPlace = s.place;
      arrived = prevPlace === null;
    }
    $("stat-day").textContent = s.day;
    renderPhase(s);
    for (const k of ["hp", "hunger", "thirst", "sanity"]) {
      $("stat-" + k).textContent = s[k];
      const bar = $("bar-" + k);
      bar.style.width = s[k] + "%";
      bar.classList.toggle("low", s[k] < 30);
    }
    $("place-name").textContent = s.placeText;

    const goals = $("goal-list");
    goals.textContent = "";
    s.goals.forEach(([t, d]) => {
      // 과제 문구의 연속 공백·앞뒤 공백을 정규화해 화면에 불필요한 공백이 나타나지 않게 한다.
      const goalText = String(t).replace(/\s+/g, " ").trim();
      const raftMatch = /^뗏목 재료 모으기 (\d+)\/4$/.exec(goalText);
      const li = mk("li", [d ? "done" : "", raftMatch ? "raft-goal" : ""].filter(Boolean).join(" "));
      if (!raftMatch) {
        li.textContent = goalText;
      } else {
        li.appendChild(mk("span", "raft-goal-label", goalText));
        const parts = mk("span", "raft-part-icons");
        parts.setAttribute("role", "img");
        parts.setAttribute("aria-label", "뗏목 재료 보유 현황");
        RAFt_PARTS_UI.forEach(({ name, icon }) => {
          const owned = s.inventory.includes(name);
          const itemIcon = mk("span", `raft-part-icon ${owned ? "acquired" : "missing"}`);
          appendItemIcon(itemIcon, name, icon);
          itemIcon.title = owned ? `${name} 보유` : `${name} 미확보`;
          itemIcon.setAttribute("aria-label", itemIcon.title);
          parts.appendChild(itemIcon);
        });
        li.appendChild(parts);
      }
      goals.appendChild(li);
    });

    const inv = $("inventory-list");
    inv.textContent = "";
    if (!s.inventory.length) inv.appendChild(mk("li", "empty", "(없음)"));
    const counts = new Map();
    s.inventory.forEach((it) => counts.set(it, (counts.get(it) || 0) + 1));
    counts.forEach((n, it) => {
      const li = mk("li", "inventory-entry");
      const btn = mk("button", "inventory-item-button");
      const iconEl = mk("span", "inventory-item-icon");
      appendItemIcon(iconEl, it, ITEM_ICON[it] || "▫️");
      btn.appendChild(iconEl);
      btn.appendChild(document.createTextNode(` ${it}${n > 1 ? " ×" + n : ""}`));
      btn.type = "button";
      btn.dataset.item = it;
      btn.title = "누르면 사용 · 끌어서 땅/모닥불/물통/동물에 놓기 · 다른 소지품 위에 놓아 합치기";
      btn.classList.toggle("ready", inventoryClickAllowed());
      btn.addEventListener("pointerdown", (e) => beginItemDrag(e, it));
      btn.addEventListener("click", (e) => { if (e.detail === 0) clickInventoryItem(it); }); // 키보드(Enter/Space)용. 마우스·터치는 pointerup에서 처리
      btn.addEventListener("dragstart", (e) => e.preventDefault());
      li.appendChild(btn);
      inv.appendChild(li);
    });

    pruneBench();
    renderRecipes();
    renderPets();
    renderBuild();
    renderExplore();
    renderMapSites();
    if (s.island) $("island-seed").textContent = s.island.seed ? String(s.island.seed) : "기본";
    const st = $("status-list");
    st.textContent = "";
    if (!s.status.length) st.appendChild(mk("span", "chip ok", "이상 없음"));
    s.status.forEach((x) => st.appendChild(mk("span", "chip " + x.k, `${x.icon} ${x.name}`)));

    const sc = s.score.toLocaleString("ko-KR");
    const scEl = $("stat-score");
    if (scEl.textContent !== sc) {
      scEl.textContent = sc;
      scEl.classList.remove("bump");
      void scEl.offsetWidth;
      scEl.classList.add("bump");
    }

    $("map-panel").classList.toggle("night", s.phase === "night");
    $("map-panel").classList.toggle("tide-high", s.phase === "day" && !s.low);
    refreshMap();

    game.applyState(s, replay); // 3D 월드 갱신 (낮/밤·날씨·물때·모닥불·멧돼지·플레이어 위치)
    $("danger-vignette").classList.toggle("on", !!s.fx.boar);

    if (prev && !replay) {
      const hpD = s.hp - prev.hp;
      const gain = Math.max(s.hunger - prev.hunger, s.thirst - prev.thirst, s.sanity - prev.sanity);
      for (const k of ["hp", "hunger", "thirst", "sanity"]) {
        const d = s[k] - prev[k];
        if (!d) continue;
        const f = mk("span", "float " + (d > 0 ? "up" : "down"), (d > 0 ? "+" : "") + d);
        $("bar-" + k).closest(".bar").appendChild(f);
        setTimeout(() => f.remove(), 1000);
        if (k === "hp" && d <= -8) {
          const sp = document.querySelector(".story-panel");
          sp.classList.remove("shake");
          void sp.offsetWidth;
          sp.classList.add("shake");
        }
      }
      if (hpD <= -4) {
        sfx("hurt");
        hurtFlash();
      }
      else if (hpD >= 6 || gain >= 12) sfx("good");
    }
    prev = { hp: s.hp, hunger: s.hunger, thirst: s.thirst, sanity: s.sanity };
  }

  // ---------- 지도 ----------
  // 지도의 장소를 누르면 3D 화면의 사용자가 그곳까지 걸어간다. 지도 위 내 위치는 3D 위치를 그대로 따라간다.
  document.querySelectorAll("#island-map .node").forEach((g) => {
    const hit = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    hit.setAttribute("r", "30");
    hit.setAttribute("fill", "transparent");
    g.prepend(hit);
    g.addEventListener("click", () => mapGo(g.dataset.key));
  });

  const isFound = (k) => !last || k === last.place || (k === "cave" ? last.found.cave : k === "cliff" ? last.found.cliff : true);
  // 3D 월드 좌표(x, z) → 지도(SVG) 좌표. 장소 다섯 곳의 배치에 맞춰 잡은 비례값이다.
  function updateMapPlayer(pos) {
    const x = Math.min(248, Math.max(12, MAP_C + pos.x * MAP_SCALE));
    const y = Math.min(248, Math.max(18, MAP_C + pos.z * MAP_SCALE));
    $("map-player").style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  function refreshMap() {
    if (!last) return;
    document.querySelectorAll("#island-map .node").forEach((g) => {
      const k = g.dataset.key;
      const found = isFound(k);
      g.classList.toggle("hidden", !found);
      g.classList.toggle("here", k === zoneNow);
      g.classList.toggle("go", found && k !== zoneNow);
      g.querySelector(".lbl").textContent = found ? PLACE_LABEL[k] : "???";
    });
    $("map-hint").textContent = zoneNow
      ? `지금 ${PLACE_LABEL[zoneNow]} 안에 있습니다. 지도의 다른 장소를 누르면 그곳까지 걸어갑니다.`
      : "지도의 장소를 누르면 그곳까지 걸어갑니다. 직접 걸어도 지도의 내 위치가 따라 움직여요.";
  }

  // 지도 클릭 → 3D 사용자가 길을 따라 걸어간다. 도착해서 멈추면 서버에 '도착'이 전달된다.
  function mapGo(k) {
    if (!last || !isFound(k) || k === zoneNow) return;
    sfx("click");
    game.goTo(k);
  }

  // 서버가 장소 메뉴를 기다리는 중이고, 아직 가보지 않은 장소 안에 도착했을 때만 이동 요청을 보낸다
  function sendMove(k) {
    if (!awaiting || selectionInProgress || !menu || !menu.placeMenu || !last || k === last.place || !travel.includes(k)) return false;
    awaiting = false;
    selectionInProgress = true;
    sfx("click");
    lockCurrentMenu();
    game.setTargets(null, [], false);
    send({ type: "map", place: k });
    return true;
  }

  document.addEventListener("keydown", (e) => {
    if ((e.key === " " || e.key === "Enter") && typing) { skip = true; e.preventDefault(); }
  });

  // ---------- 선택지 ----------
  // 장소 메뉴(무엇을 할까?)는 3D 화면에서 사용자가 그 장소 안에 서 있을 때만 보인다.
  // 이동 메뉴는 따로 없고, 서버가 장소 메뉴 맨 아래에 붙여 보내는 '→ 장소 이동' 항목으로 대신한다.
  function clearChoices() {
    choicesBox.textContent = "";
    menu = null;
    travel = [];
    selectionInProgress = false;
    refreshMap();
    game.setTargets(null, [], false);
    syncInventoryButtons();
  }
  function lockCurrentMenu() {
    choicesBox.querySelectorAll("button").forEach((btn) => { btn.disabled = true; });
    syncInventoryButtons();
  }
  function choose(i) {
    if (!awaiting || typing || selectionInProgress) return;
    awaiting = false;
    selectionInProgress = true;
    sfx("click");
    lockCurrentMenu();
    game.setTargets(null, [], false);
    send({ type: "choose", index: i });
  }
  function menuVisible() {
    return !!menu && (!menu.placeMenu || zoneNow === menu.placeMenu);
  }
  function inventoryClickAllowed() {
    return !!(awaiting && !selectionInProgress && !typing && menu && menu.placeMenu && menuVisible());
  }
  function syncInventoryButtons() {
    const enabled = inventoryClickAllowed();
    document.querySelectorAll("#inventory-list .inventory-item-button").forEach((btn) => {
      btn.classList.toggle("ready", enabled);
    });
  }
  function clickInventoryItem(name) {
    if (!inventoryClickAllowed()) {
      showToast("행동 메뉴가 표시될 때 소지품을 눌러 사용하거나 살펴볼 수 있습니다.");
      return;
    }
    awaiting = false;
    selectionInProgress = true;
    sfx("click");
    lockCurrentMenu();
    send({ type: "item", name });
  }
  function renderChoices() {
    if (selectionInProgress) return;
    choicesBox.textContent = "";
    if (!menu) return;
    if (menu.placeMenu && zoneNow === menu.placeMenu) arrived = true; // 현재 장소 안에 들어왔다
    if (!menuVisible()) {
      const here = PLACE_LABEL[menu.placeMenu];
      const ro = (w) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c % 28 !== 0 && c % 28 !== 8 ? "으로" : "로"; }; // 받침 없음·ㄹ 받침은 '로'
      let msg;
      if (zoneNow && !(zoneNow === prevPlace && !arrived)) msg = `📍 ${PLACE_LABEL[zoneNow]}에 들어왔습니다. 잠깐 멈춰 서면 도착해서 이곳의 메뉴가 열려요.`;
      else if (!arrived && prevPlace && prevPlace !== menu.placeMenu) {
        // 이동 메뉴로 장소를 골라 걸어가는 중: 목적지는 here, 바로 전에 있던 곳은 prevPlace
        const from = PLACE_LABEL[prevPlace];
        msg = `🧭 ${here}${ro(here)} 이동 중입니다. 도착해 멈춰 서면 이곳의 메뉴가 열려요. ${from}${ro(from)} 돌아가려면 그곳의 빛기둥으로 걸어가 멈춰 서세요. (지도의 장소를 눌러도 됩니다)`;
      } else msg = `🧭 지금은 어느 장소 안에도 있지 않습니다. ${here}${ro(here)} 돌아가거나, 가고 싶은 장소의 빛기둥으로 걸어가 멈춰 서세요. (지도의 장소를 눌러도 됩니다)`;
      choicesBox.appendChild(mk("p", "prompt away", msg));
      syncInventoryButtons();
      return;
    }
    choicesBox.appendChild(mk("p", "prompt", menu.prompt));
    const list = mk("div", "choice-list");
    const moves = mk("div", "move-box");
    menu.options.forEach((opt, i) => {
      const move = !!menu.placeMenu && opt.startsWith("→ ");
      const btn = mk("button", "btn choice" + (move ? " move" : ""), opt);
      btn.type = "button";
      btn.disabled = !awaiting || selectionInProgress;
      btn.addEventListener("click", () => choose(i));
      (move ? moves : list).appendChild(btn);
    });
    choicesBox.appendChild(list);
    if (moves.children.length) {
      moves.prepend(mk("p", "move-sep", "어디로 갈까?"));
      choicesBox.appendChild(moves); // 이동 항목은 장소 메뉴 바로 아래에 늘 보이도록 따로 둔다
    }
    scrollEnd();
    syncInventoryButtons();
  }
  function showChoices(ev) {
    leaveSent = false;
    actBusy = false;
    clearTimeout(actTimer);
    menu = ev;
    travel = ev.travel || [];
    selectionInProgress = false;
    awaiting = true;
    renderChoices();
    syncInventoryButtons();
    refreshMap();
    game.setTargets(null, travel, !!ev.placeMenu);
  }

  // ---------- 이름 / 엔딩 / 도감 / 저장 ----------
  function askName(ev) {
    // 구형 세이브/서버 이벤트와의 호환용. 신규 판은 통합 설정 화면을 사용한다.
    const input = $("setup-name");
    if (input) input.value = ev.name || "";
    showSetup({ name: ev.name || "", roles: [] });
  }

  function showSetup(ev) {
    const dlg = $("setup-modal");
    const name = $("setup-name");
    const role = $("setup-role");
    const desc = $("setup-role-desc");
    const difficulty = $("setup-diff");
    const difficultyDesc = $("setup-diff-desc");
    name.value = ev.name || "표류자";
    role.textContent = "";
    (ev.roles || []).forEach((r) => {
      const opt = document.createElement("option");
      opt.value = r.id;
      // 드롭다운에는 이름만 표시하고, 상세 설명은 아래 설명 영역에 표시한다.
      opt.textContent = r.unlocked ? r.name : `🔒 ${r.name}`;
      opt.disabled = !r.unlocked;
      opt.dataset.description = r.unlocked ? r.label : (r.hint || "아직 해금되지 않은 역할입니다.");
      role.appendChild(opt);
    });
    const updateRoleDesc = () => {
      const selected = role.options[role.selectedIndex];
      desc.textContent = selected ? selected.dataset.description || "" : "역할을 선택하세요.";
    };
    role.onchange = updateRoleDesc;
    const firstAvailable = Array.from(role.options).find((o) => !o.disabled);
    if (firstAvailable) role.value = firstAvailable.value;
    updateRoleDesc();

    // 난이도 드롭다운도 이름만 간결하게 보이고, 선택한 난이도의 설명은 아래에 유지한다.
    const updateDifficultyDesc = () => {
      const selected = difficulty.options[difficulty.selectedIndex];
      difficultyDesc.textContent = selected ? selected.dataset.description || "" : "";
    };
    difficulty.onchange = updateDifficultyDesc;
    updateDifficultyDesc();
    if (dlg.open) dlg.close();
    dlg.showModal();
    name.focus();
  }

  $("setup-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("setup-name").value.trim().slice(0, 12) || "표류자";
    const diff = $("setup-diff").value;
    const role = $("setup-role").value;
    if (!role) { $("setup-role").focus(); return; }
    $("setup-modal").close();
    const seedTxt = ($("setup-seed").value || "").replace(/\D/g, "").slice(0, 9);
    send({ type: "start", name, diff, role, seed: seedTxt ? Number(seedTxt) : 0 });
  });

  // 소지품 아이콘 (화면 표시용)
  const ITEM_ICON = { 성냥: "🔥", 칼: "🔪", 밧줄: "🧵", 대나무: "🎋", 판자: "🪵", 돛천: "⛵", 나침반: "🧭", 구급상자: "🧰", "빈 물병": "🥛", "물병(가득)": "💧", 유리병: "🍾", "유리병(물)": "🍶", 바나나: "🍌", 버섯: "🍄", 고사리: "🌿", 가재: "🦞", 새우: "🦐", 창: "🔱", "낡은 일기장": "📖", "생존 수첩": "📓", 조개목걸이: "🐚", 신호거울: "🔆", 노: "🛶", 나뭇가지: "🥢", 돌: "🪨", 덩굴: "🍃", 열매: "🍒", 야자열매: "🥥", 조개: "🐚", 게: "🦀", "구운 게": "🍲", 물고기: "🐟", "구운 물고기": "🍢", "구운 가재": "🍗", "구운 새우": "🍤", "구운 조개": "🥘" };
  // 뗏목 제작 4대 재료를 진행도와 함께 고정 순서로 표시한다.
  const RAFt_PARTS_UI = [
    { name: "대나무", icon: ITEM_ICON["대나무"] },
    { name: "판자", icon: ITEM_ICON["판자"] },
    { name: "밧줄", icon: ITEM_ICON["밧줄"] },
    { name: "돛천", icon: ITEM_ICON["돛천"] },
  ];

  function hurtFlash() {
    const f = $("hurt-flash");
    f.classList.remove("go");
    void f.offsetWidth;
    f.classList.add("go");
    game.shake(0.6);
  }

  // 결말 일러스트: 구조되면 일출 속 배·헬기·비행기·뗏목·구명보트, 쓰러지면 어두운 난파선
  function endingArt(key, win) {
    const L = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join("");
    const k = /heli/.test(key) ? "heli" : /plane/.test(key) ? "plane" : /raft/.test(key) ? "raft" : /lifeboat/.test(key) ? "boat" : /survivor/.test(key) ? "hut" : win ? "ship" : "lose";
    const night = k === "hut" || !win;
    const s1 = !win ? "#0d131b" : k === "hut" ? "#0b1d3a" : "#ff8a5a";
    const s2 = !win ? "#3a4656" : k === "hut" ? "#46618f" : "#ffe9a8";
    const w1 = !win ? "#16222d" : k === "hut" ? "#10426a" : "#1d8aa0";
    const w2 = !win ? "#090e14" : k === "hut" ? "#06203a" : "#0d4a63";
    const defs = `<defs><linearGradient id="eSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s1}"/><stop offset="1" stop-color="${s2}"/></linearGradient><linearGradient id="eSea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${w1}"/><stop offset="1" stop-color="${w2}"/></linearGradient></defs>`;
    const orb = !night
      ? `<circle class="sv-glow" cx="200" cy="96" r="64" fill="#fff2b0" opacity=".45"/><circle cx="200" cy="96" r="28" fill="#ffd45c"/><circle cx="200" cy="96" r="20" fill="#ffe99a"/>`
      : `<circle cx="320" cy="30" r="${win ? 12 : 16}" fill="${win ? "#f6f3e4" : "#9aa5b3"}" opacity="${win ? 1 : 0.7}"/>${win ? "" : `<ellipse cx="90" cy="24" rx="62" ry="12" fill="#2a323d"/><ellipse cx="300" cy="20" rx="72" ry="13" fill="#2a323d" opacity=".9"/>`}${!win ? "" : L(16, (i) => `<circle class="sv-star${i % 2 ? " s2" : ""}" cx="${(i * 47 + 11) % 400}" cy="${(i * 31 + 5) % 60}" r="${(0.8 + (i % 3) * 0.4).toFixed(1)}" fill="#fff"/>`)}`;
    const waves = L(3, (i) => `<path class="sv-wave w${i}" d="M-60 ${100 + i * 12}q25-6 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0 50 0 50 0" stroke="#f3efe6" stroke-opacity="${(0.45 - i * 0.12).toFixed(2)}" fill="none" stroke-width="${(2 - i * 0.4).toFixed(1)}"/>`);
    const obj = {
      ship: `<g class="sv-bob"><path d="M250 92h60l-8 12h-44z" fill="#2a3a4a"/><rect x="262" y="78" width="26" height="14" fill="#f3efe6"/><rect x="268" y="70" width="8" height="8" fill="#d4783a"/><path d="M272 68q-4-8 2-14t0-12" stroke="#fff" stroke-opacity=".6" stroke-width="3" fill="none"/></g>`,
      heli: `<g class="sv-bob"><ellipse cx="250" cy="52" rx="22" ry="10" fill="#e8eef2"/><path d="M270 50h34l2-6" stroke="#e8eef2" stroke-width="4" fill="none"/><rect x="238" y="46" width="12" height="7" rx="2" fill="#7fc8e8"/><path d="M236 66h28M242 62v4M258 62v4" stroke="#c9d2d9" stroke-width="2.4"/><path d="M250 42v4" stroke="#cfd8de" stroke-width="3"/><g><animateTransform attributeName="transform" type="rotate" from="0 250 40" to="360 250 40" dur=".5s" repeatCount="indefinite"/><path d="M214 40h72" stroke="#cfd8de" stroke-width="3" stroke-linecap="round" opacity=".8"/></g></g>`,
      plane: `<path d="M20 70q120-30 230-30" stroke="#fff" stroke-opacity=".55" stroke-width="3" stroke-linecap="round" fill="none"/><g class="sv-bob"><path d="M236 40l34-3 12 3-12 3z" fill="#f3f6f8"/><path d="M252 40l-10-12h6l12 12zM252 40l-10 12h6l12-12z" fill="#dfe6ea"/><path d="M238 40l-6-8h4l8 6z" fill="#d4783a"/></g>`,
      raft: `<g class="sv-bob"><path d="M160 104h80" stroke="#8a5a34" stroke-width="7" stroke-linecap="round"/><path d="M164 111h72" stroke="#7a4a2a" stroke-width="7" stroke-linecap="round"/><path d="M200 104V58" stroke="#5a3a22" stroke-width="3"/><path d="M200 60l30 22h-30z" fill="#f3efe6"/><path d="M200 58l12-4-12-4z" fill="#d4783a"/></g>`,
      boat: `<g class="sv-bob"><path d="M165 100h70l-10 14h-50z" fill="#e8742a"/><path d="M165 100h70" stroke="#fff" stroke-width="3"/><circle class="sv-glow" cx="200" cy="90" r="16" fill="#ffd45c" opacity=".5"/><rect x="197" y="86" width="6" height="10" rx="2" fill="#ffd45c"/><path d="M200 86v-8" stroke="#6b4a2b" stroke-width="2"/></g>`,
      hut: `<path d="M120 118q40-36 100-30t70 30z" fill="#10301f"/><path d="M180 100l22-20 22 20z" fill="#5a3a22"/><rect x="186" y="100" width="32" height="18" fill="#7a5230"/><rect x="198" y="106" width="9" height="12" fill="#ffd45c" opacity=".9"/><path d="M150 100q3-20 10-34" stroke="#2a1d15" stroke-width="3" fill="none"/><path d="M160 66q-12-2-18 6M160 66q-6-10-18-8M160 66q4-10 12-12M160 66q12-5 20 2" stroke="#10301f" stroke-width="3" fill="none" stroke-linecap="round"/><g class="sv-fire" transform="translate(260 108)"><path d="M0-12c5 7 7 10 0 16-7-6-5-10 0-16z" fill="#ff7a1a"/><path d="M0-6c3 4 4 6 0 9-4-3-3-5 0-9z" fill="#ffe99a"/></g>`,
      lose: `<g class="sv-bob"><path d="M150 106l18-20 46 4 16 18z" fill="#2a2f36"/><path d="M190 90l-4-40" stroke="#3a3f47" stroke-width="3"/><path d="M186 52l22 6-22 8z" fill="#4a4f57" opacity=".8"/><path d="M168 86l10 8" stroke="#1b1f25" stroke-width="2"/></g><g stroke="#9bb0c2" stroke-opacity=".35">${L(22, (i) => `<path class="sv-rain" d="M${i * 19} ${(i * 17) % 60}l-3 10"/>`)}</g>`,
    }[k];
    const fx = win
      ? L(18, (i) => `<rect class="sv-confetti c${i % 5}" x="${(i * 23 + 9) % 400}" y="-6" width="4" height="7" rx="1" fill="${["#ffd45c", "#ff7a5a", "#7fe0dc", "#fff", "#b58af0"][i % 5]}"/>`)
      : L(10, (i) => `<circle class="sv-ash c${i % 5}" cx="${(i * 41 + 17) % 400}" cy="-4" r="1.4" fill="#aab4c0"/>`);
    return `<svg viewBox="0 0 400 140" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">${defs}<rect width="400" height="140" fill="url(#eSky)"/>${orb}<rect y="94" width="400" height="46" fill="url(#eSea)"/>${waves}${obj}${fx}</svg>`;
  }

  function renderEnding(ev) {
    $("ending-art").innerHTML = endingArt(ev.key, ev.win);
    const card = document.querySelector(".ending-card");
    card.classList.toggle("win", !!ev.win);
    card.classList.toggle("lose", !ev.win);
    $("ending-title").textContent = ev.title;
    $("ending-body").textContent = ev.body;
    document.querySelector(".ending-kicker").textContent = ev.kicker;
    $("ending-meta").textContent = ev.meta;
    const st = ev.stats;
    const box = $("ending-stats");
    box.textContent = "";
    const cards = mk("div", "stat-cards");
    [["점수", st.score], ["등급", st.grade, "grade-" + st.grade], ["순위", st.rank + "위"], ["최고 기록", st.best]].forEach(([l, v, c]) => {
      const card = mk("div", "stat-card");
      card.appendChild(mk("span", "", l));
      card.appendChild(mk("strong", c || "", String(v)));
      cards.appendChild(card);
    });
    box.appendChild(cards);
    box.appendChild(mk("p", "verdict", st.verdict));
    const meter = mk("div", "meter");
    const fill = mk("i");
    fill.style.width = st.myW + "%";
    const mark = mk("b");
    mark.style.left = st.avgX + "%";
    meter.append(fill, mark);
    box.appendChild(meter);
    box.appendChild(mk("p", "meter-note", `검은 선 = 평균 ${st.avg}점 · 이번 판은 평균보다 ${st.diff >= 0 ? "+" : ""}${st.diff}점`));
    const table = mk("table", "rank-table");
    const head = mk("tr");
    ["순위", "이름", "점수", "등급", "엔딩", "생존"].forEach((h) => head.appendChild(mk("th", "", h)));
    table.appendChild(mk("thead")).appendChild(head);
    const tb = mk("tbody");
    st.rows.forEach((r, i) => {
      if (st.gap && i === st.rows.length - 1) {
        const g = mk("tr");
        const td = mk("td", "", "⋯");
        td.colSpan = 6;
        g.appendChild(td);
        tb.appendChild(g);
      }
      const tr = mk("tr", r.me ? "me" : "");
      [r.rank, r.name, r.score].forEach((v) => tr.appendChild(mk("td", "", String(v))));
      tr.appendChild(mk("td", "grade-" + r.grade, r.grade));
      tr.appendChild(mk("td", "", r.ending));
      tr.appendChild(mk("td", "", r.day + "일"));
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    box.appendChild(table);
    box.appendChild(mk("p", "score-note", "점수 = (기본 점수) × 난이도·도구 완성도·위기 탈출 배율 ± 위기 대처 점수(배율 없이 그대로)"));
    showScreen("ending");
  }

  function renderGallery(ev) {
    $("gallery-desc").textContent = ev.desc;
    const list = $("gallery-list");
    list.textContent = "";
    ev.items.forEach((x) => {
      const d = mk("div", "gal" + (x.found ? "" : " locked"));
      d.appendChild(mk("strong", "", x.found ? x.title : x.role ? "🔒 잠긴 역할" : "???"));
      d.appendChild(mk("span", "", x.found ? x.text : x.role ? x.text : "아직 발견하지 못한 엔딩"));
      list.appendChild(d);
    });
    $("gallery-modal").showModal();
  }

  function openSlots(mode, shouldExitAfterSave = false) {
    slotMode = mode;
    exitAfterSave = mode === "save" && shouldExitAfterSave;
    $("modal-title").textContent = mode === "save" ? (exitAfterSave ? "저장 후 종료" : "저장") : "불러오기";
    $("modal-desc").textContent = mode === "save"
      ? (exitAfterSave ? "저장할 슬롯을 선택하세요. 저장을 마치면 타이틀 화면으로 이동합니다." : "슬롯을 선택해 현재 진행을 저장합니다.")
      : "이어할 슬롯을 선택하세요.";
    $("slot-list").textContent = "불러오는 중…";
    $("save-modal").showModal();
    send({ type: "saves" });
  }

  function renderSlots(slots) {
    const list = $("slot-list");
    list.textContent = "";
    slots.forEach((slot, i) => {
      const row = mk("div", "slot" + (slot ? "" : " empty"));
      row.tabIndex = 0;
      row.setAttribute("role", "button");
      const info = mk("div", "slot-info");
      info.appendChild(mk("strong", "", slot ? slot.title : `슬롯 ${i + 1} — 비어 있음`));
      const when = slot ? new Date(slot.at).toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
      info.appendChild(mk("span", "", slot ? `${slot.detail} · ${when}` : ""));
      row.appendChild(info);
      if (slot) {
        const exp = mk("button", "slot-del slot-file", "파일로");
        exp.type = "button";
        exp.title = "이 저장을 파일로 내려받습니다";
        exp.addEventListener("click", (e) => { e.stopPropagation(); send({ type: "export", slot: i }); });
        row.appendChild(exp);
        const del = mk("button", "slot-del", "삭제");
        del.type = "button";
        del.addEventListener("click", (e) => {
          e.stopPropagation();
          if (confirm(`슬롯 ${i + 1}을(를) 삭제할까요?`)) send({ type: "delete", slot: i });
        });
        row.appendChild(del);
      }
      const pick = () => {
        if (slotMode === "save") {
          if (slot && !confirm(`슬롯 ${i + 1}을(를) 덮어쓸까요?`)) return;
          const shouldExit = exitAfterSave;
          exitAfterSave = false;
          send({ type: "save", slot: i, exitAfter: shouldExit });
        } else {
          if (!slot) { alert("빈 슬롯입니다."); return; }
          send({ type: "load", slot: i });
        }
        $("save-modal").close();
      };
      row.addEventListener("click", pick);
      row.addEventListener("keydown", (e) => { if (e.key === "Enter") pick(); });
      list.appendChild(row);
    });
  }

  // ---------- 버튼 ----------
  $("btn-new").onclick = () => send({ type: "new" });
  $("btn-again").onclick = () => send({ type: "new" });
  $("btn-to-title").onclick = () => send({ type: "title" });
  $("btn-gallery").onclick = () => send({ type: "gallery" });
  $("btn-title-load").onclick = () => openSlots("load");
  $("btn-load").onclick = () => openSlots("load");
  $("btn-save").onclick = () => openSlots("save");
  $("btn-exit").onclick = () => $("exit-modal").showModal();
  $("btn-exit-cancel").onclick = () => $("exit-modal").close();
  $("btn-exit-save").onclick = () => {
    $("exit-modal").close();
    openSlots("save", true);
  };
  $("btn-exit-no-save").onclick = () => {
    $("exit-modal").close();
    send({ type: "title" });
  };
  $("save-modal").addEventListener("close", () => { exitAfterSave = false; });
  $("btn-speed").onclick = (e) => {
    speedIdx = (speedIdx + 1) % SPEEDS.length;
    e.currentTarget.textContent = `글자 속도: ${SPEEDS[speedIdx].n}`;
  };
  $("btn-sound").onclick = (e) => {
    setMuted(!isMuted());
    e.currentTarget.textContent = `효과음: ${isMuted() ? "끔" : "켬"}`;
    if (!isMuted()) sfx("good");
  };

  // 이야기 패널이 HUD 바로 아래에 붙도록 HUD의 아래쪽 위치를 CSS 변수로 알려 준다
  const hudEl = document.querySelector("#screen-play .hud");
  const syncHud = () => document.documentElement.style.setProperty("--hud-bottom", Math.ceil(hudEl.getBoundingClientRect().bottom) + 10 + "px");
  if (window.ResizeObserver) new ResizeObserver(syncHud).observe(hudEl);
  window.addEventListener("resize", syncHud);
  syncHud();

  $("btn-view").onclick = () => game.cycleView();
  $("btn-panel").onclick = () => document.querySelector(".inventory-panel").classList.toggle("collapsed");
  if (window.innerWidth < 761) document.querySelector(".inventory-panel").classList.add("collapsed");
  setTimeout(() => $("controls-help").classList.add("hide"), 20000);
  $("controls-help").onclick = () => $("controls-help").classList.add("hide");

  // ================= 3D 직접 상호작용 · 드래그 소지품 · 건축 · 파일 저장 =================
  // 서버는 '무엇을 눌렀는지·어디에 놓았는지'만 받고, 결과는 모두 서버가 정한다. 여기서는 입력과 연출만 맡는다.
  const PET_NAME = { dog: "강아지", cat: "고양이", monkey: "원숭이" };
  const PET_ICON = { dog: "🐶", cat: "🐱", monkey: "🐵" };
  const KIND_TEXT = {
    palm: ["🌴 야자나무", "클릭: 열매 따기"], tree: ["🌳 나무", "클릭: 가지·덩굴·열매 얻기"], rock: ["🪨 바위", "클릭: 돌 줍기"],
    banana: ["🍌 바나나 나무", "클릭: 바나나 따기"], fruit: ["🫐 열매 덤불", "클릭: 열매 따기"], bamboo: ["🎋 대나무", "클릭: 베기 (칼·창이 있으면 쉬움)"],
    shell: ["🐚 조개", "클릭: 줍기 (암초 조개는 간조에 더 많이)"], crab: ["🦀 게", "클릭: 잡기 (창·칼이 있으면 잘 잡혀요)"], wood: ["🪵 표류목", "클릭: 뒤져 보기"], fish: ["🐟 물고기", "클릭: 잡기 (창이 있으면 잘 잡힘)"],
    "site-wreck": ["🚢 난파선", "클릭: 잔해·갑판·선장실·화물칸 수색 (성냥·칼·밧줄이 나올 수 있어요)"], "site-cave2": ["🕳️ 속삭이는 동굴", "클릭: 들어가기 (횃불 + 불씨 필요)"], "site-ruins": ["🏛️ 잊힌 유적", "클릭: 비문을 읽고 제단의 석판 맞추기"],
    "site-spring": ["💧 숨은 샘", "클릭: 맑은 물 마시기·병 채우기·쉬기"], "site-cache": ["✖ 보물 구덩이", "클릭: 파 보기 (삽이 있으면 수월)"],
    fire: ["🔥 모닥불", "날것(물고기·가재·새우·조개)을 끌어다 놓아 굽기"], shelter: ["⛺ 은신처", "나뭇가지·덩굴을 끌어다 놓아 보강"],
    barrel: ["🪣 빗물 물통", "클릭: 마시기 · 빈 병을 끌어다 놓아 물 담기"], raft: ["🛶 뗏목", "부서졌다면 밧줄·돛천·판자를 끌어다 놓아 수리"],
  };
  const invCount = (n) => (last ? last.inventory.filter((x) => x === n).length : 0);
  const iconOf = (n) => ITEM_ICON[n] || "▫️";

  let actBusy = false, actTimer = null;
  const canAct = () => !!(awaiting && !selectionInProgress && menu && menu.placeMenu);
  function armActTimer() {
    clearTimeout(actTimer);
    actTimer = setTimeout(() => { // 서버 응답이 끝내 오지 않을 때를 대비한 안전장치
      if (!actBusy) return;
      if (queue.length || typing) { armActTimer(); return; }
      actBusy = false; selectionInProgress = false; awaiting = !!menu; renderChoices();
    }, 3500);
  }
  function sendAct(a) {
    if (!canAct()) {
      showToast(actBusy ? "처리 중이에요. 잠시만요…" : "지금은 할 수 없어요. 이야기가 끝나고 행동 메뉴가 열리면 다시 해 보세요.");
      return false;
    }
    awaiting = false; selectionInProgress = true; actBusy = true; skip = true;
    lockCurrentMenu();
    send({ type: "act", ...a });
    armActTimer();
    return true;
  }

  // 동물과의 상호작용은 행동 메뉴·이야기 진행·장면·밤과 관계없이 언제든 보낼 수 있다 (서버가 곧바로 처리)
  function sendFree(a) {
    skip = true;
    send({ type: "act", ...a });
    return true;
  }

  // ── 행동력 위상: 날짜 아래의 해·달 ──
  // 낮: 남은 행동력/오늘 최대치 만큼 해가 차 있다 (오른쪽부터 차오르는 위상 — 다 쓰면 일식처럼 어두워진다)
  // 밤: 행동력은 아침에 다시 채워지므로, 날짜에 따라 변하는 달 모양(8일 주기)을 보여 준다
  const PH_R = 11, PH_C = 20, MOON_CYCLE = [0.2, 0.42, 0.62, 0.85, 1, 0.8, 0.55, 0.32]; // 초승 → 상현 → 보름 → 하현 (8일 주기)
  function phasePath(k) {
    k = Math.max(0, Math.min(1, k));
    if (k < 0.004) return "";
    if (k > 0.996) return `M ${PH_C - PH_R} ${PH_C} a ${PH_R} ${PH_R} 0 1 0 ${2 * PH_R} 0 a ${PH_R} ${PH_R} 0 1 0 ${-2 * PH_R} 0 Z`;
    const rx = Math.abs(1 - 2 * k) * PH_R, sweep = k < 0.5 ? 0 : 1; // 오른쪽 반원 + 경계선(타원): 초승(<0.5)·보름 쪽(>0.5)
    return `M ${PH_C} ${PH_C - PH_R} A ${PH_R} ${PH_R} 0 0 1 ${PH_C} ${PH_C + PH_R} A ${rx.toFixed(3)} ${PH_R} 0 0 ${sweep} ${PH_C} ${PH_C - PH_R} Z`;
  }
  let phaseK = null, phaseRaf = 0;
  function renderPhase(s) {
    const el = $("hud-phase");
    if (!el) return;
    const night = s.phase === "night";
    let k, txt, title;
    if (night) {
      k = MOON_CYCLE[(Math.max(1, s.day) - 1) % MOON_CYCLE.length];
      txt = "밤";
      title = "밤 — 달의 모양은 날짜에 따라 바뀌어요. 행동력은 아침에 다시 채워집니다.";
    } else {
      const max = Math.max(1, s.apMax || s.ap || 1), ap = Math.max(0, Math.min(max, s.ap || 0));
      k = ap / max;
      txt = `행동력 ${ap}/${max}`;
      title = `행동력 ${ap}/${max} — 행동할수록 해가 기울어 어두워져요`;
    }
    el.dataset.mode = night ? "moon" : "sun";
    el.dataset.k = k.toFixed(3);
    el.title = title;
    el.setAttribute("aria-label", title);
    $("hud-phase-txt").textContent = txt;
    el.querySelector(".hp-rays").style.opacity = night ? 0 : 0.25 + 0.75 * k;
    const lit = el.querySelector(".hp-lit");
    const from = phaseK === null ? k : phaseK, to = k;
    phaseK = to;
    cancelAnimationFrame(phaseRaf);
    if (from === to || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { lit.setAttribute("d", phasePath(to)); return; }
    const t0 = performance.now(), dur = 520;
    const step = (now) => { // 위상이 부드럽게 변한다
      const u = Math.min(1, (now - t0) / dur), e = 1 - (1 - u) * (1 - u);
      lit.setAttribute("d", phasePath(from + (to - from) * e));
      if (u < 1) phaseRaf = requestAnimationFrame(step);
    };
    phaseRaf = requestAnimationFrame(step);
  }

  // 난파선 메뉴는 ‘물러난다’ 항목이 없다 — 난파선에서 멀리 걸어가면 서버에 알려 메뉴를 닫는다
  let leaveSent = false;
  const LEAVE_DIST = { wreck: 12, cave2: 9, ruins: 12, spring: 9 }; // 장소 크기에 맞춘 거리(m)
  setInterval(() => {
    if (leaveSent || !awaiting || !menu || menu.placeMenu || !menu.leave) return; // 서버가 ‘멀어지면 닫히는 메뉴’라고 알려 준 경우만
    if (game.distanceTo(`site-${menu.leave}`) > (LEAVE_DIST[menu.leave] || 10)) { leaveSent = true; send({ type: "leave" }); }
  }, 400);

  // 떠오르는 글자 (+나뭇가지 등)
  const floatLayer = $("float-layer");
  function floatText(x, y, text, cls = "") {
    const e = mk("div", "float-msg " + cls, text);
    e.style.left = x + "px"; e.style.top = y + "px";
    floatLayer.appendChild(e);
    setTimeout(() => e.remove(), 1500);
  }
  function handleFx(ev) {
    game.playFx(ev);
    const sp = (id) => (id && game.screenOf(id)) || { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    if (ev.kind === "gather") {
      const p = sp(ev.id);
      if (ev.ok && ev.gain) { ev.gain.forEach(([n, c], i) => floatText(p.x, p.y - i * 24, `+${c > 1 ? c + " " : ""}${iconOf(n)} ${n}`, "gain")); sfx("click"); }
      else floatText(p.x, p.y, "허탕", "miss");
    } else if (ev.kind === "fish") {
      const p = sp(ev.id);
      floatText(p.x, p.y, ev.ok ? "+ 🐟 물고기" : "놓쳤다…", ev.ok ? "gain" : "miss");
      if (ev.ok) sfx("good");
    } else if (ev.kind === "combine") {
      floatText(window.innerWidth / 2, window.innerHeight * 0.42, ev.ok ? `${iconOf(ev.item)} ${ev.item} 완성!` : "조합할 수 없어요", ev.ok ? "gain big" : "miss");
      sfx(ev.ok ? "good" : "bad");
    } else if (ev.kind === "build") sfx("good");
    else if (ev.kind === "cook") { const p = sp("fire"); floatText(p.x, p.y, `${iconOf(ev.item)} 노릇하게 구웠다`, "gain"); sfx("good"); }
    else if (ev.kind === "feed" || ev.kind === "pat" || ev.kind === "fetch") {
      const p = sp(`pet-${ev.animal}`);
      floatText(p.x, p.y, ev.kind === "fetch" ? (ev.ok ? "🎁 물어 왔다!" : "…") : ev.ok === false ? "💦 놀라 달아났다" : "♥", ev.ok === false ? "miss" : "gain");
      if (ev.ok !== false) sfx("good");
    } else if (ev.kind === "water") sfx("good");
    else if (ev.kind === "pickup") {
      const p = sp(ev.id);
      floatText(p.x, p.y, `+${ev.n > 1 ? ev.n + " " : ""}${iconOf(ev.item)} ${ev.item}`, "gain");
      sfx("good");
    } else if (ev.kind === "drop") {
      const p = sp(ev.id);
      floatText(p.x, p.y - 20, `${iconOf(ev.item)} ${ev.item} ×${ev.n} 떨어졌다`, "gain");
      showToast(`${iconOf(ev.item)} 바닥에 ${ev.item}가 떨어져 있어요. 눌러서 주워 담으세요.`);
    } else if (ev.kind === "reveal") {
      const p = sp(`site-${ev.id}`);
      const nm = { cave2: "🕳️ 속삭이는 동굴", ruins: "🏛️ 잊힌 유적", spring: "💧 숨은 샘" }[ev.id] || "새로운 장소";
      floatText(p.x, p.y, `${nm} 발견!`, "gain big");
      showToast("🧭 숨겨진 장소를 발견했습니다. 지도에 표시되고, 눌러서 들어갈 수 있어요.");
      sfx("good");
    } else if (ev.kind === "treasure" || ev.kind === "ruinsOpen") {
      const p = sp(ev.kind === "treasure" ? "site-cache" : "site-ruins");
      floatText(p.x, p.y, ev.kind === "treasure" ? "💰 보물 발견!" : "✨ 제단이 열렸다!", "gain big");
    }
  }

  // 마우스를 올린 대상 안내
  const tipEl = $("thing-tip");
  function tipFor(th) {
    if (th.kind === "pet") {
      const k = th.id.slice(4), p = last && last.pets && last.pets[k];
      if (p && p.tamed) return [`${PET_ICON[k]} ${PET_NAME[k]} (길들임)`, "클릭: 쓰다듬기 · 먹이 주기 · 심부름 (언제든 가능)"];
      return [`${PET_ICON[k]} 야생 ${PET_NAME[k]}`, `클릭 또는 먹이를 끌어다 주기 — 좋아하는 먹이가 있으면 바로 줘요 (신뢰 ${p ? p.trust : 0}/${p ? p.need : 3})`];
    }
    if (th.kind === "drop") return [`${iconOf(th.item)} 떨어진 ${th.item} ×${th.n}`, "클릭: 주워서 소지품에 담기"];
    const [a, b] = KIND_TEXT[th.kind === "site" ? th.id : th.kind] || [th.kind, ""];
    return [th.depleted ? `${a} (오늘은 비어 있음)` : a, th.depleted ? "며칠 뒤 다시 자라거나 채워져요" : b];
  }
  function showTip(th, x, y) {
    if (!th) { tipEl.hidden = true; return; }
    const [a, b] = tipFor(th);
    tipEl.textContent = "";
    tipEl.appendChild(mk("strong", "", a));
    tipEl.appendChild(mk("span", "", b));
    tipEl.style.transform = `translate(${Math.min(x + 16, window.innerWidth - 250)}px, ${y + 18}px)`;
    tipEl.hidden = false;
  }

  // 3D 오브젝트를 눌렀을 때
  function onThing(th, approachFn) {
    const k = th.kind;
    if (k === "fire" || k === "shelter" || k === "raft") { showToast(KIND_TEXT[k][1]); return; }
    hidePetMenu();
    if (k === "pet") { // 동물은 어떤 상황에서도 만지고 먹이를 줄 수 있다
      const animal = th.id.slice(4);
      approachFn(() => {
        const p = last && last.pets && last.pets[animal];
        if (p && p.tamed) { const s = game.screenOf(th.id) || { x: window.innerWidth / 2, y: window.innerHeight / 2 }; showPetMenu(animal, s); }
        else sendFree({ kind: "pet", animal, cmd: "inspect" }); // 좋아하는 먹이를 들고 있으면 바로 건네고, 없으면 안내한다
      });
      return;
    }
    if (k === "drop") { approachFn(() => sendFree({ kind: "pickup", id: th.id })); return; } // 바닥의 아이템 줍기는 언제든
    if (th.depleted && k !== "barrel" && k !== "site") { showToast(tipFor(th)[1]); return; }
    if (!canAct()) { showToast("지금은 할 수 없어요. 이야기가 끝나고 행동 메뉴가 열리면 다시 눌러 보세요."); return; }
    if (k === "barrel") { approachFn(() => sendAct({ kind: "barrel" })); return; }
    if (k === "site") { approachFn(() => sendAct({ kind: th.site === "cache" ? "dig" : "site", id: th.site })); return; }
    approachFn(() => sendAct({ kind: k === "fish" ? "fish" : "gather", id: th.id }));
  }

  // 길들인 동물 메뉴
  const petMenu = $("pet-menu");
  function hidePetMenu() { petMenu.hidden = true; }
  function showPetMenu(animal, p) {
    petMenu.textContent = "";
    petMenu.appendChild(mk("strong", "", `${PET_ICON[animal]} ${PET_NAME[animal]}`));
    [["pat", "쓰다듬기"], ["feed", "먹이 주기"], ["fetch", "심부름 보내기"]].forEach(([cmd, label]) => {
      const b = mk("button", "btn tiny", label);
      b.type = "button";
      b.onclick = () => { hidePetMenu(); sendFree({ kind: "pet", animal, cmd }); };
      petMenu.appendChild(b);
    });
    petMenu.style.transform = `translate(${Math.max(8, Math.min(p.x - 60, window.innerWidth - 150))}px, ${Math.max(8, p.y - 20)}px)`;
    petMenu.hidden = false;
  }
  document.addEventListener("pointerdown", (e) => { if (!petMenu.hidden && !petMenu.contains(e.target)) hidePetMenu(); });

  // 가까이 있는 대상 안내(E 키)
  let placeHintText = "", thingHintText = "";
  function renderHint() {
    const h = $("interact-hint"), t = placeHintText || thingHintText;
    h.textContent = t;
    h.classList.toggle("on", !!t);
  }

  // ---------- 건축 ----------
  const buildPanel = $("build-panel");
  function renderBuild() {
    if (buildPanel.hidden || !last) return;
    buildPanel.textContent = "";
    const head = mk("div", "build-head");
    head.appendChild(mk("h3", "", "🛠 건축 — 3D 화면에 직접 설치"));
    const close = mk("button", "btn tiny ghost", "닫기");
    close.type = "button"; close.onclick = () => { buildPanel.hidden = true; };
    head.appendChild(close);
    buildPanel.appendChild(head);
    buildPanel.appendChild(mk("p", "build-note", "재료를 고르고 ‘배치하기’를 누른 뒤, 3D 화면에서 초록색일 때 클릭해 확정하세요."));
    (last.build || []).forEach((b) => {
      const card = mk("div", "build-card" + (b.ok ? "" : " off"));
      const top = mk("div", "build-top");
      top.appendChild(mk("span", "build-icon", b.icon));
      top.appendChild(mk("strong", "", b.name));
      card.appendChild(top);
      card.appendChild(mk("p", "build-desc", b.desc));
      const costs = mk("div", "build-costs");
      b.cost.forEach(([n, c]) => {
        const have = invCount(n), need = c || 1, enough = have >= need;
        costs.appendChild(mk("span", "cost-chip " + (enough ? "ok" : "miss"), `${iconOf(n)} ${n} ${c ? `${have}/${c}` : "(소모 안 됨)"}`));
      });
      card.appendChild(costs);
      if (!b.ok) card.appendChild(mk("p", "build-why", b.why));
      const btn = mk("button", "btn tiny", "배치하기");
      btn.type = "button";
      btn.disabled = !b.ok || !canAct();
      btn.title = !canAct() ? "행동 메뉴가 열려 있을 때 건축할 수 있어요" : "";
      btn.onclick = () => { buildPanel.hidden = true; hidePetMenu(); game.startPlacement(b.id); };
      card.appendChild(btn);
      buildPanel.appendChild(card);
    });
  }
  function toggleBuild(force) {
    buildPanel.hidden = force === undefined ? !buildPanel.hidden : !force;
    renderBuild();
  }
  $("btn-build").onclick = () => toggleBuild();
  document.addEventListener("keydown", (e) => {
    if (e.code === "KeyB" && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && $("screen-play").classList.contains("active")) toggleBuild();
  });
  const PLACE_NAME = { fire: "모닥불", shelter: "은신처", barrel: "물통", raft: "뗏목" };
  function onPlacement(kind) {
    $("placement-bar").hidden = !kind;
    if (kind) $("placement-text").textContent = `${PLACE_NAME[kind]} 놓을 자리를 고르세요…`;
  }
  function onPlacementState(pl) {
    $("placement-text").textContent = `${PLACE_NAME[pl.kind]} — ${pl.ok ? "✅ 여기에 놓을 수 있어요. 클릭해서 확정" : "⚠ " + pl.err}`;
    $("placement-bar").classList.toggle("bad", !pl.ok);
  }
  $("placement-cancel").onclick = () => game.cancelPlacement();
  $("placement-rotate").onclick = () => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyT" }));
  function doBuild(spec) { if (sendAct({ kind: "build", ...spec })) sfx("click"); }

  // ---------- 조합대 ----------
  const bench = [null, null, null];
  const benchValid = () => {
    const need = {};
    bench.forEach((n) => { if (n) need[n] = (need[n] || 0) + 1; });
    return Object.entries(need).every(([n, c]) => invCount(n) >= c);
  };
  function renderBench() {
    document.querySelectorAll("#bench .bench-slot").forEach((el) => {
      const n = bench[+el.dataset.i];
      el.textContent = n ? `${iconOf(n)}` : "";
      el.title = n ? `${n} (누르면 빼기)` : "소지품을 끌어다 놓으세요";
      el.classList.toggle("filled", !!n);
      if (n) el.appendChild(mk("small", "", n));
    });
  }
  function setBench(i, name) {
    const old = bench[i];
    bench[i] = name;
    if (!benchValid()) { bench[i] = old; showToast("그 소지품이 더 없어요."); }
    renderBench();
  }
  document.querySelectorAll("#bench .bench-slot").forEach((el) => el.addEventListener("click", () => { bench[+el.dataset.i] = null; renderBench(); }));
  $("bench-clear").onclick = () => { bench.fill(null); renderBench(); };
  $("bench-go").onclick = () => {
    const items = bench.filter(Boolean);
    if (items.length < 2) { showToast("재료를 두 개 이상 올려 주세요."); return; }
    if (sendAct({ kind: "combine", items })) { bench.fill(null); renderBench(); }
  };
  function pruneBench() {
    for (let i = 0; i < 3; i++) if (bench[i] && !benchValid()) bench[i] = null;
    renderBench();
  }
  function renderRecipes() {
    const box = $("recipe-list");
    box.textContent = "";
    const rs = (last && last.recipes) || [];
    if (!rs.length) { box.appendChild(mk("p", "bench-hint", "예) 돌 + 나뭇가지. 새로 알아낸 조합법이 여기에 기록돼요.")); return; }
    box.appendChild(mk("p", "bench-hint", "알아낸 조합법"));
    rs.forEach((r) => box.appendChild(mk("span", "chip recipe", `${r.ins.map((n) => iconOf(n)).join("+")} → ${iconOf(r.out)} ${r.out}`)));
  }
  function renderPets() {
    const list = $("pet-list"), title = $("pet-title");
    list.textContent = "";
    const present = Object.entries((last && last.pets) || {}).filter(([, p]) => p.present);
    title.hidden = list.hidden = !present.length;
    present.forEach(([k, p]) => list.appendChild(mk("span", "chip " + (p.tamed ? "ok-pet" : ""), `${PET_ICON[k]} ${PET_NAME[k]} · ${p.tamed ? "길들임 ♥" : `야생 ${p.trust}/${p.need}`}`)));
  }

  // ---------- 소지품 끌어다 놓기 (마우스·터치 공통) ----------
  let drag = null, dragAt = 0;
  const ghostEl = $("drag-ghost");
  function clearDropMarks() { document.querySelectorAll(".drop-over").forEach((e) => e.classList.remove("drop-over")); }
  function targetLabel(t) {
    if (!t) return "";
    return { fire: "→ 모닥불 위에", barrel: "→ 물통에", shelter: "→ 은신처에", raft: "→ 뗏목에", animal: `→ ${PET_NAME[t.id] || "동물"}에게`, ground: "→ 여기에 사용" }[t.type] || "";
  }
  function beginItemDrag(e, name) {
    if (e.button !== undefined && e.button > 0) return;
    drag = { name, sx: e.clientX, sy: e.clientY, active: false };
  }
  document.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 8) return;
      drag.active = true;
      document.body.classList.add("dragging-item");
      ghostEl.textContent = "";
      ghostEl.appendChild(mk("span", "dg-icon", iconOf(drag.name)));
      ghostEl.appendChild(mk("span", "dg-name", drag.name));
      drag.hintEl = mk("span", "dg-hint", "");
      ghostEl.appendChild(drag.hintEl);
      ghostEl.hidden = false;
      hidePetMenu();
    }
    ghostEl.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`;
    const now = performance.now();
    if (now - dragAt < 50) return;
    dragAt = now;
    clearDropMarks();
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const itemBtn = el && el.closest && el.closest(".inventory-item-button");
    const slot = el && el.closest && el.closest(".bench-slot");
    let label = "";
    if (slot) { slot.classList.add("drop-over"); label = "→ 조합대"; }
    else if (itemBtn && itemBtn.dataset.item) { itemBtn.classList.add("drop-over"); label = itemBtn.dataset.item === drag.name ? "→ 같은 재료 합치기" : `→ ${itemBtn.dataset.item}와(과) 합치기`; }
    else if (el && el.id === "game3d") label = targetLabel(game.dropTarget(e.clientX, e.clientY));
    drag.hintEl.textContent = label;
  });
  function endItemDrag() {
    drag = null;
    ghostEl.hidden = true;
    document.body.classList.remove("dragging-item");
    clearDropMarks();
  }
  function dropOnWorld(name, x, y) {
    const t = game.dropTarget(x, y);
    if (!t) return;
    if (t.thing && t.type === "animal") { // 먹이 주기는 언제든 가능
      game.approach(t.thing, () => sendFree({ kind: "use", item: name, target: { type: "animal", id: t.id } }));
      return;
    }
    if (t.thing && t.type !== "ground") {
      if (!canAct()) { showToast("지금은 할 수 없어요. 행동 메뉴가 열렸을 때 시도해 주세요."); return; }
      game.approach(t.thing, () => sendAct({ kind: "use", item: name, target: { type: t.type, id: t.id } }));
      return;
    }
    if (name === "성냥") { // 성냥을 땅에 놓으면 그 자리에 모닥불을 쌓는다
      const err = game.checkPlace("fire", t.x, t.z);
      if (err) { showToast(err); return; }
    }
    sendAct({ kind: "use", item: name, target: { type: "ground", x: t.x, z: t.z } });
  }
  document.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const d = drag;
    endItemDrag();
    if (!d.active) { clickInventoryItem(d.name); return; } // 끌지 않고 눌렀다면 예전처럼 바로 사용
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const slot = el && el.closest && el.closest(".bench-slot");
    const itemBtn = el && el.closest && el.closest(".inventory-item-button");
    if (slot) { setBench(+slot.dataset.i, d.name); return; }
    if (itemBtn && itemBtn.dataset.item) {
      const other = itemBtn.dataset.item;
      let items = [d.name, other];
      if (other === d.name) {
        const c = invCount(d.name);
        if (c < 2) return;
        items = Array(Math.min(3, c)).fill(d.name);
      }
      sendAct({ kind: "combine", items });
      return;
    }
    if (el && el.id === "game3d") dropOnWorld(d.name, e.clientX, e.clientY);
  });
  document.addEventListener("pointercancel", () => { if (drag) endItemDrag(); });

  // ---------- 섬 지도 (시드마다 지형이 다르므로 실제 높이에서 그린다) ----------
  const MAP_C = 130, MAP_SCALE = 2.35;
  const mapX = (x) => MAP_C + x * MAP_SCALE, mapY = (z) => MAP_C + z * MAP_SCALE;
  function layoutMap() {
    document.querySelectorAll("#island-map .node").forEach((g) => {
      const P = PLACES[g.dataset.key];
      g.setAttribute("transform", `translate(${mapX(P.x).toFixed(1)} ${mapY(P.z).toFixed(1)})`);
    });
    const links = $("map-links");
    links.textContent = "";
    LINKS.forEach(([a, b]) => {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", `M${mapX(PLACES[a].x).toFixed(1)} ${mapY(PLACES[a].z).toFixed(1)} L${mapX(PLACES[b].x).toFixed(1)} ${mapY(PLACES[b].z).toFixed(1)}`);
      links.appendChild(p);
    });
    const N = 260, c = document.createElement("canvas");
    c.width = c.height = N;
    const ctx = c.getContext("2d", { willReadFrequently: true }); // CPU 캔버스: GPU 읽기 대기 없이 바로 이미지로 만든다
    const img = ctx.createImageData(N, N), d = img.data;
    const stops = [[-2.4, 20, 110, 130, 0], [-1.2, 60, 170, 180, 150], [-0.35, 150, 220, 210, 235], [0.25, 233, 215, 168, 255], [0.9, 226, 207, 158, 255], [1.6, 150, 190, 110, 255], [3, 88, 150, 84, 255], [6, 56, 118, 70, 255], [9, 120, 120, 112, 255], [13, 214, 214, 206, 255]];
    const col = (h) => {
      if (h <= stops[0][0]) return stops[0].slice(1);
      for (let i = 1; i < stops.length; i++) if (h <= stops[i][0]) { const a = stops[i - 1], b = stops[i], t = (h - a[0]) / (b[0] - a[0]); return [1, 2, 3, 4].map((k) => a[k] + (b[k] - a[k]) * t); }
      return stops[stops.length - 1].slice(1);
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i - MAP_C) / MAP_SCALE, z = (j - MAP_C) / MAP_SCALE, h = heightAt(x, z);
      const [r, g, b, a] = col(h);
      const shade = h > -0.3 ? Math.max(0.78, Math.min(1.22, 1 + (h - heightAt(x + 1.1, z + 1.1)) * 0.16)) : 1;
      const k = (j * N + i) * 4;
      d[k] = Math.min(255, r * shade); d[k + 1] = Math.min(255, g * shade); d[k + 2] = Math.min(255, b * shade); d[k + 3] = a;
    }
    ctx.putImageData(img, 0, 0);
    $("map-art").setAttribute("href", c.toDataURL());
  }
  const SITE_ICON = { wreck: "🚢", cave2: "🕳️", ruins: "🏛️", spring: "💧", cache: "✖️" };
  function renderMapSites() {
    const g = $("map-sites");
    if (!g || !last || !last.explore) return;
    const pos = game.sitePositions();
    g.textContent = "";
    for (const [id, st] of Object.entries(last.explore.sites)) {
      if (!st.seen || !pos[id]) continue;
      const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
      t.setAttribute("x", mapX(pos[id].x).toFixed(1)); t.setAttribute("y", (mapY(pos[id].z) + 5).toFixed(1));
      t.setAttribute("class", "site-pin" + (st.done ? " done" : ""));
      t.setAttribute("text-anchor", "middle");
      t.textContent = SITE_ICON[id];
      const ti = document.createElementNS("http://www.w3.org/2000/svg", "title");
      ti.textContent = { wreck: "난파선", cave2: "속삭이는 동굴", ruins: "잊힌 유적", spring: "숨은 샘", cache: "보물 구덩이" }[id] + (st.done ? " (탐사 완료)" : "");
      t.appendChild(ti);
      g.appendChild(t);
    }
  }
  function renderExplore() {
    const box = $("explore-log");
    if (!box || !last || !last.explore) return;
    box.textContent = "";
    const NAMES = { wreck: "난파선", cave2: "속삭이는 동굴", ruins: "잊힌 유적", spring: "숨은 샘", cache: "보물 구덩이" };
    const seen = Object.entries(last.explore.sites).filter(([, st]) => st.seen);
    if (!seen.length) box.appendChild(mk("p", "bench-hint", "해안 어딘가에 난파선이 걸려 있다. 숨겨진 장소는 가까이 지나가면 발견할 수 있어요."));
    seen.forEach(([id, st]) => box.appendChild(mk("span", "chip " + (st.done ? "ok-pet" : ""), `${SITE_ICON[id]} ${NAMES[id]} · ${st.done ? "탐사 완료" : "탐사 중"}`)));
    (last.explore.journal || []).forEach(([icon, text]) => box.appendChild(mk("p", "explore-line", `${icon} ${text}`)));
  }
  function onIsland(seed) {
    layoutMap();
    $("island-seed").textContent = seed ? String(seed) : "기본";
  }

  // ---------- 파일 저장 / 불러오기 ----------
  function downloadFile(name, text) {
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  const fileInput = $("file-input");
  function openFilePicker() { fileInput.value = ""; fileInput.click(); }
  fileInput.addEventListener("change", async () => {
    const f = fileInput.files && fileInput.files[0];
    if (!f) return;
    if (f.size > 250000) { showToast("파일이 너무 큽니다. 무인도 표류 저장 파일(.island.json)만 불러올 수 있어요."); return; }
    if ($("screen-play").classList.contains("active") && !confirm("지금 진행 중인 게임은 닫히고, 파일의 저장 지점에서 이어합니다. 계속할까요?")) return;
    send({ type: "import", data: await f.text() });
  });
  $("btn-export").onclick = () => send({ type: "export" });
  $("btn-import").onclick = openFilePicker;
  $("btn-title-import").onclick = openFilePicker;

  if (/[?&]debug=1/.test(location.search)) window.__island = { game, phasePath, get last() { return last; }, canAct: () => canAct(), get state() { return { awaiting, selectionInProgress, actBusy, hasMenu: !!menu, placeMenu: menu && menu.placeMenu }; } }; // 자동 시험용 (주소에 ?debug=1을 붙였을 때만)

  connect();

})();
