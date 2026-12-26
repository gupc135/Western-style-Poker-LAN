import { dealDomino, canLay, moves, playDomino, botMove, knifeRound, strike } from "./saloonCore.js";

const patterns = [[], [4], [0,8], [0,4,8], [0,2,6,8], [0,2,4,6,8], [0,2,3,5,6,8]];
function half(n) {
  return '<span class="bone-half">' + patterns[n].map(i =>
    '<i style="grid-area:' + (1 + Math.floor(i/3)) + '/' + (1 + i%3) + '"></i>').join("") + '</span>';
}
function bone(tile) {
  return '<span class="bone" aria-label="' + tile.join(" 和 ") + '">' + half(tile[0]) + half(tile[1]) + '</span>';
}
function frame(mode, eyebrow, name) {
  const root = document.getElementById(mode + "-view");
  root.innerHTML = `<div class="saloon-board">
    <header><div><small>${eyebrow}</small><h2>${name}</h2></div><strong></strong></header>
    <div class="saloon-play"></div><div class="saloon-choices"></div><p class="saloon-how"></p>
  </div>`;
  return root;
}
export const DominoGame = (() => {
  let s, root, timer, picked;
  function play(move) {
    if (playDomino(s, move)) {
      window.CasinoSound?.playChip(100);
      picked = null;
      render();
    }
  }
  function render() {
    clearTimeout(timer);
    const over = s.phase === "ended";
    const available = moves(s);
    const last = s.line.length - 1;
    const show = selector => root.querySelector(selector);
    const actions = show(".saloon-choices");
    show("strong").textContent = "你 " + s.scores[0] + "　∶　" + s.scores[1] + " 酒保";
    const playArea = show(".saloon-play");
    playArea.innerHTML = `
      <div class="bone-rival"><small>酒保手牌 × ${s.bot.length}</small>
      <div>${s.bot.map(t => over ? bone(t) : '<i></i>').join("")}</div><small>余牌 ${s.pile.length}</small></div>
      <div class="bone-track"><b>${s.line[0]?.[0] ?? "◇"}</b>
      <div class="bone-chain">${s.line.length ? s.line.map(bone).join("") : "在桌面放下第一块骨牌"}</div>
      <b>${s.line[last]?.[1] ?? "◇"}</b></div>
      <p></p>
      <div class="bone-hand">${s.hand.map((t,i) => {
        const ok = !s.turn && available.some(m => m.index === i);
        return `<button type="button" data-pick="${i}" aria-label="${t.join(" 和 ")}"
          class="${i === picked ? "pick" : ""}" ${ok ? "" : "disabled"}>${bone(t)}</button>`;
      }).join("")}</div>`;
    const chain = show(".bone-chain");
    if (s.lastSide === "right") chain.scrollLeft = chain.scrollWidth;
    show(".saloon-play p").textContent = s.note;
    actions.replaceChildren();
    function button(label, handler, disabled = false) {
      const b = document.createElement("button");
      b.textContent = label;
      b.disabled = disabled;
      b.onclick = handler;
      actions.append(b);
    }
    if (over) button(Math.max(...s.scores) >= 50 ? "再来一场" : "下一局", () => { s = dealDomino(s); render(); });
    else if (s.turn) {
      actions.textContent = "酒保正在考虑…";
      timer = setTimeout(() => play(botMove(s)), 620);
    } else if (!available.length) button(s.pile.length ? "摸一块" : "无牌 · 跳过", () => play());
    else if (picked === null) actions.textContent = "轮到你了 · 选择亮起的骨牌";
    else for (const side of ["left","right"]) {
      button(side === "left" ? "接左端" : "接右端", () => play({index:picked,side}), !canLay(s,s.hand[picked],side));
    }
    window.CasinoShell.setStats("多米诺", "第 " + s.handNo + " 局", "目标", "50 分");
    window.CasinoShell.saveTable("domino", s);
  }
  function init(saved) {
    root = frame("domino", "DOUBLE SIX　/　01", "多米诺骨牌");
    root.querySelector(".saloon-how").textContent = "点数相同才能相接。无牌可接时摸牌，牌堆空了就跳过。一方出完或双方都跳过时，余点少者获得差值。先到 50 分获胜。";
    s = saved || dealDomino();
    picked = null;
    root.onclick = e => {
      const b = e.target.closest("[data-pick]");
      if (!b || b.disabled) return;
      const index = Number(b.dataset.pick);
      const choices = moves(s).filter(m => m.index === index);
      if (choices.length === 1 || !s.line.length) play(choices[0]);
      else { picked = picked === index ? null : index; render(); }
    };
    render();
  }
  function destroy() {
    clearTimeout(timer);
    if (root) { root.onclick = null; root.replaceChildren(); }
    root = s = null;
  }
  return { init, destroy };
})();

const handArt = `<svg class="knife-hand" viewBox="0 0 500 210" aria-hidden="true">
 <defs><linearGradient id="hide-glove" x2="0" y2="1"><stop stop-color="#e4ab62"/><stop offset="1" stop-color="#8a4828"/></linearGradient></defs>
 <g stroke="#552f1b" stroke-width="3" fill="url(#hide-glove)" stroke-linejoin="round">
 <path d="M170 224 L169 194 Q139 188 120 165 L63 113 Q47 96 61 83 Q73 74 91 84 L132 111 L85 39 Q76 20 93 13 Q107 8 117 24 L170 98 Q176 103 177 90 L178 25 Q178 5 197 4 Q215 4 216 24 L224 94 Q228 102 233 94 L279 23 Q289 7 305 13 Q321 22 312 41 L275 109 Q275 116 283 111 L380 58 Q400 46 409 61 Q420 77 401 90 L322 146 Q307 187 283 197 L283 224Z"/>
 <path d="M149 122 Q194 148 252 131 M266 148 Q236 177 244 192 M179 178 Q183 155 159 141 M93 99 L82 113 M116 49 L102 59 M184 44 L210 44 M283 44 L302 54 M368 76 L378 92" stroke="#8f502e" fill="none"/>
 <path d="M155 186 Q230 203 297 186 L300 213 L151 216Z" fill="#522d20"/>
 <path d="M156 192 Q230 209 297 192" stroke="#edb669" stroke-dasharray="5 5"/>
 </g></svg>`;
const blade = `<svg viewBox="0 0 38 96" class="quick-blade" aria-hidden="true">
 <path d="M14 34H30L24 74 10 94Z" fill="#fff4d2" stroke="#472916" stroke-width="1.5"/>
 <path d="M26 36L19 74 10 94 24 74 30 34Z" fill="#97a2a7"/>
 <rect x="14" y="3" width="17" height="34" rx="5" fill="#68321e" stroke="#fab65d" stroke-width="3"/>
 <path d="M16 14L29 10 M16 22L29 18 M16 30L29 26 M5 36H36" stroke="#ffcf76" stroke-width="3"/></svg>`;
export const KnifeGame = (() => {
  let root, s, end, tick;
  const el = selector => root.querySelector(selector);
  function left() { return Math.max(0, Math.min(1, (end - performance.now()) / s.period)); }
  function save() {
    const running = s.phase === "running";
    window.CasinoShell.saveTable("knife", running ? { ...s, phase:"paused", remaining:Math.max(0.05,left()) } : s);
  }
  function clock() {
    if (s.phase !== "running") return;
    el(".quick-clock i").style.transform = "scaleX(" + left() + ")";
    if (left() <= 0) return tap(-1);
    tick = requestAnimationFrame(clock);
  }
  function tap(index) {
    if (s.phase !== "running") return;
    cancelAnimationFrame(tick);
    const hit = strike(s, index, left());
    if (hit) {
      window.CasinoSound?.playChip(120);
      const target = el('[data-gap="' + index + '"]');
      target.insertAdjacentHTML("beforeend", blade);
      const svg = target.lastElementChild;
      setTimeout(() => svg.remove(), 240);
    } else {
      el(".knife-desk").animate?.([{transform:"translateX(-4px)"},{transform:"translateX(4px)"},{transform:"none"}], 180);
    }
    end = performance.now() + s.period;
    render(hit ? "命中 · 连击 " + s.streak : index < 0 ? "慢了一拍" : "点错了");
  }
  function pause() {
    if (s?.phase !== "running") return;
    cancelAnimationFrame(tick);
    s.remaining = Math.max(0.05, left());
    s.phase = "paused";
    render();
  }
  function render(note) {
    const running = s.phase === "running", finished = s.phase === "finished";
    const won = s.hits === s.goal;
    el("strong").textContent = "第 " + s.level + " 关　" + s.score + " 分";
    el(".knife-stats").textContent = "机会 " + "◆".repeat(s.lives) + "◇".repeat(3-s.lives) + "　命中 " + s.hits + " / " + s.goal;
    el(".knife-caption").textContent = finished ? (won ? "过关！下一关节拍加快" : "本轮结束 · 最佳 " + s.best + " 分")
      : running ? (note || "跟着金色标记") : s.phase === "paused" ? "已暂停 · 继续后恢复节拍" : "先看准金色标记";
    for (const b of root.querySelectorAll("[data-gap]")) {
      b.classList.toggle("lit", !finished && Number(b.dataset.gap) === s.target);
      b.disabled = !running;
    }
    el(".saloon-choices button").textContent = running ? "暂停" : finished ? (won ? "下一关" : "再试一次") : s.phase === "paused" ? "继续挑战" : "开始挑战";
    window.CasinoShell.setStats("连击", s.streak, "最佳", s.best);
    if (running) clock();
    else el(".quick-clock i").style.transform = "scaleX(" + s.remaining + ")";
    save();
  }
  function toggle() {
    if (s.phase === "running") return pause();
    if (s.phase === "finished") s = knifeRound(s);
    s.phase = "running";
    end = performance.now() + s.remaining * s.period;
    render();
  }
  function key(e) {
    if (!e.repeat && /^[1-5]$/.test(e.key) && !e.target.matches("input,textarea")) tap(Number(e.key)-1);
  }
  function init(saved) {
    root = frame("knife", "FIVE MARKS　/　02", "快刀戳指缝");
    s = saved || knifeRound();
    el(".saloon-play").innerHTML = `<div class="knife-stats"></div><div class="quick-clock"><i></i></div>
      <div class="knife-desk">${handArt}${[1,2,3,4,5].map((n,i) => '<button data-gap="'+i+'">'+n+'</button>').join("")}</div>
      <p class="knife-caption"></p>`;
    el(".saloon-choices").innerHTML = "<button></button>";
    el(".saloon-how").textContent = "倒计时内点亮金色指缝，或按键盘 1～5。点错或超时扣一次机会。仅限游戏内挑战。";
    el(".saloon-choices button").onclick = toggle;
    el(".knife-desk").onclick = e => { const gap = e.target.closest("[data-gap]"); if (gap) tap(Number(gap.dataset.gap)); };
    document.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", pause);
    window.addEventListener("blur", pause);
    render();
  }
  function destroy() {
    if (!root) return;
    pause();
    cancelAnimationFrame(tick);
    document.removeEventListener("keydown", key);
    document.removeEventListener("visibilitychange", pause);
    window.removeEventListener("blur", pause);
    root.replaceChildren();
    root = s = null;
  }
  return { init, destroy, pause };
})();
