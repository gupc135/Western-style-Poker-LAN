/**
 * 应用外壳入口（原生 ES Modules，零构建依赖 · v2.2）
 * 统一管理双主题音效实例、西部启动页、开始菜单（西部玩法 + 中式玩法 + 多玩法局域网大厅）、
 * Android 原生壳衔接（shell=android）与 联机大厅 / 德州 / 斗地主 / 斗牛 / 21点 模式切换
 */
import { SoundEngine } from "./shared/audio.js";
import { ProfileClient } from "./shared/profileClient.js";
import { ProfileModal } from "./shared/profileModal.js";
import { TavernModal } from "./shared/tavernModal.js";
import { enterTable, leaveTable, saveTable, flush } from "./shared/resume.js";
import { GuandanGame, BridgeGame } from "./games/partnershipView.js";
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

const GAMES = {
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

function showStartMenu(open) {
  if (!el.startMenu) return;
  let pending;
  if (open && current && current !== "lan-holdem") {
    GAMES[current].destroy();
    pending = flush();
    leaveTable();
    current = null;
  }
  if (open && isAndroidShell && window.AndroidLanBridge && typeof window.AndroidLanBridge.openStartMenu === "function") {
    try {
      Promise.race([pending, new Promise(resolve => setTimeout(resolve, 1000))])
        .finally(() => window.AndroidLanBridge.openStartMenu());
      return;
    } catch {}
  }
  if (open) setSoloMenu(false);
  el.startMenu.classList.toggle("hidden", !open);
}

function resolveModeParam(raw) {
  if (!raw) return null;
  const v = String(raw).toLowerCase();
  if (["knife","domino","guandan","bridge"].includes(v)) return v;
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
  if (!GAMES[mode]) return;

  if (current && GAMES[current]) GAMES[current].destroy();
  leaveTable();
  current = mode;
  el.appRoot.classList.remove("is-lan-guandan");
  el.appRoot.classList.toggle("saloon-mini", ["knife","domino","guandan","bridge"].includes(mode));
  for (const id of ["knife", "domino", "guandan", "bridge"]) document.getElementById(id + "-view").classList.toggle("active", id === mode);

  document.querySelectorAll(".mode-btn").forEach((btn) => {
    const on = btn.dataset.mode === mode;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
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
  el.title.textContent = BRAND[mode].title;
  el.sub.textContent = BRAND[mode].sub;
  el.sub.style.display = BRAND[mode].sub ? "" : "none";

  // 按西部 / 中式玩法自动切换 BGM 主题
  if (
    mode === "guandan" ||
    mode === "doudizhu" ||
    mode === "niuniu" ||
    mode === "zhajinhua" ||
    mode === "tuolaji" ||
    mode === "tractor"
  ) {
    sound.setBgmTheme("chinese");
  } else if (mode !== "lan-holdem") {
    sound.setBgmTheme("western");
  }

  if (mode === "lan-holdem") GAMES[mode].init();
  else enterTable(mode, BRAND[mode].title.replace("荒野小镖客 · ", ""),
    saved => GAMES[mode].init(saved), () => showStartMenu(true));
  syncAudioUi();
  if (playSound) {
    sound.playChip(mode === "holdem" ? 170 : mode === "doudizhu" || mode === "tractor" ? 220 : 120);
  }
}

window.CasinoShell = {
  saveTable,
  prepareToLeave() {
    if (current === "knife") KnifeGame.pause();
    return flush();
  },
  setStats(label1, value1, label2, value2) {
    el.label1.textContent = label1;
    el.value1.textContent = value1;
    el.label2.textContent = label2;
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

// 开始菜单交互
for (const mode of ["knife", "domino", "guandan", "bridge"]) {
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
  if (e.key !== "Escape") return;
  if (!document.getElementById("resume-dialog").hidden) return showStartMenu(true);
  if (TavernModal.isOpen) TavernModal.close();
  else if (ProfileModal.isOpen) ProfileModal.close();
  else if (!el.startMenu.classList.contains("hidden") && el.startMenu.classList.contains("show-solo")) el.soloBack.click();
});

syncAudioUi();

function syncProfileButtons() {
  const logged = ProfileClient.isLoggedIn();
  const cash = ProfileClient.getCash();
  const shortCoins = `$${cash.toLocaleString("en-US")}`;
  const pending = ProfileClient.getPendingQueue().length;
  const syncDot = pending > 0 ? (ProfileClient.syncStatus === "failed" ? "⚠" : "↻") : "";
  if (el.profileOpenBtn) {
    el.profileOpenBtn.textContent = logged ? `🏦 ${shortCoins}${syncDot}` : "🏦 登录/商店";
  }
  if (el.tavernOpenBtn) {
    el.tavernOpenBtn.textContent = logged
      ? `🏚️ ${ProfileClient.getProfile().tavern?.name || "酒馆"}`
      : "🏚️ 酒馆";
  }
  if (el.resetBtn) {
    const ds = logged && ProfileClient.getProfile()?.dailyStatus;
    const canRob = logged ? Boolean(ds && ds.canRob) : ProfileClient.canGuestRobToday();
    el.resetBtn.textContent = canRob ? "🔫 抢劫" : "🔫 今日已抢";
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
    if (current && current !== "lan-holdem" && GAMES[current] && typeof GAMES[current].syncFromWallet === "function") {
      GAMES[current].syncFromWallet(ProfileClient.getCash());
    }
  } catch (err) {
    window.CasinoShell.toast(err.message || "今日已抢劫，可打开「档案/商店」查看分红或升级", 3600);
    if (err.code === "ROB_ALREADY_CLAIMED") {
      ProfileModal.open("account");
    }
  }
});

window.__WSP_APP_BOOTED__ = true;

// 默认以局域网德州为主模式，支持 ?mode=holdem / ?mode=blackjack / ?mode=lan / ?room=XXXX
const explicitMode = resolveModeParam(urlParams.get("mode"));
const hasRoomInvite = Boolean(urlParams.get("room"));
const initialMode = hasRoomInvite ? "lan-holdem" : explicitMode || "lan-holdem";
const skipWebSplash =
  isAndroidShell || urlParams.get("nosplash") === "1" || hasRoomInvite || Boolean(explicitMode);

switchMode(initialMode, false);
if (openTavernOnStart) TavernModal.open("hall");

if (skipWebSplash) {
  if (el.splash) el.splash.classList.add("hidden");
  showStartMenu(false);
} else {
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

// 首帧渲染完成后温和尝试启动一次西部 BGM（WebView 自动播放直接生效，浏览器等待首次手势）
setTimeout(() => {
  sound.tryStartBgm();
}, 420);
