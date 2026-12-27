/* =========================================================
   Western-style Poker LAN — 2~8人局域网德州扑克前端控制器 v2.0 (ESM)
   严格对齐 docs/ARCHITECTURE_AND_PROTOCOL.md v2.0 契约：
   - 局域网房间列表（list_rooms + /api/rooms 降级）与一键加入
   - 自定义盲注 / 初始筹码 / 行动超时（0=不限时，默认30s）
   - 原地增量座位与卡牌渲染（复用 shared/cards.js，彻底消除闪屏与红牌/牌背 Bug）
   - 实时行动倒计时条（座位内 + 操作栏，自动校时）
   - 全下逐街跑马（runout）与摊牌赢家横幅演出
   - 快捷表情气泡栏（send_emote / emote，严格 textContent 防 XSS）
   - 断线自动退避重连后无缝恢复房间会话
   ========================================================= */

import { installPartyPanel } from "./party.js";
import { applySalon,groupCatalog } from "../shared/salons.js";
import { syncCardsIncremental } from "../shared/cards.js";
import { DoudizhuView } from "../games/doudizhuView.js";
import { NiuNiuView } from "../games/niuniuView.js";
import { ZhajinhuaView } from "../games/zhajinhuaView.js";
import { TuolajiView } from "../games/tuolajiView.js";
import { TractorView } from "../games/tractorView.js";
import { BluffModes, bluffTable } from "../games/bluffView.js";
import { MahjongModes, mahjongTable } from "../games/mahjongView.js";
import { guandanTable, bridgeTable } from "../games/partnershipView.js";
import { LanWsClient, LanNetUtil } from "./wsClient.js";
import { ProfileClient } from "../shared/profileClient.js";

const isBluff = mode => BluffModes.includes(mode);
const isPointsTable = mode => MahjongModes.includes(mode) || isBluff(mode);
const pointRules = {...globalThis.MahjongCore.configs,...globalThis.BluffCore.configs};
const GAME_META = {
  ...Object.fromEntries(BluffModes.map(type=>[type,{name:pointRules[type].name,short:pointRules[type].name,icon:"🎲"}])),
  ...Object.fromEntries(MahjongModes.map(type=>{
    const name=pointRules[type].name;
    return [type,{name,short:name,icon:"🀄"}];
  })),
  holdem: { name: "德州扑克", short: "德州", icon: "🤠" },
  doudizhu: { name: "欢乐斗地主", short: "斗地主", icon: "🃏" },
  niuniu: { name: "明牌斗牛", short: "斗牛", icon: "🐂" },
  zhajinhua: { name: "经典炸金花", short: "炸金花", icon: "💰" },
  tuolaji: { name: "拖拉机", short: "拖拉机", icon: "🚜" },
  tractor: { name: "升级 80 分", short: "升级80", icon: "🏆" },
  guandan: { name: "掼蛋", short: "掼蛋", icon: "♥" },
  bridge: { name: "桥牌", short: "桥牌", icon: "♠" },
};

function normalizeGameType(raw) {
  const v = String(raw || "holdem").toLowerCase();
  return GAME_META[v] ? v : "holdem";
}

function getGameMeta(raw) {
  return GAME_META[normalizeGameType(raw)];
}

const AVATARS = ["🤠", "🎯", "🥃", "🎭", "⛏️", "⭐", "💃", "🐺", "🎰", "🐉", "🃏"];

const QUICK_EMOTES = [
  { emoji: "🤠", text: "稳住" },
  { emoji: "🔥", text: "火力全开" },
  { emoji: "😂", text: "哈哈" },
  { emoji: "🤔", text: "让我算算" },
  { emoji: "👏", text: "漂亮" },
  { emoji: "💀", text: "危" },
];

/* 桌面宽屏：对手数量（1~7名）对应的椭圆百分比坐标 */
const DESKTOP_LAYOUTS = {
  1: [{ x: 50, y: 15 }],
  2: [
    { x: 25, y: 19 },
    { x: 75, y: 19 },
  ],
  3: [
    { x: 13, y: 39 },
    { x: 50, y: 14 },
    { x: 87, y: 39 },
  ],
  4: [
    { x: 12, y: 47 },
    { x: 27, y: 16 },
    { x: 73, y: 16 },
    { x: 88, y: 47 },
  ],
  5: [
    { x: 11, y: 51 },
    { x: 22, y: 18 },
    { x: 50, y: 13 },
    { x: 78, y: 18 },
    { x: 89, y: 51 },
  ],
  6: [
    { x: 11, y: 56 },
    { x: 14, y: 24 },
    { x: 37, y: 13 },
    { x: 63, y: 13 },
    { x: 86, y: 24 },
    { x: 89, y: 56 },
  ],
  7: [
    { x: 10, y: 57 },
    { x: 12, y: 26 },
    { x: 30, y: 13 },
    { x: 50, y: 12 },
    { x: 70, y: 13 },
    { x: 88, y: 26 },
    { x: 90, y: 57 },
  ],
};

/* 手机竖屏：避开左上角房号徽章、中央公共牌与底部玩家 */
const PORTRAIT_LAYOUTS = {
  1: [{ x: 50, y: 14 }],
  2: [
    { x: 24, y: 19 },
    { x: 76, y: 19 },
  ],
  3: [
    { x: 17, y: 33 },
    { x: 50, y: 13 },
    { x: 83, y: 33 },
  ],
  4: [
    { x: 17, y: 35 },
    { x: 28, y: 15 },
    { x: 72, y: 15 },
    { x: 83, y: 35 },
  ],
  5: [
    { x: 16, y: 61 },
    { x: 17, y: 26 },
    { x: 50, y: 12 },
    { x: 83, y: 26 },
    { x: 84, y: 61 },
  ],
  6: [
    { x: 16, y: 62 },
    { x: 16, y: 28 },
    { x: 35, y: 13 },
    { x: 65, y: 13 },
    { x: 84, y: 28 },
    { x: 84, y: 62 },
  ],
  7: [
    { x: 16, y: 63 },
    { x: 16, y: 31 },
    { x: 28, y: 14 },
    { x: 50, y: 11 },
    { x: 72, y: 14 },
    { x: 84, y: 31 },
    { x: 84, y: 63 },
  ],
};

/* 手机横屏：宽扁牌桌，顶部贴上边、左右贴两侧，绝不挡中央公共牌 */
const LANDSCAPE_LAYOUTS = {
  1: [{ x: 50, y: 16 }],
  2: [
    { x: 28, y: 17 },
    { x: 72, y: 17 },
  ],
  3: [
    { x: 10, y: 47 },
    { x: 50, y: 15 },
    { x: 90, y: 47 },
  ],
  4: [
    { x: 10, y: 52 },
    { x: 26, y: 16 },
    { x: 74, y: 16 },
    { x: 90, y: 52 },
  ],
  5: [
    { x: 10, y: 56 },
    { x: 22, y: 17 },
    { x: 50, y: 14 },
    { x: 78, y: 17 },
    { x: 90, y: 56 },
  ],
  6: [
    { x: 9, y: 60 },
    { x: 12, y: 22 },
    { x: 37, y: 14 },
    { x: 63, y: 14 },
    { x: 88, y: 22 },
    { x: 91, y: 60 },
  ],
  7: [
    { x: 9, y: 62 },
    { x: 11, y: 24 },
    { x: 30, y: 14 },
    { x: 50, y: 13 },
    { x: 70, y: 14 },
    { x: 89, y: 24 },
    { x: 91, y: 62 },
  ],
};

function getViewportMode() {
  if (typeof window === "undefined") return "desktop";
  const w = window.innerWidth || 1024;
  const h = window.innerHeight || 768;
  if (w > h && h <= 500 && w <= 1024) return "landscape";
  if (w <= 640 && h >= w) return "portrait";
  return "desktop";
}

function getOpponentLayout(count) {
  const mode = getViewportMode();
  const table =
    mode === "portrait"
      ? PORTRAIT_LAYOUTS
      : mode === "landscape"
        ? LANDSCAPE_LAYOUTS
        : DESKTOP_LAYOUTS;
  return table[count] || table[7];
}

function formatMoney(n) {
  return "$" + Math.max(0, Math.round(Number(n) || 0)).toLocaleString("en-US");
}

function formatTimeoutLabel(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n <= 0) return "不限时";
  return `${Math.trunc(n)}秒`;
}

function sound() {
  return window.CasinoSound;
}

function toast(msg, duration = 3000) {
  if (window.CasinoShell && typeof window.CasinoShell.toast === "function") {
    window.CasinoShell.toast(msg, duration);
  }
}

let client = null;
let initialized = false;
let active = false;
let room = null;
let game = null;
let myPlayerId = null;
let mySeatIndex = -1;
let selectedAvatar = AVATARS[0];
let el = {};

// 房间列表状态
let roomListItems = [];
let roomListPollTimer = null;
let roomListLoading = false;

// 倒计时状态
let turnTimerInterval = null;
let lastTurnKey = "";
let turnEffectiveTotalMs = 30000;

// 快捷表情气泡状态（Map<playerId, { emoji, text, expiresAt, timer }>）
const activeEmotes = new Map();
let lastEmoteSentAt = 0;

// 摊牌/跑马状态追踪
let showdownDismissedHand = -1;

// 多玩法创建与舞台状态
let selectedCreateGame = "holdem";
let partyPanel, partyModes = [];
function advertiseParty(capabilities) {
  partyModes = capabilities?.partyVersion === 1 && Array.isArray(capabilities.partyModes)
    ? capabilities.partyModes : [];
  if (!room) syncPartyChoice();
}
function syncPartyChoice() {
  const available = partyModes.includes(selectedCreateGame);
  const choice = document.getElementById("party-create");
  if (!available) choice.checked = false;
  document.getElementById("party-choice").classList.toggle("hidden", !available);
  el.createBtn.textContent = choice.checked ? "创建聚会房" : "创建房间";
  document.querySelector("#party-choice b").textContent = client?.phoneHost ? "热点聚会房 · 试玩" : "聚会房 · 试玩";
  el.createWalletMode.disabled = choice.checked || selectedCreateGame === "bridge" || isPointsTable(selectedCreateGame);
  if (el.createWalletMode.disabled) el.createWalletMode.value = "casual";
}
let lanDdzView = null;
let lanNnView = null;
let lanZjhView = null;
let lanTljView = null;
let lanTrcView = null;
const teamGame = mode => mode==="guandan" || mode==="bridge" || isPointsTable(mode);
function showPointOptions(type, chips, group){
  const cfg=isPointsTable(type)?pointRules[type]:null;
  chips.closest(".lan-field").classList.toggle("hidden",!!cfg);
  const note=document.getElementById("lan-"+group+"-mahjong-note");
  note.classList.toggle("hidden",!cfg);
  if(cfg)note.textContent=cfg.seats+" 人积分桌 · "+cfg.desc+"。空位由 AI 补齐，不计酒馆金币。";
}
let pairedView = null, pairedMode = null;
const ddzAlertedMap = new Map();

function syncLanBgmTheme(gameType) {
  if(active)applySalon(gameType,sound());
}

function syncLanStage(stageMode) {
  if (!el.table) return;
  const mode = stageMode || "lobby";
  const showHoldemTable = mode === "lobby" || mode === "holdem";
  el.table.classList.toggle("hidden", !showHoldemTable);
  if (el.lanDdzStage) el.lanDdzStage.classList.toggle("hidden", mode !== "doudizhu");
  if (el.lanNnStage) el.lanNnStage.classList.toggle("hidden", mode !== "niuniu");
  if (el.lanZjhStage) el.lanZjhStage.classList.toggle("hidden", mode !== "zhajinhua");
  if (el.lanTljStage) el.lanTljStage.classList.toggle("hidden", mode !== "tuolaji");
  if (el.lanTrcStage) el.lanTrcStage.classList.toggle("hidden", mode !== "tractor");
  el.guandanStage.classList.toggle("hidden", mode !== "guandan");
  el.bridgeStage.classList.toggle("hidden", mode !== "bridge");
  el.mahjongStage.classList.toggle("hidden", !MahjongModes.includes(mode));
  el.bluffStage.classList.toggle("hidden", !isBluff(mode));
  if (mode !== pairedMode && pairedView) {
    pairedView.destroy();
    pairedView = null;
  }

  if (!active) return;
  const appRoot = document.querySelector(".casino-app");
  if (appRoot) {
    appRoot.classList.toggle("is-lan-ddz-stage", mode === "doudizhu");
    appRoot.classList.toggle("is-lan-guandan", teamGame(mode));
    appRoot.classList.toggle("in-lobby", mode === "lobby");
  }
  if (el.lanHoldemControls) el.lanHoldemControls.classList.toggle("hidden", !showHoldemTable);
  if (el.lanDdzControls) el.lanDdzControls.classList.toggle("hidden", mode !== "doudizhu");
  if (el.lanNnControls) el.lanNnControls.classList.toggle("hidden", mode !== "niuniu");
  if (el.lanZjhControls) el.lanZjhControls.classList.toggle("hidden", mode !== "zhajinhua");
  if (el.lanTljControls) el.lanTljControls.classList.toggle("hidden", mode !== "tuolaji");
  if (el.lanTrcControls) el.lanTrcControls.classList.toggle("hidden", mode !== "tractor");
}

function destroyAltViews() {
  if (lanDdzView) {
    lanDdzView.destroy();
    lanDdzView = null;
  }
  if (lanNnView) {
    lanNnView.destroy();
    lanNnView = null;
  }
  if (lanZjhView) {
    lanZjhView.destroy();
    lanZjhView = null;
  }
  if (lanTljView) {
    lanTljView.destroy();
    lanTljView = null;
  }
  if (pairedView) {
    pairedView.destroy();
    pairedView = null;
  }
  if (lanTrcView) {
    lanTrcView.destroy();
    lanTrcView = null;
  }
  ddzAlertedMap.clear();
}

function cacheEls() {
  el = {
    table: document.getElementById("lan-holdem-table"),
    lanDdzStage: document.getElementById("lan-doudizhu-stage"),
    lanNnStage: document.getElementById("lan-niuniu-stage"),
    lanZjhStage: document.getElementById("lan-zhajinhua-stage"),
    lanTljStage: document.getElementById("lan-tuolaji-stage"),
    lanTrcStage: document.getElementById("lan-tractor-stage"),
    guandanStage: document.getElementById("lan-guandan-stage"),
    bridgeStage: document.getElementById("lan-bridge-stage"),
    bluffStage: document.getElementById("lan-bluff-stage"),
    mahjongStage: document.getElementById("lan-mahjong-stage"),
    lanHoldemControls: document.getElementById("lan-holdem-controls"),
    lanDdzControls: document.getElementById("lan-doudizhu-controls"),
    lanNnControls: document.getElementById("lan-niuniu-controls"),
    lanZjhControls: document.getElementById("lan-zhajinhua-controls"),
    lanTljControls: document.getElementById("lan-tuolaji-controls"),
    lanTrcControls: document.getElementById("lan-tractor-controls"),
    seatsLayer: document.getElementById("lan-seats-layer"),
    playerSeat: document.getElementById("lan-player-seat"),
    boardCards: document.getElementById("lan-board-cards"),
    potValue: document.getElementById("lan-pot-value"),
    message: document.getElementById("lan-holdem-message"),
    roomBadge: document.getElementById("lan-room-badge"),
    roomBadgeCode: document.getElementById("lan-badge-code"),
    runoutBadge: document.getElementById("lan-runout-badge"),
    showdownBanner: document.getElementById("lan-showdown-banner"),
    lobbyOverlay: document.getElementById("lan-lobby-overlay"),
    connPill: document.getElementById("lan-conn-pill"),
    entryPanel: document.getElementById("lan-entry-panel"),
    roomPanel: document.getElementById("lan-room-panel"),
    nicknameInput: document.getElementById("lan-nickname"),
    serverUrlInput: document.getElementById("lan-server-url"),
    serverHint: document.getElementById("lan-server-hint"),
    avatarRow: document.getElementById("lan-avatar-row"),
    createGamePicker: document.getElementById("lan-create-game-picker"),
    createDdzModeGroup: document.getElementById("lan-create-ddz-mode-group"),
    createDdzMode: document.getElementById("lan-create-ddz-mode"),
    createTuolajiModeGroup: document.getElementById("lan-create-tuolaji-mode-group"),
    createTuolajiMode: document.getElementById("lan-create-tuolaji-mode"),
    createDdzNote: document.getElementById("lan-create-ddz-note"),
    createTractorNote: document.getElementById("lan-create-tractor-note"),
    createSeatsGroup: document.getElementById("lan-create-seats-group"),
    createBlindsGroup: document.getElementById("lan-create-blinds-group"),
    createBaseBetGroup: document.getElementById("lan-create-basebet-group"),
    createBaseBetLabel: document.getElementById("lan-create-basebet-label"),
    createBaseBet: document.getElementById("lan-create-basebet"),
    createChipsLabel: document.getElementById("lan-create-chips-label"),
    createAiToggleRow: document.getElementById("lan-create-ai-toggle-row"),
    createSeats: document.getElementById("lan-create-seats"),
    createSb: document.getElementById("lan-create-sb"),
    createBb: document.getElementById("lan-create-bb"),
    createChips: document.getElementById("lan-create-chips"),
    createTimeout: document.getElementById("lan-create-timeout"),
    createWalletMode: document.getElementById("lan-create-wallet-mode"),
    createAiToggle: document.getElementById("lan-create-ai-toggle"),
    createAiCount: document.getElementById("lan-create-ai-count"),
    accessCodeRow: document.getElementById("lan-access-code-row"),
    accessCodeInput: document.getElementById("lan-access-code"),
    createBtn: document.getElementById("lan-create-btn"),
    joinCodeInput: document.getElementById("lan-join-code"),
    joinBtn: document.getElementById("lan-join-btn"),
    reconnectBtn: document.getElementById("lan-reconnect-btn"),
    roomsRefreshBtn: document.getElementById("lan-rooms-refresh-btn"),
    roomsStatus: document.getElementById("lan-rooms-status"),
    roomsList: document.getElementById("lan-rooms-list"),
    roomGameBadge: document.getElementById("lan-room-game-badge"),
    roomCodeDisplay: document.getElementById("lan-room-code-display"),
    roomSummary: document.getElementById("lan-room-summary"),
    roomTavernBanner: document.getElementById("lan-room-tavern-banner"),
    copyLinkBtn: document.getElementById("lan-copy-link-btn"),
    lobbySeatsGrid: document.getElementById("lan-lobby-seats-grid"),
    hostConfigBar: document.getElementById("lan-host-config-bar"),
    cfgGamePicker: document.getElementById("lan-cfg-game-picker"),
    cfgDdzModeGroup: document.getElementById("lan-cfg-ddz-mode-group"),
    cfgDdzMode: document.getElementById("lan-cfg-ddz-mode"),
    cfgTuolajiModeGroup: document.getElementById("lan-cfg-tuolaji-mode-group"),
    cfgTuolajiMode: document.getElementById("lan-cfg-tuolaji-mode"),
    cfgDdzNote: document.getElementById("lan-cfg-ddz-note"),
    cfgTractorNote: document.getElementById("lan-cfg-tractor-note"),
    cfgSeatsGroup: document.getElementById("lan-cfg-seats-group"),
    cfgBlindsGroup: document.getElementById("lan-cfg-blinds-group"),
    cfgBaseBetGroup: document.getElementById("lan-cfg-basebet-group"),
    cfgBaseBetLabel: document.getElementById("lan-cfg-basebet-label"),
    cfgBaseBet: document.getElementById("lan-cfg-basebet"),
    cfgChipsLabel: document.getElementById("lan-cfg-chips-label"),
    cfgAiToggleRow: document.getElementById("lan-cfg-ai-toggle-row"),
    cfgSeats: document.getElementById("lan-cfg-seats"),
    cfgSb: document.getElementById("lan-cfg-sb"),
    cfgBb: document.getElementById("lan-cfg-bb"),
    cfgChips: document.getElementById("lan-cfg-chips"),
    cfgTimeout: document.getElementById("lan-cfg-timeout"),
    cfgWalletMode: document.getElementById("lan-cfg-wallet-mode"),
    cfgApplyBtn: document.getElementById("lan-cfg-apply-btn"),
    cfgAiToggle: document.getElementById("lan-cfg-ai-toggle"),
    cfgAiCount: document.getElementById("lan-cfg-ai-count"),
    readyBtn: document.getElementById("lan-ready-btn"),
    startBtn: document.getElementById("lan-start-btn"),
    leaveBtn: document.getElementById("lan-leave-btn"),
    hudHand: document.getElementById("lan-hud-hand"),
    hudPot: document.getElementById("lan-hud-pot"),
    hudCall: document.getElementById("lan-hud-call"),
    hudHint: document.getElementById("lan-hd-hint"),
    turnTimerWrap: document.getElementById("lan-turn-timer-wrap"),
    turnTimerLabel: document.getElementById("lan-turn-timer-label"),
    turnTimerFill: document.getElementById("lan-turn-timer-fill"),
    emoteBar: document.getElementById("lan-emote-bar"),
    giftButton: document.getElementById("lan-gifts-open"),
    giftDialog: document.getElementById("lan-gifts"),
    foldBtn: document.getElementById("lan-hd-fold"),
    callBtn: document.getElementById("lan-hd-call"),
    raiseBtn: document.getElementById("lan-hd-raise"),
    allinBtn: document.getElementById("lan-hd-allin"),
    nextBtn: document.getElementById("lan-hd-next"),
    rebuyBtn: document.getElementById("lan-hd-rebuy"),
    lobbyToggleBtn: document.getElementById("lan-hd-lobby"),
    switchGameBtn: document.getElementById("lan-hd-switch-game"),
    raisePanel: document.getElementById("lan-raise-panel"),
    raiseValue: document.getElementById("lan-raise-value"),
    raiseSlider: document.getElementById("lan-raise-slider"),
    raiseQuick: document.getElementById("lan-raise-quick"),
    raiseCancel: document.getElementById("lan-raise-cancel"),
    raiseConfirm: document.getElementById("lan-raise-confirm"),
  };
}

function updateConnPill(state, text) {
  if (!el.connPill) return;
  el.connPill.classList.remove("ok", "err", "warn");
  if (state === "connected") el.connPill.classList.add("ok");
  else if (state === "error") el.connPill.classList.add("err");
  else if (state === "reconnecting") el.connPill.classList.add("warn");
  el.connPill.textContent = text;
}

function updateTopBar() {
  if (!active || !window.CasinoShell) return;
  el.giftButton.classList.toggle("hidden", !room || !!room.party || !ProfileClient.isTrustedCloudTarget(client.url));
  if (!room && el.giftDialog.open) el.giftDialog.close();
  const me =
    (game && game.seats && game.seats.find((s) => s.playerId === myPlayerId)) ||
    (room && room.seats && room.seats.find((s) => s.playerId === myPlayerId));
  const chipsText = me ? formatMoney(me.chips) : "$1,000";
  const gType = normalizeGameType(
    (game && game.gameType) || (room && room.config && room.config.gameType) || "holdem"
  );
  const meta = getGameMeta(gType);
  if (isPointsTable(gType) && room) {
    const points=game?.table?.players[game.mySeat]?.score ?? 0;
    window.CasinoShell.setStats(meta.name, points+" 分", game?.roomSaved?"房间 · 已云存":"房间号",room.roomCode);
    return;
  }
  if (gType === "bridge" && room) {
    const totals = game?.totals || [0, 0];
    window.CasinoShell.setStats("南北 / 东西", totals.join(" ∶ "), "桥牌 · 定约计分", "房号 " + room.roomCode);
    return;
  }
  const infoText = room
    ? gType === "holdem"
      ? `房号 ${room.roomCode} · ${meta.short} ${room.config.smallBlind}/${room.config.bigBlind}`
      : `房号 ${room.roomCode} · ${meta.short} 底${room.config.baseBet ?? 10}`
    : "多玩法 · LAN";
  window.CasinoShell.setStats(
    gType === "doudizhu" ? "联机积分 SCORE" : "联机筹码 STACK",
    chipsText,
    "联机房间",
    infoText
  );
}

function syncCreateFormForGame(gameType) {
  selectedCreateGame = normalizeGameType(gameType);
  if(!room)syncLanBgmTheme(selectedCreateGame);
  if (el.createGamePicker) {
    el.createGamePicker.querySelectorAll(".lan-game-opt").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.game === selectedCreateGame);
    });
  }
  const isHoldem = selectedCreateGame === "holdem";
  const isDdz = selectedCreateGame === "doudizhu";
  const isTuolaji = selectedCreateGame === "tuolaji";
  const isFixedFour = ["tractor","guandan","bridge"].includes(selectedCreateGame);
  syncPartyChoice();
  const fixedSeats = isDdz || isFixedFour || isPointsTable(selectedCreateGame);
  showPointOptions(selectedCreateGame,el.createChips,"create");
  if (el.createDdzModeGroup) el.createDdzModeGroup.classList.toggle("hidden", !isDdz);
  if (el.createTuolajiModeGroup) el.createTuolajiModeGroup.classList.toggle("hidden", !isTuolaji);
  if (el.createDdzNote) el.createDdzNote.classList.toggle("hidden", !isDdz);
  if (el.createTractorNote) el.createTractorNote.classList.toggle("hidden", !isFixedFour);
  if (el.createSeatsGroup) el.createSeatsGroup.classList.toggle("hidden", fixedSeats);
  if (el.createBlindsGroup) el.createBlindsGroup.classList.toggle("hidden", !isHoldem);
  if (el.createBaseBetGroup) el.createBaseBetGroup.classList.toggle("hidden", isHoldem || (selectedCreateGame === "bridge" || isPointsTable(selectedCreateGame)));
  if (el.createAiToggleRow) el.createAiToggleRow.classList.toggle("hidden", fixedSeats);
  if (el.createBaseBetLabel) {
    el.createBaseBetLabel.textContent = isDdz || isFixedFour ? "底分（baseBet）" : "底注（baseBet）";
  }
  if (el.createChipsLabel) {
    el.createChipsLabel.textContent = isDdz || isFixedFour ? "初始积分" : "初始筹码";
  }
}

function syncHostConfigFormForGame(gameType) {
  const gType = normalizeGameType(gameType);
  if (el.cfgGamePicker) {
    // Aggregated choices and capacity checks are provided in the party report.
    el.cfgGamePicker.closest(".lan-field").classList.toggle("hidden", !!room?.party);
    el.cfgGamePicker.closest("details").querySelector("summary").textContent =
      room?.party ? "聚会房间设置" : "切换玩法与房间设置";
    el.cfgGamePicker.querySelectorAll(".lan-game-opt").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.game === gType);
    });
  }
  const isHoldem = gType === "holdem";
  const isDdz = gType === "doudizhu";
  const isTuolaji = gType === "tuolaji";
  const isFixedFour = ["tractor","guandan","bridge"].includes(gType);
  if (el.cfgWalletMode) {
    el.cfgWalletMode.disabled = !!room?.party || gType === "bridge" || isPointsTable(gType);
    if (el.cfgWalletMode.disabled) el.cfgWalletMode.value = "casual";
  }
  const fixedSeats = isDdz || isFixedFour || isPointsTable(gType);
  showPointOptions(gType,el.cfgChips,"cfg");
  if (el.cfgDdzModeGroup) el.cfgDdzModeGroup.classList.toggle("hidden", !isDdz);
  if (el.cfgTuolajiModeGroup) el.cfgTuolajiModeGroup.classList.toggle("hidden", !isTuolaji);
  if (el.cfgDdzNote) el.cfgDdzNote.classList.toggle("hidden", !isDdz);
  if (el.cfgTractorNote) el.cfgTractorNote.classList.toggle("hidden", !isFixedFour);
  if (el.cfgSeatsGroup) el.cfgSeatsGroup.classList.toggle("hidden", fixedSeats);
  if (el.cfgBlindsGroup) el.cfgBlindsGroup.classList.toggle("hidden", !isHoldem);
  if (el.cfgBaseBetGroup) el.cfgBaseBetGroup.classList.toggle("hidden", isHoldem || gType === "bridge" || isPointsTable(gType));
  if (el.cfgAiToggleRow) el.cfgAiToggleRow.classList.toggle("hidden", fixedSeats);
  if (el.cfgBaseBetLabel) {
    el.cfgBaseBetLabel.textContent = isDdz || isFixedFour ? "底分（baseBet）" : "底注（baseBet）";
  }
  if (el.cfgChipsLabel) {
    el.cfgChipsLabel.textContent = isDdz || isFixedFour ? "初始积分" : "初始筹码";
  }
}

function syncAiCountOptions(selectEl, maxSeats, currentVal) {
  if (!selectEl) return;
  const maxAi = Math.max(0, Number(maxSeats) - 1);
  selectEl.innerHTML = "";
  for (let i = 0; i <= maxAi; i++) {
    const opt = document.createElement("option");
    opt.value = String(i);
    opt.textContent = i === 0 ? "0 名 AI" : `${i} 名 AI`;
    selectEl.appendChild(opt);
  }
  const clamped = Math.max(0, Math.min(maxAi, Number(currentVal) || 0));
  selectEl.value = String(clamped);
}

function renderAvatars() {
  if (!el.avatarRow) return;
  el.avatarRow.innerHTML = "";
  AVATARS.forEach((av) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `lan-avatar-btn${av === selectedAvatar ? " selected" : ""}`;
    btn.textContent = av;
    btn.addEventListener("click", () => {
      selectedAvatar = av;
      renderAvatars();
    });
    el.avatarRow.appendChild(btn);
  });
}

function renderEmoteBar() {
  if (!el.emoteBar) return;
  el.emoteBar.innerHTML = "";
  QUICK_EMOTES.forEach((item) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lan-emote-btn";
    btn.dataset.emoji = item.emoji;
    btn.dataset.text = item.text;
    btn.title = `发送 ${item.emoji} ${item.text}`;
    btn.textContent = item.emoji;
    btn.addEventListener("click", () => handleSendEmote(item.emoji, item.text));
    el.emoteBar.appendChild(btn);
  });
}

// Paid reactions remain separate from free emotes. Only resolve the trusted
// session again at confirmation, after checking that the room is unchanged.
function openGifts() {
  if (!active || !client?.isOpen() || !room || el.giftDialog.open) return;
  const token = ProfileClient.getTokenForTarget(client.url);
  if (!token) return toast("请先登录，并在对应的云服务器房间使用互动道具", 2800);
  const items = ProfileClient.getCatalog()?.interactions;
  if (!items?.length) return toast("道具清单暂时不可用，请稍后再试");
  const code = room.roomCode, player = myPlayerId;
  const dialog = el.giftDialog;
  const list = dialog.querySelector(".gift-list");
  const hint = dialog.querySelector(".gift-info");
  const buy = dialog.querySelector(".gift-send");
  const cash = ProfileClient.getCash();
  dialog.querySelector(".gift-cash").textContent = "随身 $" + cash.toLocaleString("en-US");
  list.replaceChildren();
  hint.textContent = "先选道具查看效果，确认发送才会扣费。";
  buy.disabled = true;
  buy.textContent = "选择道具";
  let chosen = null;
  for (const item of items) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.gift = item.id;
    button.setAttribute("aria-pressed","false");
    for (const [tag, text] of [["span",item.icon],["b",item.name],["small","$"+item.cost+" / 次"]]) {
      const line = document.createElement(tag);
      line.textContent = text;
      button.append(line);
    }
    button.onclick = () => {
      chosen = item;
      for (const node of list.children) node.setAttribute("aria-pressed", String(node === button));
      hint.textContent = item.icon + "　" + item.text;
      buy.disabled = cash < item.cost;
      buy.textContent = buy.disabled ? "随身金币不足" : "花 $" + item.cost + " 发送「" + item.name + "」";
    };
    list.append(button);
  }
  buy.onclick = () => {
    if (!chosen || buy.disabled) return;
    buy.disabled = true;
    dialog.close();
    if (!active || !client?.isOpen() || code !== room?.roomCode || player !== myPlayerId ||
        token !== ProfileClient.getTokenForTarget(client.url)) return toast("房间或账号已变更，未发送道具");
    if (ProfileClient.getCash() < chosen.cost) return toast("随身金币不足");
    client.send("send_interaction", { interactionId: chosen.id, authToken: token });
  };
  dialog.showModal();
  dialog.scrollTop = 0;
}

function showInteractionFx(fx) {
  if (!fx) return;
  if (ProfileClient.getPrefs().disableInteractionFx) return;
  const node = document.createElement("div");
  node.className = "lan-fx-banner";
  node.textContent = `${fx.icon || "✨"} ${fx.fromNickname || "玩家"}：${fx.text || fx.name || ""}`;
  document.body.appendChild(node);
  setTimeout(() => node.remove(), 2250);
}

function syncTavernBannerAndFelt() {
  const tv = room && room.tavern;
  if (!tv) {
    ProfileClient.setActiveTavernFelt("");
    if (el.roomTavernBanner) el.roomTavernBanner.classList.add("hidden");
    return;
  }
  const feltId = tv.decor && tv.decor.felt && tv.decor.felt.id;
  if (active) ProfileClient.setActiveTavernFelt(feltId || "");
  if (el.roomTavernBanner) {
    el.roomTavernBanner.innerHTML = "";
    el.roomTavernBanner.style.setProperty("--host-sign", tv.decor?.signboard?.swatch || "#c69757");
    el.roomTavernBanner.style.setProperty("--host-felt", tv.decor?.felt?.swatch || "#205747");
    const left = document.createElement("span");
    left.textContent = `${tv.levelIcon || "🏚️"} ${tv.name}（Lv.${tv.level} · 店主 ${tv.ownerNickname} · 人气 ${tv.popularity}）`;
    el.roomTavernBanner.appendChild(left);
    const decor = document.createElement("small");
    decor.textContent = [tv.decor?.signboard, tv.decor?.wall, tv.decor?.felt].map(d => d?.name).filter(Boolean).join(" · ");
    el.roomTavernBanner.appendChild(decor);
    if (Array.isArray(tv.showcase) && tv.showcase.length > 0) {
      const wrap = document.createElement("div");
      wrap.className = "lan-tavern-badges";
      tv.showcase.forEach((b) => {
        const tag = document.createElement("span");
        tag.className = "lan-tavern-badge";
        tag.textContent = `${b.icon} ${b.name}`;
        wrap.appendChild(tag);
      });
      el.roomTavernBanner.appendChild(wrap);
    }
    el.roomTavernBanner.classList.remove("hidden");
  }
}

/* =========================================================
   局域网房间列表（WS list_rooms + HTTP /api/rooms 兜底）
   ========================================================= */
function renderRoomList() {
  if (!el.roomsList || !el.roomsStatus) return;
  el.roomsList.innerHTML = "";

  const saved = savedForHost(el.serverUrlInput.value);

  if (!roomListItems || roomListItems.length === 0) {
    el.roomsStatus.textContent = roomListLoading
      ? "正在查找房间…"
      : "暂时没有房间，试试自己开一桌。";
    return;
  }

  el.roomsStatus.textContent = `发现 ${roomListItems.length} 个房间 · 点击可一键加入`;

  roomListItems.forEach((item) => {
    const row = document.createElement("button");
    row.type = "button";
    const isPlaying = item.status === "playing";
    const sameDevice = Boolean(
      saved && saved.roomCode === item.roomCode && saved.reconnectToken
    );
    const canReconnectThis = sameDevice || item.resumeSeat;
    const isFull =
      !canReconnectThis &&
      !isPlaying &&
      Number(item.humanCount || 0) >= Number(item.maxSeats || 8);

    row.className = `lan-room-item${isPlaying && !canReconnectThis ? " is-playing" : ""}`;
    row.disabled = (isPlaying && !canReconnectThis) || isFull;

    const left = document.createElement("div");
    left.className = "lan-room-item-main";

    const gType = normalizeGameType(item.gameType);
    const gMeta = getGameMeta(gType);
    const gameBadge = document.createElement("span");
    gameBadge.className = `lan-game-badge ${gType}`;
    gameBadge.textContent = `${gMeta.icon} ${gMeta.short}`;

    const codeSpan = document.createElement("span");
    codeSpan.className = "lan-room-item-code";
    codeSpan.textContent = item.roomCode || "----";

    const hostSpan = document.createElement("span");
    hostSpan.className = "lan-room-item-host";
    hostSpan.textContent = `${item.hostNickname || "房主"} 的牌桌`;

    left.append(gameBadge, codeSpan, hostSpan);

    const right = document.createElement("div");
    right.className = "lan-room-item-meta";

    const seatsTag = document.createElement("span");
    seatsTag.className = "lan-room-tag";
    const aiSuffix = item.fillWithAI ? " · 含AI" : "";
    seatsTag.textContent = `${item.totalSeated ?? item.humanCount ?? 1}/${item.maxSeats ?? 6}人${aiSuffix}`;

    const stakeTag = document.createElement("span");
    stakeTag.className = "lan-room-tag";
    stakeTag.textContent =
      isPointsTable(gType) ? "本桌积分" : gType === "bridge" ? "定约计分" : gType === "holdem"
        ? `盲注 ${item.smallBlind ?? 10}/${item.bigBlind ?? 20}`
        : gType === "doudizhu"
          ? `底分 ${formatMoney(item.baseBet ?? 10)}`
          : `底注 ${formatMoney(item.baseBet ?? 10)}`;

    const actionTag = document.createElement("span");
    actionTag.className = `lan-room-action-tag${canReconnectThis ? " reconnect" : isPlaying ? " playing" : ""}`;
    actionTag.textContent = canReconnectThis
      ? (item.resumeSeat ? "继续牌局" : "一键重连")
      : isPlaying
        ? "对局中"
        : isFull
          ? "已满员"
          : "加入";

    right.append(seatsTag, stakeTag, actionTag);
    row.append(left, right);

    row.addEventListener("click", () => {
      if (sameDevice) {
        handleJoinRoom(true);
      } else {
        el.joinCodeInput.value = String(item.roomCode || "").toUpperCase();
        handleJoinRoom(false, item.roomCode);
      }
    });

    el.roomsList.appendChild(row);
  });
}

// Keep a LAN host's code and reconnect ticket separate from the cloud account.
let codeOrigin = "";
let hostNeedsCode = false;
const roomOrigin = (address = el.serverUrlInput.value) => LanNetUtil.wsUrlToHttpBase(address);
function syncCodeField() {
  const origin = roomOrigin();
  const trusted = ProfileClient.isTrustedCloudTarget(origin);
  if (origin !== codeOrigin) {
    codeOrigin = origin;
    hostNeedsCode = false;
    el.accessCodeInput.value = trusted ? ProfileClient.getAccessCode() : "";
    roomListItems = [];
    renderRoomList();
  }
  el.accessCodeRow.classList.toggle("hidden", !(hostNeedsCode || (trusted && ProfileClient.requiresAccessCode)));
}
function roomCodeFor(address, remember = false) {
  const origin = roomOrigin(address);
  const entered = origin && origin === codeOrigin ? el.accessCodeInput.value.trim() : "";
  if (!ProfileClient.isTrustedCloudTarget(origin)) return entered;
  if (remember && entered && entered !== ProfileClient.getAccessCode()) ProfileClient.setAccessCode(entered);
  return entered || ProfileClient.getAccessCode();
}
function savedForHost(address) {
  const session = LanNetUtil.loadSession();
  return session?.serverUrl && roomOrigin(session.serverUrl) === roomOrigin(address) ? session : null;
}

async function fetchRoomsFromHttp() {
  const customUrl = el.serverUrlInput ? el.serverUrlInput.value.trim() : "";
  const httpBase = LanNetUtil.wsUrlToHttpBase(customUrl);
  if (!httpBase) return false;
  try {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;
    const headers = {};
    const accCode = roomCodeFor(httpBase);
    const token = ProfileClient.getTokenForTarget(httpBase);
    if (token) headers.Authorization = "Bearer " + token;
    if (accCode) headers["X-Access-Code"] = accCode;
    const resp = await fetch(`${httpBase}/api/rooms`, {
      cache: "no-store",
      headers,
      signal: controller ? controller.signal : undefined,
    });
    if (timer) clearTimeout(timer);
    if (httpBase !== roomOrigin()) return false;
    if (!resp.ok) {
      if (resp.status === 401 || resp.status === 403) {
        hostNeedsCode = true;
        syncCodeField();
      }
      return false;
    }
    const data = await resp.json();
    if (httpBase !== roomOrigin()) return false;
    advertiseParty(data);
    const list = Array.isArray(data) ? data : Array.isArray(data && data.rooms) ? data.rooms : [];
    roomListItems = list;
    return true;
  } catch {
    return false;
  }
}

async function refreshRoomList(silent = false) {
  if (!active || room) return;
  const target = LanNetUtil.normalizeWsUrl(el.serverUrlInput.value);
  if (window.AndroidLanBridge && !silent) {
    try {
      await ensureConnected();
    } catch {
      // Remain in the lobby. HTTP can still display rooms while the socket retries.
    }
    if (!active || room || target !== LanNetUtil.normalizeWsUrl(el.serverUrlInput.value)) return;
  }
  roomListLoading = true;
  if (!silent && el.roomsStatus) {
    el.roomsStatus.textContent = "正在刷新房间列表…";
  }

  let fetchedViaWs = false;
  if (client && client.isOpen() && roomOrigin(client.url) === roomOrigin()) {
    try {
      client.send("list_rooms", { authToken: ProfileClient.getTokenForTarget(client.url), accessCode: roomCodeFor(client.url) });
      fetchedViaWs = true;
    } catch {
      fetchedViaWs = false;
    }
  }

  if (fetchedViaWs && window.AndroidLanBridge) return;
  const fetchedViaHttp = await fetchRoomsFromHttp();
  if (!fetchedViaWs && !fetchedViaHttp && !silent && client && !window.AndroidLanBridge) {
    // 尝试静默建立 WS 连接并拉取一次
    try {
      await client.connect(el.serverUrlInput ? el.serverUrlInput.value.trim() : "");
      if (client.isOpen()) {
        client.send("list_rooms", { authToken: ProfileClient.getTokenForTarget(client.url), accessCode: roomCodeFor(client.url) });
        fetchedViaWs = true;
      }
    } catch {
      // 未启动服务时不刷屏报错，仅在状态栏提示
      if (el.roomsStatus) {
        el.roomsStatus.textContent = "未连上房主服务，请确认地址或点击「刷新」重试";
      }
    }
  }

  roomListLoading = false;
  if (fetchedViaHttp || !fetchedViaWs) {
    renderRoomList();
  }
}

function startRoomListPolling() {
  stopRoomListPolling();
  roomListPollTimer = setInterval(() => {
    if (active && !room) {
      refreshRoomList(true);
    }
  }, 6000);
}

function stopRoomListPolling() {
  if (roomListPollTimer) {
    clearInterval(roomListPollTimer);
    roomListPollTimer = null;
  }
}

/* =========================================================
   大厅渲染
   ========================================================= */
function renderLobby() {
  partyPanel.sync(room, myPlayerId);
  if (!room) {
    syncPartyChoice();
    syncLanStage("lobby");
    syncLanBgmTheme(selectedCreateGame);
    el.lobbyOverlay.classList.remove("hidden");
    el.entryPanel.classList.remove("hidden");
    syncTavernBannerAndFelt();
    el.roomPanel.classList.add("hidden");
    el.roomBadge.classList.add("hidden");
    if (el.runoutBadge) el.runoutBadge.classList.add("hidden");
    if (el.showdownBanner) el.showdownBanner.classList.add("hidden");
    if (el.emoteBar) el.emoteBar.classList.add("hidden");
    stopTurnTimer();

    const saved = savedForHost(el.serverUrlInput.value);
    if (saved && saved.roomCode && saved.reconnectToken) {
      el.reconnectBtn.classList.remove("hidden");
      el.reconnectBtn.textContent = (saved.partyId ? "回到聚会" : "重连上次房间") + " (" + saved.roomCode + ")";
    } else {
      el.reconnectBtn.classList.add("hidden");
    }

    renderRoomList();
    startRoomListPolling();
    updateTopBar();
    return;
  }

  stopRoomListPolling();
  el.roomBadge.classList.remove("hidden");
  el.roomBadgeCode.textContent = room.roomCode;

  const roomGameType = normalizeGameType(room.config && room.config.gameType);
  const gMeta = getGameMeta(roomGameType);
  syncLanBgmTheme(roomGameType);

  if (room.status === "playing" && game) {
    el.lobbyOverlay.classList.add("hidden");
    return;
  }

  syncLanStage("lobby");
  syncTavernBannerAndFelt();
  el.lobbyOverlay.classList.remove("hidden");
  el.entryPanel.classList.add("hidden");
  el.roomPanel.classList.remove("hidden");
  el.roomCodeDisplay.textContent = room.roomCode;

  if (el.roomGameBadge) {
    el.roomGameBadge.className = `lan-game-badge ${roomGameType}`;
    el.roomGameBadge.textContent = `${gMeta.icon} ${gMeta.name}`;
  }

    if (el.roomSummary) {
    const cfg = room.config || {};
    const walletTag = cfg.walletMode === "real" ? " · 💰金币房(计云现金)" : " · 🎲娱乐房(不计云金币)";
    if (isPointsTable(roomGameType)) {
      el.roomSummary.textContent = gMeta.name+" · "+cfg.maxSeats+" 人积分桌 · 超时 "+formatTimeoutLabel(cfg.turnTimeoutSec ?? 30);
    } else if (roomGameType === "bridge") {
      el.roomSummary.textContent = "桥牌 · 南北对东西 · 定约计分 · 超时 " + formatTimeoutLabel(cfg.turnTimeoutSec ?? 30);
    } else if (roomGameType === "guandan") {
      el.roomSummary.textContent = "掼蛋 · 对家组队 · 底分 " + cfg.baseBet + " · 超时 " + formatTimeoutLabel(cfg.turnTimeoutSec ?? 30) + walletTag;
    } else if (roomGameType === "holdem") {
      el.roomSummary.textContent = `德州扑克 · 盲注 ${formatMoney(cfg.smallBlind)}/${formatMoney(cfg.bigBlind)} · 初始 ${formatMoney(cfg.startingChips)} · 超时 ${formatTimeoutLabel(cfg.turnTimeoutSec ?? 30)}${walletTag}`;
    } else if (roomGameType === "doudizhu") {
      const bidLabel = cfg.ddzBidMode === "score" ? "叫分制" : "抢地主";
      el.roomSummary.textContent = `欢乐斗地主（${bidLabel}） · 3人桌 · 底分 ${formatMoney(cfg.baseBet ?? 10)} · 初始 ${formatMoney(cfg.startingChips)} · 超时 ${formatTimeoutLabel(cfg.turnTimeoutSec ?? 30)}${walletTag}`;
    } else if (roomGameType === "niuniu") {
      el.roomSummary.textContent = `明牌斗牛 · ${cfg.maxSeats}人桌 · 底注 ${formatMoney(cfg.baseBet ?? 10)} · 初始 ${formatMoney(cfg.startingChips)} · 超时 ${formatTimeoutLabel(cfg.turnTimeoutSec ?? 30)}${walletTag}`;
    } else if (roomGameType === "zhajinhua") {
      el.roomSummary.textContent = `经典炸金花 · ${cfg.maxSeats}人桌 · 底注 ${formatMoney(cfg.baseBet ?? 10)} · 初始 ${formatMoney(cfg.startingChips)} · 超时 ${formatTimeoutLabel(cfg.turnTimeoutSec ?? 30)}${walletTag}`;
    } else if (roomGameType === "tuolaji") {
      const mLabel = cfg.tuolajiMode === "classic" ? "标准3张" : "梦幻赖子";
      el.roomSummary.textContent = `拖拉机（${mLabel}） · ${cfg.maxSeats}人桌 · 底注 ${formatMoney(cfg.baseBet ?? 10)} · 初始 ${formatMoney(cfg.startingChips)} · 超时 ${formatTimeoutLabel(cfg.turnTimeoutSec ?? 30)}${walletTag}`;
    } else {
      el.roomSummary.textContent = `升级 80 分 · 4人2v2（双副牌108张） · 底分 ${formatMoney(cfg.baseBet ?? 10)} · 初始 ${formatMoney(cfg.startingChips)} · 超时 ${formatTimeoutLabel(cfg.turnTimeoutSec ?? 30)}${walletTag}`;
    }
    if (room.party) el.roomSummary.textContent += " · 聚会只计桌分，断线保座 3 分钟";
  }

  const isHost = room.hostId === myPlayerId;
  el.hostConfigBar.classList.toggle("hidden", !isHost);
  if (isHost) {
    syncHostConfigFormForGame(roomGameType);
    if (el.cfgDdzMode) {
      el.cfgDdzMode.value = room.config.ddzBidMode === "score" ? "score" : "rob";
    }
    if (el.cfgTuolajiMode) {
      el.cfgTuolajiMode.value = room.config.tuolajiMode === "classic" ? "classic" : "dream";
    }
    el.cfgSeats.value = String(room.config.maxSeats);
    el.cfgSb.value = String(room.config.smallBlind);
    el.cfgBb.value = String(room.config.bigBlind);
    if (el.cfgBaseBet) {
      el.cfgBaseBet.value = String(room.config.baseBet ?? 10);
    }
    el.cfgChips.value = String(room.config.startingChips);
    if (el.cfgTimeout) {
      const tVal =
        room.config.turnTimeoutSec !== undefined ? room.config.turnTimeoutSec : 30;
      el.cfgTimeout.value = String(tVal);
    }
    if (el.cfgWalletMode) {
      el.cfgWalletMode.value = room.config.walletMode === "real" ? "real" : "casual";
    }
    el.cfgAiToggle.checked = Boolean(room.config.fillWithAI);
    syncAiCountOptions(el.cfgAiCount, room.config.maxSeats, room.config.aiCount);
    el.cfgAiCount.disabled = !room.config.fillWithAI;
  }

  // 渲染 2~8 个座位槽
  el.lobbySeatsGrid.innerHTML = "";
  const bySeat = new Map();
  room.seats.forEach((s) => bySeat.set(s.seatIndex, s));

  for (let idx = 0; idx < room.config.maxSeats; idx++) {
    const seat = bySeat.get(idx);
    const cell = document.createElement("div");
    if (!seat) {
      cell.className = "lan-lobby-seat empty";
      cell.textContent = `座位 ${idx + 1} · 空位`;
    } else {
      cell.className = `lan-lobby-seat${seat.ready ? " ready" : ""}${!seat.connected ? " offline" : ""}`;
      const head = document.createElement("div");
      head.className = "lan-lobby-seat-head";
      const frame = (seat.cosmetics && seat.cosmetics.avatarFrame) || "none";
      const titleText = (seat.cosmetics && seat.cosmetics.titleText) || "";
      const avSpan = document.createElement("span");
      avSpan.className = `seat-avatar-inline frame-${frame}`;
      avSpan.textContent = seat.avatar || "🤠";
      head.append(avSpan, document.createTextNode(` ${seat.nickname}`));
      if (titleText) {
        const badge = document.createElement("span");
        badge.className = "seat-title-badge";
        badge.textContent = titleText;
        head.appendChild(badge);
      }

      const meta = document.createElement("div");
      meta.className = "lan-lobby-seat-meta";
      const roleSpan = document.createElement("span");
      roleSpan.textContent = seat.isHost ? "👑 房主" : seat.isAI ? "🤖 AI" : "真人";
      const stateSpan = document.createElement("span");
      stateSpan.textContent = !seat.connected
        ? "断线中"
        : seat.ready
          ? "已准备"
          : "等待准备";
      meta.append(roleSpan, stateSpan);
      cell.append(head, meta);
    }
    el.lobbySeatsGrid.appendChild(cell);
  }

  const me = room.seats.find((s) => s.playerId === myPlayerId);
  el.readyBtn.classList.toggle("hidden", isHost);
  el.readyBtn.disabled = !!room.party?.waiting.length;
  if (me) {
    el.readyBtn.textContent = me.ready ? "取消准备" : "准备就绪";
  }

  el.startBtn.classList.toggle("hidden", !isHost);
  el.startBtn.disabled = !room.canStart;
  el.startBtn.textContent = room.canStart
    ? `开始牌局 (${room.totalSeated}人)`
    : `等待开局 (${room.totalSeated}/${room.config.maxSeats}人)`;

  updateTopBar();
}

/* =========================================================
   原地增量座位 DOM 管理（彻底杜绝闪屏 & 保留 3D 翻牌与表情气泡）
   ========================================================= */
function createSeatShell(playerId, isMe) {
  const card = document.createElement("div");
  card.className = `seat${isMe ? " is-player seat-pos-0" : " lan-opp-seat"}`;
  card.dataset.playerId = String(playerId);

  const dealerChip = document.createElement("div");
  dealerChip.className = "dealer-chip";
  dealerChip.textContent = "D";

  const speechBubble = document.createElement("div");
  speechBubble.className = "speech-bubble";

  const emoteBubble = document.createElement("div");
  emoteBubble.className = "emote-bubble";

  const top = document.createElement("div");
  top.className = "seat-top";
  const av = document.createElement("div");
  av.className = "seat-avatar";
  const info = document.createElement("div");
  info.className = "seat-info";
  const nameEl = document.createElement("div");
  nameEl.className = "seat-name";
  const chipsEl = document.createElement("div");
  chipsEl.className = "seat-chips";
  info.append(nameEl, chipsEl);
  top.append(av, info);

  const cardsWrap = document.createElement("div");
  cardsWrap.className = "seat-cards";

  const meta = document.createElement("div");
  meta.className = "seat-meta";
  const actSpan = document.createElement("span");
  actSpan.className = "seat-action";
  const betSpan = document.createElement("span");
  betSpan.className = "seat-bet";
  meta.append(actSpan, betSpan);

  const handEl = document.createElement("div");
  handEl.className = "seat-handname";

  const timerWrap = document.createElement("div");
  timerWrap.className = "seat-timer-bar hidden";
  const timerFill = document.createElement("div");
  timerFill.className = "seat-timer-fill";
  const timerText = document.createElement("span");
  timerText.className = "seat-timer-text";
  timerWrap.append(timerFill, timerText);

  card.append(dealerChip, speechBubble, emoteBubble, top, cardsWrap, meta, handEl, timerWrap);
  return card;
}

function updateSeatDom(card, seat, isMe, posCoord) {
  card.classList.toggle("is-player", isMe);
  card.classList.toggle("seat-pos-0", isMe);
  card.classList.toggle("lan-opp-seat", !isMe);

  const isTurn = Boolean(game && !game.runout && game.turnSeat === seat.seatIndex);
  card.classList.toggle("active", isTurn);
  card.classList.toggle("folded", Boolean(seat.folded));
  card.classList.toggle("winner", Boolean(seat.winner));
  card.classList.toggle("offline", !seat.connected);

  if (!isMe && posCoord) {
    card.style.setProperty("--seat-x", `${posCoord.x}%`);
    card.style.setProperty("--seat-y", `${posCoord.y}%`);
    card.classList.toggle("seat-top-edge", posCoord.y <= 22);
    card.classList.toggle("seat-left-edge", posCoord.x <= 22);
    card.classList.toggle("seat-right-edge", posCoord.x >= 78);
  } else {
    card.style.removeProperty("--seat-x");
    card.style.removeProperty("--seat-y");
    card.classList.remove("seat-top-edge", "seat-left-edge", "seat-right-edge");
  }

  const dealerChip = card.querySelector(".dealer-chip");
  if (dealerChip) {
    dealerChip.classList.toggle(
      "show",
      Boolean(game && game.handNo > 0 && game.dealerSeat === seat.seatIndex)
    );
  }

  const speechBubble = card.querySelector(".speech-bubble");
  if (speechBubble) {
    const txt = seat.bubble || "";
    speechBubble.textContent = txt;
    speechBubble.classList.toggle("show", Boolean(txt));
  }

  applyEmoteToSeatDom(card, seat.playerId);

  const av = card.querySelector(".seat-avatar");
  if (av) {
    const frame = (seat.cosmetics && seat.cosmetics.avatarFrame) || "none";
    av.className = `seat-avatar frame-${frame}`;
    av.textContent = seat.avatar || "🤠";
  }

  const nameEl = card.querySelector(".seat-name");
  if (nameEl) {
    const hostMark = seat.isHost ? "👑" : "";
    const titleText = (seat.cosmetics && seat.cosmetics.titleText) || "";
    nameEl.textContent = isMe ? `${hostMark}${seat.nickname} (你)` : `${hostMark}${seat.nickname}`;
    if (titleText) {
      const badge = document.createElement("span");
      badge.className = "seat-title-badge";
      badge.textContent = titleText;
      nameEl.appendChild(badge);
    }
  }

  const chipsEl = card.querySelector(".seat-chips");
  if (chipsEl) chipsEl.textContent = formatMoney(seat.chips);

  const cardsWrap = card.querySelector(".seat-cards");
  if (cardsWrap) {
    syncCardsIncremental(cardsWrap, seat.cards || [], {
      forceFaceUp: null,
      emblem: "♦",
      animateEnter: true,
      onFlip: () => {
        sound() && sound().playCardFlip();
      },
    });
  }

  const actSpan = card.querySelector(".seat-action");
  if (actSpan) {
    actSpan.textContent = !seat.connected
      ? "已断线"
      : seat.sittingOut
        ? "暂离"
        : seat.actionText || "";
  }

  const betSpan = card.querySelector(".seat-bet");
  if (betSpan) {
    betSpan.textContent = seat.bet > 0 ? formatMoney(seat.bet) : "";
  }

  const handEl = card.querySelector(".seat-handname");
  if (handEl) {
    const showWon = seat.winner && seat.wonAmount > 0;
    const label = seat.handName
      ? showWon
        ? `${seat.handName} +${formatMoney(seat.wonAmount)}`
        : seat.handName
      : showWon
        ? `赢 +${formatMoney(seat.wonAmount)}`
        : "";
    handEl.textContent = label;
    handEl.classList.toggle("show", Boolean(label));
  }
}

function syncSeatsContainer(container, seatsList, isMeContainer, layouts) {
  const wantedIds = new Set(seatsList.map((s) => String(s.playerId)));

  // 移除不再存在的座位节点
  Array.from(container.children).forEach((node) => {
    if (!wantedIds.has(node.dataset.playerId)) {
      node.remove();
    }
  });

  // 按顺序复用或创建节点
  seatsList.forEach((seat, idx) => {
    const pid = String(seat.playerId);
    let node = container.querySelector(`.seat[data-player-id="${CSS.escape(pid)}"]`);
    if (!node) {
      node = createSeatShell(pid, isMeContainer);
      container.appendChild(node);
    }
    const coord = !isMeContainer && layouts ? layouts[idx] : null;
    updateSeatDom(node, seat, isMeContainer, coord);
  });
}

/* =========================================================
   行动倒计时条（座位内 + 底部操作栏实时平滑更新）
   ========================================================= */
function stopTurnTimer() {
  if (turnTimerInterval) {
    clearInterval(turnTimerInterval);
    turnTimerInterval = null;
  }
  if (el.turnTimerWrap) {
    el.turnTimerWrap.classList.add("hidden");
    el.turnTimerWrap.classList.remove("my-turn", "urgent");
  }
  if (el.table) {
    el.table.querySelectorAll(".seat-timer-bar").forEach((bar) => {
      bar.classList.add("hidden");
      bar.classList.remove("urgent");
    });
  }
}

function updateTurnTimerTick() {
  if (!active || !game) {
    stopTurnTimer();
    return;
  }

  const deadline = Number(game.turnDeadlineTs);
  const inAction =
    game.phase !== "idle" &&
    game.phase !== "ended" &&
    !game.runout &&
    game.turnSeat >= 0 &&
    Number.isFinite(deadline) &&
    deadline > 0;

  if (!inAction) {
    stopTurnTimer();
    return;
  }

  const now = client ? client.getServerNow() : Date.now();
  const remainingMs = Math.max(0, deadline - now);
  const ratio = Math.max(0, Math.min(1, remainingMs / Math.max(1000, turnEffectiveTotalMs)));
  const secLeft = Math.ceil(remainingMs / 1000);
  const isUrgent = secLeft <= 5;

  const turnSeatObj = (game.seats || []).find((s) => s.seatIndex === game.turnSeat);
  const isMyTurn = Boolean(game.legalActions && game.legalActions.isMyTurn);

  // 更新操作栏倒计时条
  if (el.turnTimerWrap && el.turnTimerFill && el.turnTimerLabel) {
    el.turnTimerWrap.classList.remove("hidden");
    el.turnTimerWrap.classList.toggle("my-turn", isMyTurn);
    el.turnTimerWrap.classList.toggle("urgent", isUrgent);
    el.turnTimerFill.style.width = `${(ratio * 100).toFixed(1)}%`;
    const actorName = isMyTurn
      ? "轮到你行动"
      : `${turnSeatObj ? turnSeatObj.nickname : "玩家"}思考中`;
    el.turnTimerLabel.textContent = `${actorName} · ${secLeft}s`;
  }

  // 轮到自己且剩最后 5 秒：每秒一次怀表滴答提示
  if (isMyTurn && secLeft > 0 && secLeft <= 5) {
    const tickKey = `${lastTurnKey}_${secLeft}`;
    if (tickKey !== updateTurnTimerTick._lastTickKey) {
      updateTurnTimerTick._lastTickKey = tickKey;
      sound() && sound().playTick(secLeft <= 3);
    }
  }

  // 更新座位内倒计时条
  if (el.table) {
    const activePid = turnSeatObj ? String(turnSeatObj.playerId) : "";
    el.table.querySelectorAll(".seat").forEach((seatNode) => {
      const bar = seatNode.querySelector(".seat-timer-bar");
      if (!bar) return;
      const isTarget = seatNode.dataset.playerId === activePid;
      bar.classList.toggle("hidden", !isTarget);
      if (isTarget) {
        bar.classList.toggle("urgent", isUrgent);
        const fill = bar.querySelector(".seat-timer-fill");
        const txt = bar.querySelector(".seat-timer-text");
        if (fill) fill.style.width = `${(ratio * 100).toFixed(1)}%`;
        if (txt) txt.textContent = `${secLeft}s`;
      }
    });
  }
}

function syncTurnTimer() {
  if (!game || !game.turnDeadlineTs || game.phase === "ended" || game.phase === "idle" || game.runout) {
    lastTurnKey = "";
    stopTurnTimer();
    return;
  }

  const key = `${game.handNo}_${game.turnSeat}_${game.turnDeadlineTs}`;
  if (key !== lastTurnKey) {
    lastTurnKey = key;
    const now = client ? client.getServerNow() : Date.now();
    const initialRemaining = Math.max(1000, Number(game.turnDeadlineTs) - now);
    const configuredMs =
      game.turnTimeoutSec && Number(game.turnTimeoutSec) > 0
        ? Number(game.turnTimeoutSec) * 1000
        : initialRemaining;
    // 若断线触发了 5s 短倒计时，以剩余时间作为满槽基准，让进度条从 100% 平滑走完
    turnEffectiveTotalMs =
      initialRemaining < configuredMs * 0.45 ? initialRemaining : Math.max(configuredMs, initialRemaining);
  }

  updateTurnTimerTick();
  if (!turnTimerInterval) {
    turnTimerInterval = setInterval(updateTurnTimerTick, 100);
  }
}

/* =========================================================
   快捷表情气泡（严格 textContent 防 XSS）
   ========================================================= */
function applyEmoteToSeatDom(seatNode, playerId) {
  if (!seatNode) return;
  const bubble = seatNode.querySelector(".emote-bubble");
  if (!bubble) return;
  const entry = activeEmotes.get(String(playerId));
  if (entry && entry.expiresAt > Date.now()) {
    const content = entry.text ? `${entry.emoji} ${entry.text}` : entry.emoji;
    bubble.textContent = content;
    bubble.classList.add("show");
  } else {
    bubble.classList.remove("show");
  }
}

function showEmoteBubble(payload) {
  if (!payload || !payload.emoji) return;
  let pid = payload.playerId ? String(payload.playerId) : "";
  if (!pid && game && typeof payload.seatIndex === "number") {
    const seat = (game.seats || []).find((s) => s.seatIndex === payload.seatIndex);
    if (seat) pid = String(seat.playerId);
  }
  if (!pid) return;

  const prev = activeEmotes.get(pid);
  if (prev && prev.timer) clearTimeout(prev.timer);

  const emoji = String(payload.emoji).slice(0, 8);
  const text = payload.text ? String(payload.text).trim().slice(0, 16) : "";
  const expiresAt = Date.now() + 3200;

  const timer = setTimeout(() => {
    const cur = activeEmotes.get(pid);
    if (cur && cur.expiresAt <= Date.now() + 50) {
      activeEmotes.delete(pid);
      if (el.table) {
        const seatNode = el.table.querySelector(`.seat[data-player-id="${CSS.escape(pid)}"]`);
        applyEmoteToSeatDom(seatNode, pid);
      }
    }
  }, 3250);

  activeEmotes.set(pid, { emoji, text, expiresAt, timer });

  if (el.table) {
    const seatNode = el.table.querySelector(`.seat[data-player-id="${CSS.escape(pid)}"]`);
    applyEmoteToSeatDom(seatNode, pid);
  }
  sound() && sound().playEmote();
}

function clearAllEmotes() {
  activeEmotes.forEach((entry) => {
    if (entry.timer) clearTimeout(entry.timer);
  });
  activeEmotes.clear();
}

function handleSendEmote(emoji, text) {
  if (!client || !client.isOpen() || !room) {
    toast("进入房间后才能发送快捷表情");
    return;
  }
  const now = Date.now();
  if (now - lastEmoteSentAt < 1200) {
    return;
  }
  lastEmoteSentAt = now;
  try {
    client.send("send_emote", { emoji, text });
  } catch (err) {
    toast(err.message || "表情发送失败");
  }
}

/* =========================================================
   全下跑马与摊牌赢家横幅
   ========================================================= */
function renderShowdownAndRunout() {
  if (!game) return;

  // 全下跑马状态指示
  if (el.runoutBadge) {
    const isRunout = Boolean(game.runout && game.phase !== "ended");
    el.runoutBadge.classList.toggle("hidden", !isRunout);
    if (isRunout) {
      const boardLen = (game.board || []).length;
      const streetText =
        boardLen < 3 ? "等待翻牌" : boardLen === 3 ? "翻牌已出" : boardLen === 4 ? "转牌已出" : "河牌已出";
      el.runoutBadge.textContent = `🐎 全下逐街跑马 · ${streetText}`;
    }
  }

  // 摊牌赢家横幅
  if (!el.showdownBanner) return;
  const isEnded = game.phase === "ended";
  if (!isEnded || showdownDismissedHand === game.handNo) {
    el.showdownBanner.classList.add("hidden");
    return;
  }

  const seatsById = new Map((game.seats || []).map((s) => [s.playerId, s]));
  let winners = [];
  if (game.lastEvent && Array.isArray(game.lastEvent.winners) && game.lastEvent.winners.length > 0) {
    winners = game.lastEvent.winners.map((w) => {
      const seat = seatsById.get(w.playerId);
      return {
        nickname: (seat && seat.nickname) || w.nickname || "玩家",
        avatar: (seat && seat.avatar) || "🏆",
        amount: w.amount || (seat && seat.wonAmount) || 0,
        handName: w.handName || (seat && seat.handName) || "",
      };
    });
  } else {
    winners = (game.seats || [])
      .filter((s) => s.winner)
      .map((s) => ({
        nickname: s.nickname,
        avatar: s.avatar || "🏆",
        amount: s.wonAmount || 0,
        handName: s.handName || "",
      }));
  }

  if (winners.length === 0) {
    el.showdownBanner.classList.add("hidden");
    return;
  }

  el.showdownBanner.innerHTML = "";
  const titleEl = document.createElement("div");
  titleEl.className = "lan-showdown-title";
  const reasonShowdown = game.lastEvent && game.lastEvent.reason === "showdown";
  titleEl.textContent = reasonShowdown ? "🏆 摊牌结算" : "🏆 本局获胜";

  const listEl = document.createElement("div");
  listEl.className = "lan-showdown-list";

  winners.forEach((w) => {
    const item = document.createElement("span");
    item.className = "lan-showdown-item";
    const handPart = w.handName ? `（${w.handName}）` : "";
    const amtPart = w.amount > 0 ? ` +${formatMoney(w.amount)}` : "";
    item.textContent = `${w.avatar} ${w.nickname}${handPart}${amtPart}`;
    listEl.appendChild(item);
  });

  el.showdownBanner.append(titleEl, listEl);
  el.showdownBanner.classList.remove("hidden");
}

/* =========================================================
   牌桌渲染主函数（全增量，零闪屏）
   ========================================================= */
function renderGame() {
  if (!game) return;
  el.lobbyOverlay.classList.add("hidden");
  if (el.emoteBar) el.emoteBar.classList.remove("hidden");

  const seats = game.seats || [];
  const total = seats.length;
  el.table.classList.toggle("lan-dense", total >= 6);
  el.table.classList.toggle("lan-ultra-dense", total >= 7);

  const myIdxInArr = seats.findIndex((s) => s.playerId === myPlayerId);
  const pivot = myIdxInArr >= 0 ? myIdxInArr : 0;

  // 顺时针视角旋转：自己固定底部，其余 N-1 名玩家按顺时针排布在椭圆上方
  const rotated = [];
  for (let i = 0; i < total; i++) {
    rotated.push(seats[(pivot + i) % total]);
  }

  const me = rotated[0] || null;
  const opponents = rotated.slice(1);
  const layout = getOpponentLayout(opponents.length);

  syncSeatsContainer(el.seatsLayer, opponents, false, layout);
  syncSeatsContainer(el.playerSeat, me ? [me] : [], true, null);

  syncCardsIncremental(el.boardCards, game.board || [], {
    forceFaceUp: true,
    emblem: "♦",
    animateEnter: true,
    onDeal: () => {
      sound() && sound().playCardDeal();
    },
  });

  el.potValue.textContent = formatMoney(game.pot);
  el.message.textContent = game.message || "";

  // HUD
  el.hudHand.textContent = game.myHandName || "—";
  el.hudPot.textContent = formatMoney(game.pot);
  const legal = game.legalActions || {};
  const inHand = game.phase !== "idle" && game.phase !== "ended";
  el.hudCall.textContent = !inHand
    ? "—"
    : game.runout
      ? "全下跑马中"
      : legal.isMyTurn
        ? legal.canCheck
          ? "可过牌"
          : formatMoney(legal.callAmount)
        : "等待他人";

  const timeoutDesc =
    game.turnTimeoutSec !== undefined ? ` · 超时${formatTimeoutLabel(game.turnTimeoutSec)}` : "";
  el.hudHint.textContent = `第 ${game.handNo} 局 · 盲注 ${formatMoney(game.smallBlind)}/${formatMoney(game.bigBlind)} · ${total}人桌${timeoutDesc}`;

  // 按钮状态（完全由服务端 legalActions 驱动）
  const isHost = game.hostId === myPlayerId;
  const isEnded = game.phase === "ended";

  el.foldBtn.disabled = !legal.canFold;
  el.callBtn.disabled = !(legal.canCheck || legal.canCall);
  el.callBtn.textContent = legal.canCall ? `跟注 ${formatMoney(legal.callAmount)}` : "过牌";
  el.raiseBtn.disabled = !legal.canRaise;
  el.allinBtn.disabled = !legal.canAllIn;

  el.nextBtn.classList.toggle("hidden", !(isEnded && isHost));
  el.nextBtn.disabled = !(isEnded && isHost);

  if (el.switchGameBtn) {
    el.switchGameBtn.classList.toggle("hidden", !isHost);
  }

  const canRebuy = Boolean(isEnded && me && me.chips < game.bigBlind);
  el.rebuyBtn.classList.toggle("hidden", !canRebuy);

  if (!legal.isMyTurn) {
    el.raisePanel.classList.add("hidden");
  }

  renderShowdownAndRunout();
  syncTurnTimer();
  updateTopBar();
}

function openRaisePanel() {
  if (!game || !game.legalActions || !game.legalActions.canRaise) return;
  const { minRaiseTo, maxRaiseTo } = game.legalActions;
  el.raiseSlider.min = String(minRaiseTo);
  el.raiseSlider.max = String(maxRaiseTo);
  el.raiseSlider.step = String(Math.max(10, game.smallBlind));
  el.raiseSlider.value = String(minRaiseTo);
  el.raiseValue.textContent = formatMoney(minRaiseTo);
  el.raisePanel.classList.remove("hidden");
}

/* =========================================================
   配置解析与网络动作
   ========================================================= */
async function ensureConnected() {
  const target = LanNetUtil.normalizeWsUrl(el.serverUrlInput.value);
  await client.connect(target);
  if (!client.isOpen() || client.url !== target || target !== LanNetUtil.normalizeWsUrl(el.serverUrlInput.value)) {
    throw new Error("服务器已切换，请重试");
  }
}

function parseTurnTimeoutSec(timeoutEl) {
  if (!timeoutEl) return 30;
  const raw = Math.trunc(Number(timeoutEl.value));
  if (!Number.isFinite(raw) || raw <= 0) {
    timeoutEl.value = "0";
    return 0;
  }
  const clamped = Math.max(10, Math.min(120, raw));
  timeoutEl.value = String(clamped);
  return clamped;
}

function parseBlindAndChips(sbEl, bbEl, chipsEl, timeoutEl) {
  const sb = Math.max(1, Math.trunc(Number(sbEl.value) || 0));
  const bb = Math.max(sb, Math.trunc(Number(bbEl.value) || 0));
  const chips = Math.max(bb * 2, Math.trunc(Number(chipsEl.value) || 0));
  sbEl.value = String(sb);
  bbEl.value = String(bb);
  chipsEl.value = String(chips);
  const turnTimeoutSec = parseTurnTimeoutSec(timeoutEl);
  return { sb, bb, chips, turnTimeoutSec };
}

function parseBaseBet(baseBetEl, fallback = 10) {
  if (!baseBetEl) return fallback;
  const val = Math.max(1, Math.min(10000, Math.trunc(Number(baseBetEl.value) || fallback)));
  baseBetEl.value = String(val);
  return val;
}

async function handleCreateRoom() {
  const party = document.getElementById("party-create").checked;
  try {
    await ensureConnected();
    if (party && (!document.getElementById("party-create").checked || !partyModes.includes(selectedCreateGame)))
      throw new Error("当前服务器未开放该玩法的聚会房");
    const { sb, bb, chips, turnTimeoutSec } = parseBlindAndChips(
      el.createSb,
      el.createBb,
      el.createChips,
      el.createTimeout
    );
    const baseBet = parseBaseBet(el.createBaseBet, 10);
    const gType = selectedCreateGame;
    const isDdz = gType === "doudizhu";
    const isFixedFour = ["tractor","guandan","bridge"].includes(gType);
    const ddzBidMode = el.createDdzMode && el.createDdzMode.value === "score" ? "score" : "rob";
    const tuolajiMode = el.createTuolajiMode && el.createTuolajiMode.value === "classic" ? "classic" : "dream";
    const walletMode = el.createWalletMode && el.createWalletMode.value === "real" ? "real" : "casual";
    const accessCode = roomCodeFor(client.url, true);
    const trustedTok = ProfileClient.getTokenForTarget(client.url);
    if (walletMode === "real" && !trustedTok) {
      toast("当前连接的不是已登录的可信云服务器，手机/局域网房主仅支持娱乐房", 4000);
      return;
    }
    client.send("create_room", {
      ...(party ? { party: true, partyVersion: 1 } : {}),
      nickname: el.nicknameInput.value.trim() || "亚瑟",
      avatar: selectedAvatar,
      gameType: gType,
      ddzBidMode,
      tuolajiMode,
      walletMode,
      authToken: trustedTok,
      tavernOwner: trustedTok && ProfileClient.getProfile() ? ProfileClient.getProfile().username : undefined,
      accessCode,
      maxSeats: isPointsTable(gType)?pointRules[gType].seats : isDdz ? 3 : isFixedFour ? 4 : Number(el.createSeats.value),
      smallBlind: sb,
      bigBlind: bb,
      baseBet,
      startingChips: chips,
      turnTimeoutSec,
      fillWithAI: isDdz || isFixedFour || isPointsTable(gType) ? true : el.createAiToggle.checked,
      aiCount: isPointsTable(gType)?pointRules[gType].seats-1 : isDdz ? 2 : isFixedFour ? 3 : el.createAiToggle.checked ? Number(el.createAiCount.value) : 0,
    });
  } catch (err) {
    updateConnPill("error", "连接失败");
    if (window.location.protocol === "file:" && !window.AndroidLanBridge) {
      toast(
        "直接双击 index.html 无本地服务：请先运行 npm start 打开 http://127.0.0.1:3000，或上方填入手机房主 IP",
        5200
      );
    } else {
      toast(err.message || "建房失败", 3600);
    }
  }
}

async function handleJoinRoom(useSavedToken = false, explicitCode = "") {
  try {
    await ensureConnected();
    if (useSavedToken) {
      const saved = savedForHost(client.url);
      if (!saved || !saved.roomCode || !saved.reconnectToken) {
        toast("没有可重连的历史房间记录（或已超过 4 小时有效期）");
        renderLobby();
        return;
      }
      const accessCode = roomCodeFor(client.url, true);
      client.send("join_room", {
        roomCode: saved.roomCode,
        partyId: saved.partyId,
        reconnectToken: saved.reconnectToken,
        nickname: el.nicknameInput.value.trim() || saved.nickname,
        avatar: selectedAvatar,
        authToken: ProfileClient.getTokenForTarget(client.url),
        accessCode,
      });
      return;
    }

    const code = String(explicitCode || el.joinCodeInput.value || "")
      .trim()
      .toUpperCase();
    if (!code) {
      toast("请输入 4 位房间号，或在下方房间列表点击加入");
      return;
    }
    const accessCode = roomCodeFor(client.url, true);
    client.send("join_room", {
      roomCode: code,
      nickname: el.nicknameInput.value.trim() || "约翰",
      avatar: selectedAvatar,
      authToken: ProfileClient.getTokenForTarget(client.url),
      accessCode,
    });
  } catch (err) {
    updateConnPill("error", "连接失败");
    toast(err.message || "加入房间失败", 3600);
  }
}

function handleReturnToLobby() {
  if (!client || !client.isOpen() || !room || room.hostId !== myPlayerId) return;
  window.CasinoShell.confirmRoomChange(() => {
    if (!client?.isOpen() || room?.hostId !== myPlayerId) return;
    try {
      client.send("return_to_lobby", {});
    } catch (err) {
      toast(err.message || "返回大厅失败");
    }
  });
}

function sendConfigUpdate(overrideGameType = null) {
  if (!room || room.hostId !== myPlayerId) return;
  if (overrideGameType) {
    const target = normalizeGameType(overrideGameType);
    const ddzBidMode = el.cfgDdzMode && el.cfgDdzMode.value === "score" ? "score" : "rob";
    const tuolajiMode = el.cfgTuolajiMode && el.cfgTuolajiMode.value === "classic" ? "classic" : "dream";
    client.send("update_room_config", { gameType: target, ddzBidMode, tuolajiMode });
    return;
  }
  const gType = normalizeGameType(room.config && room.config.gameType);
  const isDdz = gType === "doudizhu";
  const isFixedFour = ["tractor","guandan","bridge"].includes(gType);
  const maxSeats = isPointsTable(gType)?pointRules[gType].seats : isDdz ? 3 : isFixedFour ? 4 : Number(el.cfgSeats.value);
  const fillWithAI = isDdz || isFixedFour || isPointsTable(gType) ? true : el.cfgAiToggle.checked;
  const { sb, bb, chips, turnTimeoutSec } = parseBlindAndChips(
    el.cfgSb,
    el.cfgBb,
    el.cfgChips,
    el.cfgTimeout
  );
  const baseBet = parseBaseBet(el.cfgBaseBet, 10);
  const ddzBidMode = el.cfgDdzMode && el.cfgDdzMode.value === "score" ? "score" : "rob";
  const tuolajiMode = el.cfgTuolajiMode && el.cfgTuolajiMode.value === "classic" ? "classic" : "dream";
  const walletMode = el.cfgWalletMode && el.cfgWalletMode.value === "real" ? "real" : "casual";
  el.cfgAiCount.disabled = !fillWithAI;
  syncAiCountOptions(el.cfgAiCount, maxSeats, el.cfgAiCount.value);
  client.send("update_room_config", {
    gameType: gType,
    ddzBidMode,
    tuolajiMode,
    walletMode,
    maxSeats,
    smallBlind: sb,
    bigBlind: bb,
    baseBet,
    startingChips: chips,
    turnTimeoutSec,
    fillWithAI,
    aiCount: isPointsTable(gType) ? Math.max(0,maxSeats-(room.humanCount||1)) : isDdz
      ? Math.max(0, 3 - (room.humanCount || 1))
      : isFixedFour
        ? Math.max(0, 4 - (room.humanCount || 1))
        : fillWithAI
          ? Number(el.cfgAiCount.value)
          : 0,
  });
}

function ensureLanDdzView() {
  if (lanDdzView) return lanDdzView;
  lanDdzView = new DoudizhuView({
    tableEl: el.lanDdzStage,
    controlsEl: el.lanDdzControls,
    onAction: (action, payload) => {
      if (!client || !client.isOpen()) return;
      client.send("player_action", { action, ...(payload || {}) });
    },
    onNextHand: () => {
      if (client && client.isOpen()) client.send("next_hand", {});
    },
    onRebuy: () => {
      if (client && client.isOpen()) client.send("rebuy", {});
    },
    onToggleLobby: () => {
      if (room?.party) return partyPanel.show();
      if (room && el.lobbyOverlay) el.lobbyOverlay.classList.toggle("hidden");
    },
    onReturnLobby: handleReturnToLobby,
    isLan: true,
    isHostFn: (st) =>
      Boolean((st && st.hostId === myPlayerId) || (room && room.hostId === myPlayerId)),
    getServerNow: () => (client ? client.getServerNow() : Date.now()),
  });
  return lanDdzView;
}

function ensureLanNnView() {
  if (lanNnView) return lanNnView;
  lanNnView = new NiuNiuView({
    tableEl: el.lanNnStage,
    controlsEl: el.lanNnControls,
    onAction: (action, payload) => {
      if (!client || !client.isOpen()) return;
      client.send("player_action", { action, ...(payload || {}) });
    },
    onNextHand: () => {
      if (client && client.isOpen()) client.send("next_hand", {});
    },
    onRebuy: () => {
      if (client && client.isOpen()) client.send("rebuy", {});
    },
    onToggleLobby: () => {
      if (room && el.lobbyOverlay) el.lobbyOverlay.classList.toggle("hidden");
    },
    onReturnLobby: handleReturnToLobby,
    isLan: true,
    isHostFn: (st) =>
      Boolean((st && st.hostId === myPlayerId) || (room && room.hostId === myPlayerId)),
    getServerNow: () => (client ? client.getServerNow() : Date.now()),
  });
  return lanNnView;
}

function playLanDdzSfx(payload, prevPhase, prevHandNo, prevMyTurn) {
  const s = sound();
  if (!s || !payload) return;
  if (payload.handNo !== prevHandNo) {
    ddzAlertedMap.clear();
  }
  const ev = payload.lastEvent;
  if (ev) {
    if ((ev.type === "hand_started" && payload.handNo !== prevHandNo) || ev.type === "ddz_redeal") {
      ddzAlertedMap.clear();
      s.playShuffle();
    } else if (ev.type === "ddz_bid") {
      s.playDdzBid(ev.bid);
    } else if (ev.type === "ddz_landlord_appointed") {
      s.playDdzBid(3);
    } else if (ev.type === "ddz_pass") {
      s.playDdzPass();
    } else if (ev.type === "ddz_play" && ev.play) {
      s.playDdzPlay(ev.play.type);
      const actor = (payload.seats || []).find((p) => p.seatIndex === ev.seatIndex);
      if (actor && actor.cardCount > 0 && actor.cardCount <= 2) {
        if (ddzAlertedMap.get(actor.playerId) !== actor.cardCount) {
          ddzAlertedMap.set(actor.playerId, actor.cardCount);
          setTimeout(() => {
            const snd = sound();
            if (active && snd) snd.playDdzAlert();
          }, 220);
        }
      }
    } else if (ev.type === "hand_ended" && prevPhase !== "ended") {
      const meWon = (ev.winners || []).some((w) => w.playerId === myPlayerId);
      if (meWon) s.playDdzWin(Boolean(ev.isSpring));
      else s.playDdzLose();
    }
  }
  const nowMyTurn = Boolean(payload.legalActions && payload.legalActions.isMyTurn);
  if (nowMyTurn && !prevMyTurn && payload.phase !== "ended") {
    s.playTurnNotify();
  }
}

function playLanNiuNiuSfx(payload, prevPhase, prevHandNo, prevMyTurn) {
  const s = sound();
  if (!s || !payload) return;
  const ev = payload.lastEvent;
  if (ev) {
    if (ev.type === "hand_started" && payload.handNo !== prevHandNo) {
      s.playShuffle();
    } else if (ev.type === "niuniu_rob") {
      s.playChip(ev.mult > 0 ? ev.mult * 80 : -80);
    } else if (ev.type === "niuniu_banker_chosen") {
      s.playTurnNotify();
    } else if (ev.type === "niuniu_bet") {
      s.playChip((ev.mult || 1) * 50);
    } else if (ev.type === "hand_ended" && prevPhase !== "ended") {
      s.playCardFlip();
      const me = (payload.seats || []).find((p) => p.playerId === myPlayerId);
      const rank = me ? me.handRank : 0;
      setTimeout(() => {
        const snd = sound();
        if (active && snd) snd.playNiuniuBull(rank);
      }, 180);
    }
  }
  const nowMyTurn = Boolean(payload.legalActions && payload.legalActions.isMyTurn);
  if (nowMyTurn && !prevMyTurn && payload.phase !== "ended") {
    s.playTurnNotify();
  }
}

function ensureLanZjhView() {
  if (lanZjhView) return lanZjhView;
  lanZjhView = new ZhajinhuaView({
    tableEl: el.lanZjhStage,
    controlsEl: el.lanZjhControls,
    onAction: (action, payload) => {
      if (!client || !client.isOpen()) return;
      client.send("player_action", { action, ...(payload || {}) });
    },
    onNextHand: () => {
      if (client && client.isOpen()) client.send("next_hand", {});
    },
    onRebuy: () => {
      if (client && client.isOpen()) client.send("rebuy", {});
    },
    onToggleLobby: () => {
      if (room && el.lobbyOverlay) el.lobbyOverlay.classList.toggle("hidden");
    },
    onReturnLobby: handleReturnToLobby,
    isLan: true,
    isHostFn: (st) =>
      Boolean((st && st.hostId === myPlayerId) || (room && room.hostId === myPlayerId)),
    getServerNow: () => (client ? client.getServerNow() : Date.now()),
  });
  return lanZjhView;
}

function ensureLanTljView() {
  if (lanTljView) return lanTljView;
  lanTljView = new TuolajiView({
    tableEl: el.lanTljStage,
    controlsEl: el.lanTljControls,
    onAction: (action, payload) => {
      if (!client || !client.isOpen()) return;
      client.send("player_action", { action, ...(payload || {}) });
    },
    onNextHand: () => {
      if (client && client.isOpen()) client.send("next_hand", {});
    },
    onRebuy: () => {
      if (client && client.isOpen()) client.send("rebuy", {});
    },
    onToggleLobby: () => {
      if (room && el.lobbyOverlay) el.lobbyOverlay.classList.toggle("hidden");
    },
    onReturnLobby: handleReturnToLobby,
    isLan: true,
    isHostFn: (st) =>
      Boolean((st && st.hostId === myPlayerId) || (room && room.hostId === myPlayerId)),
    getServerNow: () => (client ? client.getServerNow() : Date.now()),
  });
  return lanTljView;
}

function playLanTljSfx(payload, prevPhase, prevHandNo, prevMyTurn) {
  const s = sound();
  if (!s || !payload) return;
  const ev = payload.lastEvent;
  if (ev) {
    if (ev.type === "hand_started" && payload.handNo !== prevHandNo) {
      s.playShuffle();
    } else if (ev.type === "tlj_look") {
      s.playCardFlip();
    } else if (ev.type === "tlj_bet" || ev.type === "tlj_call" || ev.type === "tlj_raise") {
      s.playChip(ev.type === "tlj_raise" ? 160 : 80);
    } else if (ev.type === "tlj_compare" || ev.type === "tlj_open") {
      if (ev.triggered235 && typeof s.playTractorTrump === "function") s.playTractorTrump();
      else if (typeof s.playZjhCompare === "function") s.playZjhCompare();
      else s.playAllIn();
    } else if (ev.type === "tlj_fold") {
      s.playFold();
    } else if (ev.type === "hand_ended" && prevPhase !== "ended") {
      const meWon = (payload.seats || []).some((p) => p.playerId === myPlayerId && p.winner);
      if (meWon) s.playWin();
      else s.playLose();
    }
  }
  const nowMyTurn = Boolean(payload.legalActions && payload.legalActions.isMyTurn);
  if (nowMyTurn && !prevMyTurn && payload.phase !== "ended") {
    s.playTurnNotify();
  }
}

function ensureLanTrcView() {
  if (lanTrcView) return lanTrcView;
  lanTrcView = new TractorView({
    tableEl: el.lanTrcStage,
    controlsEl: el.lanTrcControls,
    onAction: (action, payload) => {
      if (!client || !client.isOpen()) return;
      client.send("player_action", { action, ...(payload || {}) });
    },
    onNextHand: () => {
      if (client && client.isOpen()) client.send("next_hand", {});
    },
    onRebuy: () => {
      if (client && client.isOpen()) client.send("rebuy", {});
    },
    onToggleLobby: () => {
      if (room && el.lobbyOverlay) el.lobbyOverlay.classList.toggle("hidden");
    },
    onReturnLobby: handleReturnToLobby,
    isLan: true,
    isHostFn: (st) =>
      Boolean((st && st.hostId === myPlayerId) || (room && room.hostId === myPlayerId)),
    getServerNow: () => (client ? client.getServerNow() : Date.now()),
  });
  return lanTrcView;
}

function playLanZjhSfx(payload, prevPhase, prevHandNo, prevMyTurn) {
  const s = sound();
  if (!s || !payload) return;
  const ev = payload.lastEvent;
  if (ev) {
    if (ev.type === "hand_started" && payload.handNo !== prevHandNo) {
      s.playShuffle();
    } else if (ev.type === "zjh_look") {
      s.playCardFlip();
    } else if (ev.type === "zjh_call" || ev.type === "zjh_raise") {
      s.playChip(ev.type === "zjh_raise" ? 160 : 80);
    } else if (ev.type === "zjh_compare") {
      if (typeof s.playZjhCompare === "function") s.playZjhCompare();
      else s.playAllIn();
    } else if (ev.type === "zjh_fold") {
      s.playFold();
    } else if (ev.type === "hand_ended" && prevPhase !== "ended") {
      const meWon = (payload.seats || []).some((p) => p.playerId === myPlayerId && p.winner);
      if (meWon) s.playWin();
      else s.playLose();
    }
  }
  const nowMyTurn = Boolean(payload.legalActions && payload.legalActions.isMyTurn);
  if (nowMyTurn && !prevMyTurn && payload.phase !== "ended") {
    s.playTurnNotify();
  }
}

function playLanTractorSfx(payload, prevPhase, prevHandNo, prevMyTurn) {
  const s = sound();
  if (!s || !payload) return;
  const ev = payload.lastEvent;
  if (ev) {
    if (ev.type === "hand_started" && payload.handNo !== prevHandNo) {
      s.playShuffle();
    } else if (ev.type === "tractor_call_trump") {
      if (typeof s.playTractorTrump === "function") s.playTractorTrump();
      else s.playTurnNotify();
    } else if (ev.type === "tractor_bury") {
      s.playCardFlip();
    } else if (ev.type === "tractor_play") {
      if (ev.isRuff && typeof s.playTractorTrump === "function") s.playTractorTrump();
      else s.playDdzPlay(ev.playType === "tractor" ? "pair_straight" : ev.playType || "single");
    } else if (ev.type === "hand_ended" && prevPhase !== "ended") {
      const meWon = (payload.seats || []).some((p) => p.playerId === myPlayerId && p.winner);
      if (meWon) s.playDdzWin(Boolean(payload.kittyMultiplier >= 4));
      else s.playDdzLose();
    }
  }
  const nowMyTurn = Boolean(payload.legalActions && payload.legalActions.isMyTurn);
  if (nowMyTurn && !prevMyTurn && payload.phase !== "ended") {
    s.playTurnNotify();
  }
}

function renderActiveLanGame() {
  if (!active || !game) return;
  const gType = normalizeGameType(
    game.gameType || (room && room.config && room.config.gameType) || "holdem"
  );
  syncLanBgmTheme(gType);
  if (gType === "doudizhu") {
    stopTurnTimer();
    syncLanStage("doudizhu");
    el.lobbyOverlay.classList.add("hidden");
    ensureLanDdzView().render(game);
    updateTopBar();
    return;
  }
  if (gType === "niuniu") {
    stopTurnTimer();
    syncLanStage("niuniu");
    el.lobbyOverlay.classList.add("hidden");
    ensureLanNnView().render(game);
    updateTopBar();
    return;
  }
  if (gType === "zhajinhua") {
    stopTurnTimer();
    syncLanStage("zhajinhua");
    el.lobbyOverlay.classList.add("hidden");
    ensureLanZjhView().render(game);
    updateTopBar();
    return;
  }
  if (gType === "tuolaji") {
    stopTurnTimer();
    syncLanStage("tuolaji");
    el.lobbyOverlay.classList.add("hidden");
    ensureLanTljView().render(game);
    updateTopBar();
    return;
  }
  if (teamGame(gType)) {
    stopTurnTimer();
    syncLanStage(gType);
    if (!pairedView) {
      el.lobbyOverlay.classList.add("hidden");
      pairedMode = gType;
      const table = isBluff(gType) ? bluffTable : isPointsTable(gType) ? mahjongTable : gType === "bridge" ? bridgeTable : guandanTable;
      const stage = isBluff(gType) ? el.bluffStage : isPointsTable(gType) ? el.mahjongStage : gType === "bridge" ? el.bridgeStage : el.guandanStage;
      pairedView = table(stage, {
        quit: () => el.leaveBtn.click(),
        action: move => client.send("player_action", move),
        next: () => client.send("next_hand", {}),
        lobby: () => el.lobbyOverlay.classList.toggle("hidden"),
        party: () => partyPanel.show(),
        back: handleReturnToLobby,
        now: () => client.getServerNow(),
      });
    }
    pairedView.render(game);
    updateTopBar();
    return;
  }
  if (gType === "tractor") {
    stopTurnTimer();
    syncLanStage("tractor");
    el.lobbyOverlay.classList.add("hidden");
    ensureLanTrcView().render(game);
    updateTopBar();
    return;
  }
  syncLanStage("holdem");
  renderGame();
}

/* =========================================================
   WebSocket 事件绑定
   ========================================================= */
function bindClientEvents() {
  client.on("status", ({ state, attempt, delayMs, exhausted }) => {
    if (state === "connected") {
      updateConnPill("connected", "已连接");
    } else if (state === "connecting") {
      updateConnPill("connecting", "连接中…");
    } else if (state === "reconnecting") {
      const sec = delayMs ? Math.round(delayMs / 1000) : 1;
      updateConnPill("reconnecting", `断线重连中 (#${attempt || 1} · ${sec}s)…`);
    } else {
      updateConnPill("error", exhausted ? "重连失败，请检查网络" : "连接已断开");
    }
  });

  client.on("connected", (payload) => {
    const phoneHost = String(payload?.serverVersion || "").endsWith("-android");
    client.phoneHost = phoneHost;
    if (roomOrigin(client.url) === roomOrigin()) advertiseParty(payload);
    const supported=payload?.teamGames || (phoneHost ? [] : ["guandan"]);
    for (const btn of document.querySelectorAll(".lan-game-opt[data-game]")) {
      if (!teamGame(btn.dataset.game)) continue;
      btn.disabled = !supported.includes(btn.dataset.game);
      btn.querySelector("small").textContent = btn.disabled ? "请更新房主" : isPointsTable(btn.dataset.game) ? pointRules[btn.dataset.game].seats+" 人 · 积分" : btn.dataset.game==="bridge"?"定约 · 计墩":"对家 · 升级";
    }
    if (teamGame(selectedCreateGame) && !supported.includes(selectedCreateGame)) {
      syncCreateFormForGame("holdem");
      toast("当前房主版本较旧，请更新房主再开桌");
    }
    const reqCode = Boolean(payload && payload.requiresAccessCode);
    if (ProfileClient.isTrustedCloudTarget(client.url)) ProfileClient.requiresAccessCode = reqCode;
    if (roomOrigin(client.url) === roomOrigin()) {
      hostNeedsCode = reqCode;
      syncCodeField();
    }
    const trustedTok = ProfileClient.getTokenForTarget(client.url);
    if (trustedTok) {
      try {
        client.send("auth_profile", {
          authToken: trustedTok,
          accessCode: roomCodeFor(client.url),
        });
      } catch {}
    }
  });

  client.on("wallet_mode_changed", (payload) => {
    const mode = payload && payload.walletMode === "real" ? "💰 金币房（计云端现金）" : "🎲 娱乐房（不计云金币）";
    toast(`房间结算模式已切换为：${mode}，请重新点击准备确认`, 4000);
  });

  client.on("interaction_fx", (payload) => {
    showInteractionFx(payload);
  });

  client.on("profile_update", (payload) => {
    if (ProfileClient.isTrustedCloudTarget(client.url) && payload?.profile) {
      ProfileClient.applyServerProfilePush(payload.profile, payload);
      updateTopBar();
    }
  });

  client.on("achievement_unlocked", (payload) => {
    if (!ProfileClient.isTrustedCloudTarget(client.url)) return;
    if (payload && Array.isArray(payload.achievements)) {
      ProfileClient.notifyUnlockedAchievements(payload.achievements);
    }
    if (payload && payload.profile) {
      ProfileClient.applyServerProfilePush(payload.profile, {});
    }
  });

  // 底层 WS 自动退避重连成功后：若曾有活跃会话则自动静默补发 join_room 无缝回到牌桌
  client.on("reconnected_socket", () => {
    const saved = savedForHost(client.url);
    if (saved && saved.roomCode && saved.reconnectToken && (room || active)) {
      try {
        client.send("join_room", {
          roomCode: saved.roomCode,
          partyId: saved.partyId,
          reconnectToken: saved.reconnectToken,
          nickname: (el.nicknameInput && el.nicknameInput.value.trim()) || saved.nickname,
          avatar: selectedAvatar,
          authToken: ProfileClient.getTokenForTarget(client.url),
          accessCode: roomCodeFor(client.url),
        });
        toast("网络已恢复，正在自动重连回原座位…", 2600);
      } catch {
        // 忽略发送瞬间状态波动
      }
    } else if (active && !room) {
      refreshRoomList(true);
    }
  });

  client.on("room_list", (payload) => {
    if (roomOrigin(client.url) !== roomOrigin()) return;
    roomListItems = Array.isArray(payload && payload.rooms) ? payload.rooms : [];
    roomListLoading = false;
    renderRoomList();
  });

  client.on("room_joined", (payload) => {
    myPlayerId = payload.playerId;
    mySeatIndex = payload.seatIndex;
    room = payload.room;
    if (room.status !== "playing") {
      game = null;
      el.seatsLayer.innerHTML = "";
      el.playerSeat.innerHTML = "";
      el.boardCards.innerHTML = "";
      el.boardCards.dataset.cardsKey = "";
    }
    LanNetUtil.saveSession({
      roomCode: payload.roomCode,
      reconnectToken: payload.reconnectToken,
      partyId: room.party?.id,
      serverUrl: client.url,
      nickname: el.nicknameInput.value.trim(),
    });
    toast(
      payload.reconnected
        ? `已重连回房间 ${payload.roomCode}（座位 ${payload.seatIndex + 1}）`
        : `已进入房间 ${payload.roomCode}`
    );
    sound() && sound().playChip(140);
    renderLobby();
  });

  client.on("room_state", (payload) => {
    // Only room_joined establishes membership. Do not reopen a table after a
    // confirmed exit if peers' earlier broadcasts are still in flight.
    if (!room || payload.room?.roomCode !== room.roomCode) return;
    // Phone sockets and turn timers can finish sending snapshots in a different order.
    if (room.party?.id !== payload.room.party?.id ||
        (room.party?.revision && payload.room.party.revision <= room.party.revision)) return;
    const wasPlaying = Boolean(room && room.status === "playing");
    const prevGameType = room && room.config ? room.config.gameType : null;
    const previousHistory = room.party?.history.length;
    room = payload.room;
    mySeatIndex = room.seats.find(s => s.playerId === myPlayerId)?.seatIndex ?? mySeatIndex;
    if (room && room.status === "lobby") {
      if (wasPlaying && room.party) destroyAltViews();
      game = null;
      stopTurnTimer();
      syncLanStage("lobby");
      if (wasPlaying) {
        const reason = previousHistory < room.party?.history.length && room.party.history.at(-1)?.reason;
        toast(reason ? reason + "，本局作废。请重新准备。" : "已返回房间大厅，房主可切换玩法", 3200);
      } else if (
        prevGameType &&
        room.config &&
        room.config.gameType &&
        prevGameType !== room.config.gameType
      ) {
        const nextMeta = getGameMeta(room.config.gameType);
        toast(`房主已将本房玩法切换为：${nextMeta.icon} ${nextMeta.name}`, 2400);
      }
    }
    renderLobby();
  });

  client.on("party_ended", (payload) => {
    if (room?.party?.id !== payload.id) return;
    partyPanel.finish(payload);
    clearMembership();
    if (payload.history.length) partyPanel.show();
    toast(payload.reason || "聚会已结束");
  });

  client.on("game_state", (payload) => {
    if (!room || (payload.roomCode && payload.roomCode !== room.roomCode)) return;
    if (payload.partyId && (room.party?.id !== payload.partyId || room.party.key !== payload.partyKey)) return;
    const prevPhase = game ? game.phase : null;
    const prevHandNo = game ? game.handNo : 0;
    const prevMyTurn = Boolean(game && game.legalActions && game.legalActions.isMyTurn);
    game = payload;
    if (room) room.status = "playing";

    const gType = normalizeGameType(
      payload.gameType || (room && room.config && room.config.gameType) || "holdem"
    );
    syncLanBgmTheme(gType);

    if (gType === "doudizhu") {
      playLanDdzSfx(payload, prevPhase, prevHandNo, prevMyTurn);
      renderActiveLanGame();
      return;
    }

    if (gType === "niuniu") {
      playLanNiuNiuSfx(payload, prevPhase, prevHandNo, prevMyTurn);
      renderActiveLanGame();
      return;
    }

    if (gType === "zhajinhua") {
      playLanZjhSfx(payload, prevPhase, prevHandNo, prevMyTurn);
      renderActiveLanGame();
      return;
    }

    if (gType === "tuolaji") {
      playLanTljSfx(payload, prevPhase, prevHandNo, prevMyTurn);
      renderActiveLanGame();
      return;
    }

    if (teamGame(gType)) {
      renderActiveLanGame();
      return;
    }
    if (gType === "tractor") {
      playLanTractorSfx(payload, prevPhase, prevHandNo, prevMyTurn);
      renderActiveLanGame();
      return;
    }

    if (payload.handNo !== prevHandNo) {
      showdownDismissedHand = -1;
    }

    if (payload.lastEvent) {
      const evtType = payload.lastEvent.type;
      const evtAct = String(payload.lastEvent.action || "").toLowerCase();
      if (evtType === "hand_started" && payload.handNo !== prevHandNo) {
        sound() && sound().playShuffle();
      } else if (evtType === "player_action" || evtType === "timeout_action" || evtType === "auto_acted") {
        if (evtAct === "fold") sound() && sound().playFold();
        else if (evtAct === "check") sound() && sound().playCheck();
        else if (evtAct === "allin") sound() && sound().playAllIn();
        else sound() && sound().playChip(90);
      } else if (evtType === "hand_ended" && prevPhase !== "ended") {
        const meWon = (payload.lastEvent.winners || []).some((w) => w.playerId === myPlayerId);
        sound() && (meWon ? sound().playWin() : sound().playLose());
      }
    }

    const nowMyTurn = Boolean(payload.legalActions && payload.legalActions.isMyTurn);
    if (nowMyTurn && !prevMyTurn && payload.phase !== "ended") {
      sound() && sound().playTurnNotify();
    }
    renderActiveLanGame();
  });

  client.on("emote", (payload) => {
    showEmoteBubble(payload);
  });

  client.on("error", (payload) => {
    const code = payload && payload.code;
    if (code === "PARTY_EXPIRED" || (code === "ROOM_NOT_FOUND" && room?.party)) {
      clearMembership();
    } else if (code === "ROOM_NOT_FOUND" && !room) {
      // 历史重连凭证对应的房间已解散，清理本地凭证
      const saved = LanNetUtil.loadSession();
      if (saved && saved.roomCode) {
        LanNetUtil.saveSession(null);
        renderLobby();
      }
    }
    if (code === "ACCESS_CODE_REQUIRED" && el.accessCodeRow) {
      hostNeedsCode = true;
      el.accessCodeRow.classList.remove("hidden");
    }
    toast((payload && payload.message) || "操作失败", 3500);
  });
}

/* =========================================================
   DOM 事件绑定
   ========================================================= */
function clearMembership() {
  room = null;
  game = null;
  stopTurnTimer();
  clearAllEmotes();
  destroyAltViews();
  el.seatsLayer.innerHTML = "";
  el.playerSeat.innerHTML = "";
  el.boardCards.innerHTML = "";
  el.boardCards.dataset.cardsKey = "";
  LanNetUtil.saveSession(null);
  renderLobby();
  refreshRoomList(true);
}

function bindDomEvents() {
  document.getElementById("party-create").onchange = syncPartyChoice;
  el.giftButton.onclick = openGifts;
  el.giftDialog.querySelector(".gift-cancel").onclick = () => el.giftDialog.close();
  el.giftDialog.addEventListener("close", () => {
    if (el.giftDialog.open) return;
    el.giftDialog.querySelector(".gift-send").onclick = null;
    el.giftDialog.querySelector(".gift-list").replaceChildren();
  });
  if (el.createGamePicker) {
    el.createGamePicker.addEventListener("click", (evt) => {
      const btn = evt.target && evt.target.closest && evt.target.closest(".lan-game-opt[data-game]");
      if (!btn) return;
      sound() && sound().playClick();
      syncCreateFormForGame(btn.dataset.game);
    });
  }

  if (el.cfgGamePicker) {
    el.cfgGamePicker.addEventListener("click", (evt) => {
      const btn = evt.target && evt.target.closest && evt.target.closest(".lan-game-opt[data-game]");
      if (!btn || !room || room.hostId !== myPlayerId) return;
      const targetGame = normalizeGameType(btn.dataset.game);
      if (room.config && room.config.gameType === targetGame) return;
      sound() && sound().playClick();
      window.CasinoShell.confirmRoomChange(() => sendConfigUpdate(targetGame), getGameMeta(targetGame).name);
    });
  }

  el.createSeats.addEventListener("change", () => {
    syncAiCountOptions(el.createAiCount, el.createSeats.value, el.createAiCount.value);
  });
  el.createAiToggle.addEventListener("change", () => {
    el.createAiCount.disabled = !el.createAiToggle.checked;
    if (el.createAiToggle.checked && Number(el.createAiCount.value) === 0) {
      el.createAiCount.value = "1";
    }
  });

  el.createBtn.addEventListener("click", handleCreateRoom);
  el.joinBtn.addEventListener("click", () => handleJoinRoom(false));
  el.reconnectBtn.addEventListener("click", () => handleJoinRoom(true));

  if (el.roomsRefreshBtn) {
    el.roomsRefreshBtn.addEventListener("click", () => refreshRoomList(false));
  }

  el.cfgSeats.addEventListener("change", () => sendConfigUpdate());
  if (el.cfgDdzMode) el.cfgDdzMode.addEventListener("change", () => sendConfigUpdate());
  if (el.cfgTuolajiMode) el.cfgTuolajiMode.addEventListener("change", () => sendConfigUpdate());
  el.cfgAiToggle.addEventListener("change", () => sendConfigUpdate());
  el.cfgAiCount.addEventListener("change", () => sendConfigUpdate());
  el.cfgApplyBtn.addEventListener("click", () => {
    sendConfigUpdate();
    toast("已更新房间玩法配置");
  });

  el.readyBtn.addEventListener("click", () => {
    if (!client || !client.isOpen()) return;
    client.send("toggle_ready", {});
  });

  el.startBtn.addEventListener("click", () => {
    if (!client || !client.isOpen()) return;
    client.send("start_game", {});
  });

  el.leaveBtn.addEventListener("click", () => window.CasinoShell.confirmExitRoom(() => {
    if (room?.party && !client?.isOpen()) {
      toast("网络中断，尚未退出。可暂离并在 3 分钟内重连。");
      return;
    }
    if (client && client.isOpen()) {
      client.send("leave_room", {});
    }
    clearMembership();
  }));

  el.copyLinkBtn.addEventListener("click", async () => {
    if (!room) return;
    let base = roomOrigin(client.url);
    if (room.party && window.AndroidLanBridge?.isEmbeddedHostRunning?.() &&
        /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(base)) {
      const ip = window.AndroidLanBridge.getLocalIp();
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) base = base.replace("127.0.0.1", ip);
    }
    const shareUrl = base && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/i.test(base)
      ? `${base}/?mode=lan&room=${room.roomCode}`
      : `房间号: ${room.roomCode}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast(`已复制邀请链接：${shareUrl}`);
    } catch {
      toast(`邀请地址：${shareUrl}`, 4500);
    }
  });

  el.foldBtn.addEventListener("click", () => client.send("player_action", { action: "fold" }));
  el.callBtn.addEventListener("click", () => {
    if (!game || !game.legalActions) return;
    client.send("player_action", { action: game.legalActions.canCheck ? "check" : "call" });
  });
  el.raiseBtn.addEventListener("click", openRaisePanel);
  el.allinBtn.addEventListener("click", () => client.send("player_action", { action: "allin" }));
  el.nextBtn.addEventListener("click", () => client.send("next_hand", {}));
  el.rebuyBtn.addEventListener("click", () => client.send("rebuy", {}));

  el.lobbyToggleBtn.addEventListener("click", () => {
    if (!room) return;
    el.lobbyOverlay.classList.toggle("hidden");
  });

  if (el.switchGameBtn) {
    el.switchGameBtn.addEventListener("click", handleReturnToLobby);
  }

  if (el.showdownBanner) {
    el.showdownBanner.addEventListener("click", () => {
      if (game) showdownDismissedHand = game.handNo;
      el.showdownBanner.classList.add("hidden");
    });
  }

  el.raiseSlider.addEventListener("input", () => {
    el.raiseValue.textContent = formatMoney(el.raiseSlider.value);
  });
  el.raiseQuick.addEventListener("click", (evt) => {
    const btn = evt.target.closest("button[data-frac]");
    if (!btn || !game || !game.legalActions || !game.legalActions.canRaise) return;
    const { minRaiseTo, maxRaiseTo } = game.legalActions;
    const frac = btn.dataset.frac;
    let target = minRaiseTo;
    if (frac === "allin") target = maxRaiseTo;
    else {
      const calc = Math.round((game.currentBet + game.pot * Number(frac)) / 10) * 10;
      target = Math.max(minRaiseTo, Math.min(maxRaiseTo, calc));
    }
    el.raiseSlider.value = String(target);
    el.raiseValue.textContent = formatMoney(target);
  });
  el.raiseCancel.addEventListener("click", () => el.raisePanel.classList.add("hidden"));
  el.raiseConfirm.addEventListener("click", () => {
    const target = Number(el.raiseSlider.value);
    el.raisePanel.classList.add("hidden");
    client.send("player_action", { action: "raise", raiseTo: target });
  });

  // 屏幕旋转或窗口缩放时实时重排 2~8 人动态椭圆坐标，防止横竖屏切换后错位
  const handleViewportChange = () => {
    if (active && room && room.status === "playing" && game) {
      const gType = normalizeGameType(
        game.gameType || (room.config && room.config.gameType) || "holdem"
      );
      if (gType === "holdem") {
        renderGame();
      }
    }
  };
  window.addEventListener("resize", handleViewportChange, { passive: true });
  window.addEventListener("orientationchange", () => setTimeout(handleViewportChange, 220), {
    passive: true,
  });
}

/* =========================================================
   生命周期接口
   ========================================================= */
function init() {
  active = true;
  if (!initialized) {
    cacheEls();
    groupCatalog(el.createGamePicker);
    groupCatalog(el.cfgGamePicker);
    client = new LanWsClient({ autoReconnect: true, retryInitial: Boolean(window.AndroidLanBridge) });
    partyPanel = installPartyPanel(client, () => roomOrigin() + "/" + (ProfileClient.getProfile()?.username || ""), toast);
    bindClientEvents();
    bindDomEvents();
    renderAvatars();
    renderEmoteBar();
    syncCreateFormForGame("holdem");
    syncAiCountOptions(el.createAiCount, el.createSeats.value, 2);
    el.createAiCount.disabled = !el.createAiToggle.checked;

    const bridgeUrl =
      window.AndroidLanBridge && typeof window.AndroidLanBridge.getDefaultServerUrl === "function"
        ? window.AndroidLanBridge.getDefaultServerUrl()
        : "";
    const saved = LanNetUtil.loadSession();
    el.serverUrlInput.value =
      bridgeUrl || (saved && saved.serverUrl) || LanNetUtil.normalizeWsUrl("");
    if (saved && saved.nickname) {
      el.nicknameInput.value = saved.nickname;
    }

    if (window.location.protocol === "file:" && !window.AndroidLanBridge && el.serverHint) {
      el.serverHint.textContent =
        "提示：你正以本地文件打开，联机前请在项目目录运行 npm start 后访问 http://127.0.0.1:3000，或在上方输入手机房主显示的 IP（如 192.168.x.x:3000）。";
      el.serverHint.classList.remove("hidden");
    }

    syncCodeField();
    el.serverUrlInput.addEventListener("input", () => {
      advertiseParty(null);
      if (window.AndroidLanBridge && !room && client.url !== LanNetUtil.normalizeWsUrl(el.serverUrlInput.value)) {
        client.disconnect();
        updateConnPill("idle", "确认地址后连接");
      }
      syncCodeField();
    });
    el.serverUrlInput.addEventListener("change", () => {
      if (window.AndroidLanBridge) el.serverUrlInput.value = LanNetUtil.normalizeWsUrl(el.serverUrlInput.value);
      syncCodeField();
      renderLobby();
      refreshRoomList(!window.AndroidLanBridge);
    });
    ProfileClient.onChange(() => {
      syncCodeField();
      const p = ProfileClient.getProfile();
      if (p && el.nicknameInput && !room) {
        el.nicknameInput.value = p.nickname;
        selectedAvatar = p.avatar || selectedAvatar;
        renderAvatars();
      }
      if (client && client.isOpen()) {
        const trustedTok = ProfileClient.getTokenForTarget(client.url);
        if (trustedTok) {
          try {
            client.send("auth_profile", {
              authToken: trustedTok,
              accessCode: roomCodeFor(client.url),
            });
          } catch {}
        }
      }
    });

    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get("room");
    if (roomParam) {
      el.joinCodeInput.value = roomParam.trim().toUpperCase().slice(0, 4);
    }
    initialized = true;
  }

  if (room && room.status === "playing" && game) {
    renderActiveLanGame();
  } else {
    renderLobby();
    refreshRoomList(!window.AndroidLanBridge);
  }
  updateTopBar();
}

function destroy() {
  active = false;
  el.giftButton.classList.add("hidden");
  if (el.giftDialog.open) el.giftDialog.close();
  partyPanel.sync(null);
  if (room?.party || (teamGame(room?.config?.gameType) && room.config.walletMode !== "real" && game)) {
    // Disconnect without leave_room. The server retains this seat for resuming.
    client?.disconnect();
    room = null;
    game = null;
    destroyAltViews();
  } else if (window.AndroidLanBridge && !room) client?.disconnect();
  stopTurnTimer();
  stopRoomListPolling();
  const appRoot = document.querySelector(".casino-app");
  if (appRoot) appRoot.classList.remove("is-lan-ddz-stage", "in-lobby", "is-lan-guandan");
  ProfileClient.setActiveTavernFelt("");
  if (el.raisePanel) el.raisePanel.classList.add("hidden");
  if (el.lanDdzControls) el.lanDdzControls.classList.add("hidden");
  if (el.lanNnControls) el.lanNnControls.classList.add("hidden");
  if (el.lanZjhControls) el.lanZjhControls.classList.add("hidden");
  if (el.lanTljControls) el.lanTljControls.classList.add("hidden");
  if (el.lanTrcControls) el.lanTrcControls.classList.add("hidden");
}

function reset() {
  if (room && game && game.phase === "ended") {
    client.send("rebuy", {});
  } else {
    toast("联机模式下请在大厅修改筹码或在局间点击「补码」");
  }
}

function syncFromWallet() {
  updateTopBar();
}

export const LanHoldemGame = { init, destroy, reset, syncFromWallet,
  tutorialMode: () => room?.config?.gameType || selectedCreateGame,
  localPartyCode: port => room?.party && client?.isOpen() &&
    roomOrigin(client.url) === "http://127.0.0.1:" + port ? room.roomCode : "",
  party: () => room?.party, inRoom: () => !!room, roomId: () => room?.party?.key || room?.roomCode };
export default LanHoldemGame;
