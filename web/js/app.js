/**
 * 应用外壳入口（原生 ES Modules，零构建依赖 · v2.2）
 * 统一管理分区音效实例、西部启动页、开始菜单（西部玩法 + 中式玩法 + 多玩法局域网大厅）、
 * Android 原生壳衔接（shell=android）与 联机大厅 / 德州 / 斗地主 / 斗牛 / 21点 模式切换
 */
import { showTutorial, backFromTutorial } from "./shared/tutorial.js";
import { applySalon,groupCatalog,groupSwitcher } from "./shared/salons.js";
import { SoundEngine } from "./shared/audio.js";
import { ProfileClient } from "./shared/profileClient.js";
import { ProfileModal } from "./shared/profileModal.js";
import { TavernModal } from "./shared/tavernModal.js";
import { installLibrary } from "./shared/library.js";
import { modes as practiceModes } from "./shared/saveSlots.js";
import { slots, enterTable, leaveTable, saveTable, flush, playing, confirmCheckpoint } from "./shared/resume.js";
import { GuandanGame, BridgeGame } from "./games/partnershipView.js";
import { MahjongGame, MahjongModes } from "./games/mahjongView.js";
import { BluffGame, BluffModes } from "./games/bluffView.js";
import { GamblerGame } from "./games/gamblerView.js";
import { DominoGame, KnifeGame } from "./games/saloonView.js";
import { BlackjackGame } from "./blackjack.js";
import { HoldemGame } from "./holdem.js";
import { OfflineDoudizhuGame } from "./games/doudizhuView.js";
import { OfflineNiuNiuGame } from "./games/niuniuView.js";
import { OfflineZhajinhuaGame } from "./games/zhajinhuaView.js";
import { OfflineTuolajiGame } from "./games/tuolajiView.js";
import { OfflineTractorGame } from "./games/tractorView.js";
import { LanHoldemGame } from "./lan/lanHoldem.js";

const sound = new SoundEngine();
window.SoundEngine = SoundEngine;
window.CasinoSound = sound;
window.BlackjackGame = BlackjackGame;
window.HoldemGame = HoldemGame;
window.OfflineDoudizhuGame = OfflineDoudizhuGame;
window.OfflineNiuNiuGame = OfflineNiuNiuGame;
window.OfflineZhajinhuaGame = OfflineZhajinhuaGame;
window.OfflineTuolajiGame = OfflineTuolajiGame;
window.OfflineTractorGame = OfflineTractorGame;
window.LanHoldemGame = LanHoldemGame;

const SIDE_TABLES = ["bluff","mahjong","gambler","knife","domino","guandan","bridge"];
const GAMES = {
  mahjong: MahjongGame,
  ...Object.fromEntries(MahjongModes.map(mode=>[mode,MahjongGame])),
  bluff: BluffGame,
  ...Object.fromEntries(BluffModes.map(mode=>[mode,BluffGame])),
  gambler: GamblerGame,
  knife: KnifeGame,
  domino: DominoGame,
  guandan: GuandanGame,
  bridge: BridgeGame,
  blackjack: BlackjackGame,
  holdem: HoldemGame,
  doudizhu: OfflineDoudizhuGame,
  niuniu: OfflineNiuNiuGame,
  zhajinhua: OfflineZhajinhuaGame,
  tuolaji: OfflineTuolajiGame,
  tractor: OfflineTractorGame,
  "lan-holdem": LanHoldemGame,
};

const BRAND = {
  mahjong: { suit:"中", title:"麻将馆", sub:"JADE PARLOR" },
  ...Object.fromEntries(MahjongModes.map(mode=>[mode,{suit:"中",title:window.MahjongCore.configs[mode].name,sub:"JADE PARLOR"}])),
  bluff: {suit:"⚄",title:"吹牛B",sub:"HIGH BLUFF"},
  ...Object.fromEntries(BluffModes.map(mode=>[mode,{suit:"⚄",title:globalThis.BluffCore.configs[mode].name,sub:"HIGH BLUFF"}])),
  gambler: { suit:"✪", title:"荒野赌徒", sub:"THE LAST SALOON" },
  knife: { suit: "✦", title: "快刀戳指缝", sub: "FIVE MARKS" },
  domino: { suit: "⠿", title: "多米诺骨牌", sub: "DOUBLE SIX" },
  guandan: { suit: "♥", title: "掼蛋", sub: "GUANDAN · 2 ON 2" },
  bridge: { suit: "♠", title: "桥牌", sub: "CONTRACT BRIDGE" },
  blackjack: { suit: "♠", title: "荒野小镖客 · 21点", sub: "6 DECKS · PAYS 3:2 · STANDS ALL 17" },
  holdem: { suit: "♦", title: "荒野小镖客 · 单机德州", sub: "NO LIMIT HOLD'EM · SALOON AI" },
  doudizhu: { suit: "🃏", title: "荒野小镖客 · 欢乐斗地主", sub: "ROB & SCORE · CHINESE TEAHOUSE" },
  niuniu: { suit: "🐂", title: "荒野小镖客 · 明牌斗牛", sub: "BULLFIGHT · 4–6 PLAYERS" },
  zhajinhua: { suit: "💰", title: "荒野小镖客 · 炸金花", sub: "THREE-CARD BRAG · 4–6 PLAYERS" },
  tuolaji: { suit: "🚜", title: "荒野小镖客 · 拖拉机", sub: "STANDARD & DREAM WILD · 235 BEATS TRIPS" },
  tractor: { suit: "🏆", title: "荒野小镖客 · 升级 80 分", sub: "UPGRADE 80 · 2V2 · 108 CARDS" },
  "lan-holdem": { suit: "🤠", title: "荒野小镖客 · 联机", sub: "HOLD'EM · DDZ · NIUNIU · ZJH · TUOLAJI · 80" },
};

const urlParams = new URLSearchParams(window.location.search);
const isAndroidShell =
  urlParams.get("shell") === "android" || typeof window.AndroidLanBridge !== "undefined";

if (isAndroidShell) {
  document.documentElement.classList.add("is-android-shell");
  document.body.classList.add("android-shell");
}

let current = null;
let toastTimer = null;

const el = {
  splash: document.getElementById("app-splash"),
  startMenu: document.getElementById("start-menu-overlay"),
  startLanBtn: document.getElementById("start-lan-btn"),
  startMoreToggle: document.getElementById("start-more-toggle"),
  soloBack: document.getElementById("solo-back"),
  startMoreList: document.getElementById("start-more-list"),
  startHoldemBtn: document.getElementById("start-holdem-btn"),
  startBjBtn: document.getElementById("start-bj-btn"),
  startDdzBtn: document.getElementById("start-ddz-btn"),
  startNnBtn: document.getElementById("start-nn-btn"),
  startZjhBtn: document.getElementById("start-zjh-btn"),
  startTuolajiBtn: document.getElementById("start-tuolaji-btn"),
  startTractorBtn: document.getElementById("start-tractor-btn"),
  startTavernBtn: document.getElementById("start-tavern-btn"),
  tavernOpenBtn: document.getElementById("tavern-open-btn"),
  profileOpenBtn: document.getElementById("profile-open-btn"),
  homeMenuBtn: document.getElementById("home-menu-btn"),
  suit: document.getElementById("brand-suit"),
  title: document.getElementById("brand-title"),
  sub: document.getElementById("brand-sub"),
  label1: document.getElementById("stat-label-1"),
  value1: document.getElementById("stat-value-1"),
  label2: document.getElementById("stat-label-2"),
  value2: document.getElementById("stat-value-2"),
  bjView: document.getElementById("blackjack-view"),
  hdView: document.getElementById("holdem-view"),
  ddzView: document.getElementById("doudizhu-view"),
  nnView: document.getElementById("niuniu-view"),
  zjhView: document.getElementById("zhajinhua-view"),
  tljView: document.getElementById("tuolaji-view"),
  trcView: document.getElementById("tractor-view"),
  lanView: document.getElementById("lan-holdem-view"),
  bjControls: document.getElementById("blackjack-controls"),
  hdControls: document.getElementById("holdem-controls"),
  ddzControls: document.getElementById("doudizhu-controls"),
  nnControls: document.getElementById("niuniu-controls"),
  zjhControls: document.getElementById("zhajinhua-controls"),
  tljControls: document.getElementById("tuolaji-controls"),
  trcControls: document.getElementById("tractor-controls"),
  lanControls: document.getElementById("lan-holdem-controls"),
  lanDdzControls: document.getElementById("lan-doudizhu-controls"),
  lanNnControls: document.getElementById("lan-niuniu-controls"),
  lanZjhControls: document.getElementById("lan-zhajinhua-controls"),
  lanTljControls: document.getElementById("lan-tuolaji-controls"),
  lanTrcControls: document.getElementById("lan-tractor-controls"),
  toast: document.getElementById("toast-banner"),
  soundBtn: document.getElementById("sound-toggle-btn"),
  soundIcon: document.getElementById("sound-icon"),
  soundText: document.getElementById("sound-text"),
  bgmBtn: document.getElementById("bgm-toggle-btn"),
  bgmIcon: document.getElementById("bgm-icon"),
  bgmText: document.getElementById("bgm-text"),
  bgmNextBtn: document.getElementById("bgm-next-btn"),
  resetBtn: document.getElementById("reset-bankroll-btn"),
  appRoot: document.querySelector(".casino-app"),
  landscapeTopbarFab: document.getElementById("landscape-topbar-fab"),
};

function setLandscapeTopbarOpen(open) {
  if (!el.appRoot || !el.landscapeTopbarFab) return;
  el.appRoot.classList.toggle("topbar-open", Boolean(open));
  el.landscapeTopbarFab.textContent = open ? "✕ 收起" : "☰ 菜单";
}

const leaveDialog = document.getElementById("leave-dialog");
const leaveCancel = document.getElementById("leave-cancel");
const leaveConfirm = document.getElementById("leave-confirm");
const leaveDetail = document.getElementById("leave-detail");
let leaving = false;

function inRoom() {
  return current === "lan-holdem" && LanHoldemGame.inRoom();
}

function cancelLeave() {
  if (leaving) return;
  leaveDialog.close();
  leaveConfirm.onclick = null;
}
leaveCancel.onclick = cancelLeave;
leaveDialog.oncancel = e => { e.preventDefault(); cancelLeave(); };

function closeTable() {
  const pending = leaveTable();
  if (current) GAMES[current].destroy();
  current = null;
  return pending;
}

function requestLeave(next, target = "", roomAction = "") {
  if (leaving || leaveDialog.open) return;
  const local = playing();
  if (!local && !inRoom()) return next();
  const giveUpSeat = roomAction === "quit";
  if (current === "knife") KnifeGame.pause();
  const source = current;
  const seat = inRoom() && LanHoldemGame.roomId();
  document.getElementById("leave-game").textContent = BRAND[current].title.replace("荒野小镖客 · ", "");
  document.getElementById("leave-title").textContent = giveUpSeat ? "确定退出房间？"
    : roomAction === "lobby" ? "全桌返回大厅？"
    : target ? "切换到" + target + "？" : "返回主菜单？";
  leaveDetail.textContent = local
    ? "将保存当前进度" + (ProfileClient.isLoggedIn() ? "并尝试同步到云端。离线时先保存在本机。" : "到本机。") + "回来时选「继续上局」。"
    : giveUpSeat ? "退出会放弃当前座位，不能通过本地存档恢复。"
    : roomAction === "lobby" ? "这会结束全桌当前对局。金币按服务器已结算的结果处理，无法在本机续局。"
    : roomAction === "switch" ? "房间里的所有玩家都会换玩法，练习筹码将按新桌设置重置。酒馆金币按服务器结算。"
    : "联机牌局由房间管理。离开后对局可能继续，座位和金币按房间规则处理。";
  if (!local && LanHoldemGame.party()) {
    leaveDetail.textContent = giveUpSeat
      ? "将放弃聚会座位。未完成的一局立即作废，已完成的战报保留。"
      : roomAction === "switch" || roomAction === "lobby"
      ? "全桌将回到大厅，其他玩家需要重新准备。战报保留，只计桌分。"
      : "暂离后保座 3 分钟，超时会作废未完成的这一局。房主权限自动转让给在线玩家。";
  }
  const label = giveUpSeat ? "确认退出" : roomAction === "lobby" ? "确认返回" : (local ? "保存并" : "确认") + (target ? "切换" : "离开");
  leaveCancel.disabled = leaveConfirm.disabled = false;
  leaveConfirm.textContent = label;
  leaveConfirm.onclick = async () => {
    if (leaving || source !== current) return;
    if (!local && seat !== LanHoldemGame.roomId()) return cancelLeave();
    if (local) {
      leaveConfirm.disabled = true;
      leaveDetail.textContent = "正在等发牌或结算完成，再保存本局…";
      const until = Date.now() + 20000;
      while (GAMES[source].canSave?.() === false && Date.now() < until) {
        await new Promise(resolve => setTimeout(resolve, 60));
        if (!leaveDialog.open || leaveConfirm.onclick !== confirmAction || current !== source) return;
      }
      if (GAMES[source].canSave?.() === false || !confirmCheckpoint()) {
        leaveDetail.textContent = "尚未离桌。请等本局完成发牌或结算，检查存储空间和其他窗口后再试。";
        leaveConfirm.disabled = false;
        leaveConfirm.textContent = "重试保存";
        return;
      }
    }
    leaveConfirm.onclick = null;
    leaveDialog.close();
    next();
  };
  const confirmAction = leaveConfirm.onclick;
  leaveDialog.showModal();
  leaveCancel.focus({preventScroll:true});
}

function leaveForAndroid(callback) {
  leaving = true;
  const pending = closeTable();
  Promise.race([pending, new Promise(resolve => setTimeout(resolve, 2000))])
    .finally(() => { leaving = false; callback(); });
}

function showStartMenu(open) {
  if (!el.startMenu) return;
  if (!open) return el.startMenu.classList.add("hidden");
  requestLeave(() => {
    if (isAndroidShell && window.AndroidLanBridge?.openStartMenu) {
      return leaveForAndroid(() => window.AndroidLanBridge.openStartMenu());
    }
    closeTable();
    applySalon("home",sound);
    setSoloMenu(false);
    el.startMenu.classList.remove("hidden");
    refreshLibrary();
  });
}

if (!isAndroidShell) window.addEventListener("beforeunload", e => {
  if (!playing() && !inRoom()) return;
  if (current === "knife") KnifeGame.pause();
  flush();
  e.preventDefault();
  e.returnValue = true;
});

function resolveModeParam(raw) {
  if (!raw) return null;
  const v = String(raw).toLowerCase();
  if (SIDE_TABLES.includes(v) || BluffModes.includes(v) || MahjongModes.includes(v)) return v;
  if (v === "lan" || v === "lan-holdem") return "lan-holdem";
  if (v === "holdem" || v === "single") return "holdem";
  if (v === "blackjack" || v === "bj" || v === "21") return "blackjack";
  if (v === "doudizhu" || v === "ddz") return "doudizhu";
  if (v === "niuniu" || v === "nn" || v === "bull") return "niuniu";
  if (v === "zhajinhua" || v === "zjh" || v === "goldenflower") return "zhajinhua";
  if (v === "tuolaji" || v === "tlj" || v === "dream") return "tuolaji";
  if (v === "tractor" || v === "shengji" || v === "80") return "tractor";
  return null;
}

function switchMode(mode, playSound = true) {
  if (!Object.hasOwn(GAMES, mode) || current === mode) return;
  requestLeave(() => startMode(mode, playSound), BRAND[mode].title.replace("荒野小镖客 · ", ""));
}

function startMode(mode, playSound) {
  closeTable();
  current = mode;
  el.appRoot.classList.remove("is-lan-guandan");
  const table = BluffModes.includes(mode) ? "bluff" : MahjongModes.includes(mode) ? "mahjong" : mode;
  el.appRoot.classList.toggle("saloon-mini", SIDE_TABLES.includes(table));
  for (const id of SIDE_TABLES) document.getElementById(id + "-view").classList.toggle("active", id === table);

  document.querySelectorAll(".mode-btn").forEach((btn) => {
    const on = btn.dataset.mode === table;
    btn.classList.toggle("active", on);
    btn.setAttribute(isAndroidShell ? "aria-selected" : "aria-pressed", String(on));
  });

  el.bjView.classList.toggle("active", mode === "blackjack");
  el.hdView.classList.toggle("active", mode === "holdem");
  if (el.ddzView) el.ddzView.classList.toggle("active", mode === "doudizhu");
  if (el.appRoot) el.appRoot.classList.toggle("is-ddz-mode", mode === "doudizhu");
  if (mode !== "lan-holdem" && el.appRoot) el.appRoot.classList.remove("is-lan-ddz-stage");
  if (el.nnView) el.nnView.classList.toggle("active", mode === "niuniu");
  if (el.zjhView) el.zjhView.classList.toggle("active", mode === "zhajinhua");
  if (el.tljView) el.tljView.classList.toggle("active", mode === "tuolaji");
  if (el.trcView) el.trcView.classList.toggle("active", mode === "tractor");
  el.lanView.classList.toggle("active", mode === "lan-holdem");

  el.bjControls.classList.toggle("hidden", mode !== "blackjack");
  el.hdControls.classList.toggle("hidden", mode !== "holdem");
  if (el.ddzControls) el.ddzControls.classList.toggle("hidden", mode !== "doudizhu");
  if (el.nnControls) el.nnControls.classList.toggle("hidden", mode !== "niuniu");
  if (el.zjhControls) el.zjhControls.classList.toggle("hidden", mode !== "zhajinhua");
  if (el.tljControls) el.tljControls.classList.toggle("hidden", mode !== "tuolaji");
  if (el.trcControls) el.trcControls.classList.toggle("hidden", mode !== "tractor");
  el.lanControls.classList.toggle("hidden", mode !== "lan-holdem");
  if (mode !== "lan-holdem") {
    if (el.lanDdzControls) el.lanDdzControls.classList.add("hidden");
    if (el.lanNnControls) el.lanNnControls.classList.add("hidden");
    if (el.lanZjhControls) el.lanZjhControls.classList.add("hidden");
    if (el.lanTljControls) el.lanTljControls.classList.add("hidden");
    if (el.lanTrcControls) el.lanTrcControls.classList.add("hidden");
  }

  // 所有模式均保留「抢劫」按钮，支持随时执行每日抢劫
  if (el.resetBtn) {
    el.resetBtn.classList.remove("hidden");
  }

  el.suit.textContent = BRAND[mode].suit;
  const title = BRAND[mode].title;
  const prefix = "荒野小镖客 · ";
  if (title.startsWith(prefix)) {
    const name = document.createElement("span");
    name.className = "game-prefix";
    name.textContent = prefix;
    el.title.replaceChildren(name, title.slice(prefix.length));
  } else el.title.textContent = title;
  el.sub.textContent = BRAND[mode].sub;
  el.sub.style.display = BRAND[mode].sub ? "" : "none";

  if(mode!=="lan-holdem")applySalon(mode,sound);

  if (mode === "lan-holdem" || mode === "mahjong" || mode === "bluff") GAMES[mode].init();
  else enterTable(mode, BRAND[mode].title.replace("荒野小镖客 · ", ""),
    saved => table === "mahjong" || table === "bluff" ? GAMES[mode].init(saved,mode) : GAMES[mode].init(saved),
    () => table === "mahjong" || table === "bluff" ? switchMode(table) : showStartMenu(true));
  syncAudioUi();
  if (playSound) {
    sound.playChip(mode === "holdem" ? 170 : mode === "doudizhu" || mode === "tractor" ? 220 : 120);
  }
}

window.CasinoShell = {
  saveTable,
  confirmExitRoom(leave) {
    requestLeave(leave, "", "quit");
  },
  confirmRoomChange(change, target) {
    requestLeave(change, target, target ? "switch" : "lobby");
  },
  requestAndroidSwitch() {
    if (isAndroidShell) requestLeave(() => leaveForAndroid(() => window.AndroidLanBridge.finishSwitch()), "联机大厅");
  },
  back() {
    if (backFromTutorial()) return;
    const partyDialog = document.getElementById("party-dialog");
    if (partyDialog.open) return partyDialog.close();
    const gift = document.getElementById("lan-gifts");
    if (gift.open) return gift.close();
    if (leaveDialog.open) return cancelLeave();
    showStartMenu(true);
  },
  setStats(label1, value1, label2, value2) {
    const label = text => String(text).replace(/([\u4e00-\u9fff])\s+[A-Z]+$/, "$1");
    el.label1.textContent = label(label1);
    el.value1.textContent = value1;
    el.label2.textContent = label(label2);
    el.value2.textContent = value2;
  },
  toast(msg, duration = 3000) {
    el.toast.textContent = msg;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("show"), duration);
  },
  switchMode(mode) {
    showStartMenu(false);
    switchMode(resolveModeParam(mode) || mode, true);
  },
  openStartMenu() {
    if (!playing() && leaveDialog.open) cancelLeave();
    showStartMenu(true);
  },
  get sound() {
    return sound;
  },
};

document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    switchMode(btn.dataset.mode, true);
    setLandscapeTopbarOpen(false);
  });
});

if (el.homeMenuBtn) {
  el.homeMenuBtn.addEventListener("click", () => {
    sound.playClick();
    setLandscapeTopbarOpen(false);
    showStartMenu(true);
  });
}

if (el.landscapeTopbarFab) {
  el.landscapeTopbarFab.addEventListener("click", () => {
    const isOpen = el.appRoot && el.appRoot.classList.contains("topbar-open");
    setLandscapeTopbarOpen(!isOpen);
  });
}

function syncAudioUi() {
  const muted = sound.muted;
  if (el.soundBtn) el.soundBtn.classList.toggle("muted", muted);
  if (el.soundIcon) el.soundIcon.textContent = muted ? "🔇" : "🔊";
  if (el.soundText) el.soundText.textContent = muted ? "已静音" : "音效开";
  const st = sound.getBgmState();
  const on = st.enabled && !muted;
  if (el.bgmBtn) el.bgmBtn.classList.toggle("muted", !on);
  if (el.bgmIcon) el.bgmIcon.textContent = on ? "🎵" : "🔕";
  if (el.bgmText) el.bgmText.textContent = on ? "音乐开" : "音乐关";
}

sound.setBgmTrackListener((title) => {
  syncAudioUi();
  if (title) window.CasinoShell.toast(`🎵 BGM：${title}`, 2400);
});

function handleToggleMute() {
  sound.toggleMute();
  syncAudioUi();
}

function handleToggleBgm() {
  const enabled = sound.toggleBgm();
  syncAudioUi();
  if (!enabled) {
    window.CasinoShell.toast("已关闭背景音乐（保留牌桌音效）", 2000);
  }
}

function handleNextBgm() {
  if (sound.muted) {
    window.CasinoShell.toast("当前已总静音，请先打开音效开关", 2000);
    return;
  }
  sound.nextBgm();
  syncAudioUi();
}

el.soundBtn.addEventListener("click", handleToggleMute);
if (el.bgmBtn) el.bgmBtn.addEventListener("click", handleToggleBgm);
if (el.bgmNextBtn) el.bgmNextBtn.addEventListener("click", handleNextBgm);

// Tutorial hands never enter the game engine or allocate a save slot.
function openSchool(onClose) {
  showTutorial({ onClose, onStart: mode => window.CasinoShell.switchMode(mode) });
}
document.getElementById("learn-open").onclick = () => openSchool();
document.getElementById("learn-table").onclick = () => {
  if (current === "knife") KnifeGame.pause();
  showTutorial({
    mode: current === "lan-holdem" ? LanHoldemGame.tutorialMode() : current,
    online: inRoom()
  });
};

// 开始菜单交互
for (const mode of SIDE_TABLES) {
  document.getElementById("start-" + mode + "-btn").addEventListener("click", () => window.CasinoShell.switchMode(mode));
}
if (el.startLanBtn) {
  el.startLanBtn.addEventListener("click", () => {
    showStartMenu(false);
    switchMode("lan-holdem", true);
  });
}

if (el.startHoldemBtn) {
  el.startHoldemBtn.addEventListener("click", () => {
    showStartMenu(false);
    switchMode("holdem", true);
  });
}

if (el.startBjBtn) {
  el.startBjBtn.addEventListener("click", () => {
    showStartMenu(false);
    switchMode("blackjack", true);
  });
}

if (el.startDdzBtn) {
  el.startDdzBtn.addEventListener("click", () => {
    showStartMenu(false);
    switchMode("doudizhu", true);
  });
}

if (el.startNnBtn) {
  el.startNnBtn.addEventListener("click", () => {
    showStartMenu(false);
    switchMode("niuniu", true);
  });
}

if (el.startZjhBtn) {
  el.startZjhBtn.addEventListener("click", () => {
    showStartMenu(false);
    switchMode("zhajinhua", true);
  });
}

if (el.startTuolajiBtn) {
  el.startTuolajiBtn.addEventListener("click", () => {
    showStartMenu(false);
    switchMode("tuolaji", true);
  });
}

if (el.startTractorBtn) {
  el.startTractorBtn.addEventListener("click", () => {
    showStartMenu(false);
    switchMode("tractor", true);
  });
}

function setSoloMenu(expanded) {
  el.startMenu.classList.toggle("show-solo", expanded);
  el.startMoreList.classList.toggle("hidden", !expanded);
  el.startMoreToggle.setAttribute("aria-expanded", String(expanded));
  el.startMenu.scrollTop = 0;
}
el.startMoreToggle.addEventListener("click", () => {
  sound.playClick();
  setSoloMenu(true);
  el.soloBack.focus({ preventScroll: true });
});
el.soloBack.addEventListener("click", () => {
  sound.playClick();
  setSoloMenu(false);
  el.startMoreToggle.focus({ preventScroll: true });
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || document.getElementById("party-dialog").open || leaveDialog.open || document.getElementById("tutorial")?.open || document.getElementById("lan-gifts").open) return;
  if (!document.getElementById("resume-dialog").hidden) return showStartMenu(true);
  if (TavernModal.isOpen) TavernModal.close();
  else if (ProfileModal.isOpen) ProfileModal.close();
  else if (!el.startMenu.classList.contains("hidden") && el.startMenu.classList.contains("show-solo")) el.soloBack.click();
});

syncAudioUi();

function setActionLabel(button, icon, text) {
  const mark = document.createElement("span");
  mark.className = "action-mark";
  mark.setAttribute("aria-hidden","true");
  mark.textContent = icon;
  button.replaceChildren(mark, text);
}

function syncProfileButtons() {
  const logged = ProfileClient.isLoggedIn();
  const cash = ProfileClient.getCash();
  const shortCoins = `$${cash.toLocaleString("en-US")}`;
  const pending = ProfileClient.getPendingQueue().length;
  const syncDot = pending > 0 ? (ProfileClient.syncStatus === "failed" ? "⚠" : "↻") : "";
  if (el.profileOpenBtn) {
    setActionLabel(el.profileOpenBtn, "🏦", logged ? shortCoins + syncDot : "登录/商店");
  }
  if (el.tavernOpenBtn) {
    setActionLabel(el.tavernOpenBtn, "🏚️", (logged && ProfileClient.getProfile().tavern?.name) || "酒馆");
  }
  if (el.resetBtn) {
    const ds = logged && ProfileClient.getProfile()?.dailyStatus;
    const canRob = logged ? Boolean(ds && ds.canRob) : ProfileClient.canGuestRobToday();
    setActionLabel(el.resetBtn, "🔫", canRob ? "抢劫" : "今日已抢");
    el.resetBtn.classList.toggle("muted", !canRob);
  }
}

ProfileModal.init();
TavernModal.init();
ProfileClient.onChange(syncProfileButtons);
const openTavernOnStart = isAndroidShell && urlParams.get("panel") === "tavern";
if (!openTavernOnStart) ProfileClient.bootstrap().then(syncProfileButtons);
syncProfileButtons();

if (el.tavernOpenBtn) {
  el.tavernOpenBtn.addEventListener("click", () => {
    sound.playClick();
    setLandscapeTopbarOpen(false);
    TavernModal.open("hall");
  });
}
if (el.startTavernBtn) {
  el.startTavernBtn.addEventListener("click", () => {
    sound.playClick();
    TavernModal.open("hall");
  });
}
if (el.profileOpenBtn) {
  el.profileOpenBtn.addEventListener("click", () => {
    sound.playClick();
    setLandscapeTopbarOpen(false);
    ProfileModal.open("account");
  });
}
el.resetBtn.addEventListener("click", async () => {
  // The three targets share one claim. Opening the chooser must never spend it.
  if (ProfileClient.isLoggedIn()) {
    setLandscapeTopbarOpen(false);
    await ProfileModal.open("account");
    if (ProfileModal.isOpen && ProfileModal.activeTab === "account") {
      ProfileModal.root.querySelector(".pf-daily-grid")?.scrollIntoView({block: "nearest"});
    }
    return;
  }
  try {
    const res = await ProfileClient.claimDailyRob("general_store");
    const crit = res.isCrit ? "（暴击 ×1.5！）" : "";
    const tip = res.isGuest ? " · 登录云账号解锁3选1与酒馆" : "";
    window.CasinoShell.toast(`🔫 抢劫「${res.targetName || "杂货铺"}」+${res.amount.toLocaleString("en-US")}${crit}${tip}`, 3800);
    if (playing() && res.isGuest) GAMES[current]?.creditReward?.(res.amount);
  } catch (err) {
    window.CasinoShell.toast(err.message || "今日已抢劫，可打开「档案/商店」查看分红或升级", 3600);
    if (err.code === "ROB_ALREADY_CLAIMED") {
      ProfileModal.open("account");
    }
  }
});

window.__WSP_APP_BOOTED__ = true;

// 默认以局域网德州为主模式，支持 ?mode=holdem / ?mode=blackjack / ?mode=lan / ?room=XXXX
groupCatalog(el.startMoreList,true);
const refreshLibrary = isAndroidShell ? () => {} : installLibrary(slots, practiceModes, BRAND);
if (!isAndroidShell) {
  ProfileClient.onChange(refreshLibrary);
  window.addEventListener("wsp-slot-change",refreshLibrary);
}
if(!isAndroidShell)groupSwitcher();
const explicitMode = resolveModeParam(urlParams.get("mode"));
const hasRoomInvite = Boolean(urlParams.get("room"));
const initialMode = hasRoomInvite ? "lan-holdem" : explicitMode || "lan-holdem";
const skipWebSplash =
  isAndroidShell || urlParams.get("nosplash") === "1" || hasRoomInvite || Boolean(explicitMode);

const learning = !hasRoomInvite && urlParams.get("mode") === "learn";
if (!learning) switchMode(initialMode, false);
if (openTavernOnStart) TavernModal.open("hall");

if (learning) {
  el.splash?.classList.add("hidden");
  applySalon("home", sound);
  if (isAndroidShell && window.AndroidLanBridge?.openStartMenu) {
    showStartMenu(false);
    openSchool(() => window.AndroidLanBridge.openStartMenu());
  } else {
    el.startMenu.classList.remove("hidden");
    refreshLibrary();
    setSoloMenu(true);
    openSchool();
  }
} else if (skipWebSplash) {
  if (el.splash) el.splash.classList.add("hidden");
  showStartMenu(false);
} else {
  applySalon("home", sound);
  // 网页浏览器首次打开：播放 ~900ms 荒野启动画面后进入开始菜单（轻触可立即跳过）
  let splashClosed = false;
  const finishSplash = () => {
    if (splashClosed) return;
    splashClosed = true;
    if (el.splash) {
      el.splash.classList.add("fade-out");
      setTimeout(() => el.splash.classList.add("hidden"), 320);
    }
    showStartMenu(true);
  };
  if (el.splash) {
    el.splash.addEventListener("click", finishSplash, { once: true });
    setTimeout(finishSplash, 950);
  } else {
    showStartMenu(true);
  }
}

// 首帧渲染完成后温和尝试启动当前分区的 BGM（WebView 自动播放直接生效，浏览器等待首次手势）
setTimeout(() => {
  sound.tryStartBgm();
}, 420);
