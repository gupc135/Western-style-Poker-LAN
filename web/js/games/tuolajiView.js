import { restoreEngine } from "../shared/engineResume.js";
/**
 * 拖拉机（炸金花变体 · 梦幻赖子 / 标准3张）牌桌视图（单机 + 局域网联机共用渲染器 · v2.3）
 *
 * 导出：
 * - TuolajiView：可挂载视图类，2~8人椭圆桌 + 梦幻赖子 2+1 发光虚牌 + 25可杀豹子徽章 + 庄家点选开牌 + 对决横幅
 * - OfflineTuolajiGame：实现 { init, destroy, reset } 外壳接口的单机拖拉机控制器（默认梦幻赖子 5 人桌）
 */

import { OfflineTuolajiEngine } from "./tuolajiCore.js";

const TLJ_DESKTOP_LAYOUTS = {
  1: [{ x: 50, y: 19 }],
  2: [
    { x: 24, y: 24 },
    { x: 76, y: 24 },
  ],
  3: [
    { x: 14, y: 44 },
    { x: 50, y: 17 },
    { x: 86, y: 44 },
  ],
  4: [
    { x: 13, y: 50 },
    { x: 28, y: 19 },
    { x: 72, y: 19 },
    { x: 87, y: 50 },
  ],
  5: [
    { x: 12, y: 52 },
    { x: 22, y: 20 },
    { x: 50, y: 15 },
    { x: 78, y: 20 },
    { x: 88, y: 52 },
  ],
  6: [
    { x: 11, y: 56 },
    { x: 15, y: 25 },
    { x: 37, y: 15 },
    { x: 63, y: 15 },
    { x: 85, y: 25 },
    { x: 89, y: 56 },
  ],
  7: [
    { x: 11, y: 57 },
    { x: 13, y: 27 },
    { x: 31, y: 15 },
    { x: 50, y: 14 },
    { x: 69, y: 15 },
    { x: 87, y: 27 },
    { x: 89, y: 57 },
  ],
};

const TLJ_PORTRAIT_LAYOUTS = {
  1: [{ x: 50, y: 20 }],
  2: [
    { x: 26, y: 22 },
    { x: 74, y: 22 },
  ],
  3: [
    { x: 20, y: 43 },
    { x: 50, y: 18 },
    { x: 80, y: 43 },
  ],
  4: [
    { x: 20, y: 45 },
    { x: 27, y: 21 },
    { x: 73, y: 21 },
    { x: 80, y: 45 },
  ],
  5: [
    { x: 18, y: 55 },
    { x: 20, y: 30 },
    { x: 50, y: 16 },
    { x: 80, y: 30 },
    { x: 82, y: 55 },
  ],
  6: [
    { x: 18, y: 56 },
    { x: 19, y: 32 },
    { x: 35, y: 16 },
    { x: 65, y: 16 },
    { x: 81, y: 32 },
    { x: 82, y: 56 },
  ],
  7: [
    { x: 17, y: 57 },
    { x: 18, y: 34 },
    { x: 30, y: 16 },
    { x: 50, y: 15 },
    { x: 70, y: 16 },
    { x: 82, y: 34 },
    { x: 83, y: 57 },
  ],
};

const TLJ_LANDSCAPE_LAYOUTS = {
  1: [{ x: 50, y: 20 }],
  2: [
    { x: 26, y: 22 },
    { x: 74, y: 22 },
  ],
  3: [
    { x: 12, y: 48 },
    { x: 50, y: 18 },
    { x: 88, y: 48 },
  ],
  4: [
    { x: 11, y: 50 },
    { x: 28, y: 19 },
    { x: 72, y: 19 },
    { x: 89, y: 50 },
  ],
  5: [
    { x: 11, y: 53 },
    { x: 22, y: 20 },
    { x: 50, y: 16 },
    { x: 78, y: 20 },
    { x: 89, y: 53 },
  ],
  6: [
    { x: 10, y: 57 },
    { x: 14, y: 24 },
    { x: 37, y: 16 },
    { x: 63, y: 16 },
    { x: 86, y: 24 },
    { x: 90, y: 57 },
  ],
  7: [
    { x: 10, y: 58 },
    { x: 12, y: 25 },
    { x: 31, y: 16 },
    { x: 50, y: 15 },
    { x: 69, y: 16 },
    { x: 88, y: 25 },
    { x: 90, y: 58 },
  ],
};

function getViewportMode() {
  if (typeof window === "undefined") return "desktop";
  const w = window.innerWidth || 1024;
  const h = window.innerHeight || 768;
  if (w > h && h <= 540 && w <= 1024) return "landscape";
  if (w <= 640 && h >= w) return "portrait";
  return "desktop";
}

function getLayoutForOpponents(count) {
  const mode = getViewportMode();
  const map =
    mode === "portrait"
      ? TLJ_PORTRAIT_LAYOUTS
      : mode === "landscape"
        ? TLJ_LANDSCAPE_LAYOUTS
        : TLJ_DESKTOP_LAYOUTS;
  return map[count] || map[7];
}

function formatMoney(n) {
  return "$" + Math.max(0, Math.round(Number(n) || 0)).toLocaleString("en-US");
}

function getSound() {
  return typeof window !== "undefined" ? window.CasinoSound : null;
}

function showToast(msg, duration = 2600) {
  if (
    typeof window !== "undefined" &&
    window.CasinoShell &&
    typeof window.CasinoShell.toast === "function"
  ) {
    window.CasinoShell.toast(msg, duration);
  }
}

function isSeatFolded(seat) {
  return Boolean(seat && (seat.folded || seat.status === "folded"));
}

function isSeatEliminated(seat) {
  return Boolean(seat && (seat.eliminated || seat.status === "eliminated"));
}

function isSeatActive(seat) {
  return Boolean(
    seat &&
      !seat.sittingOut &&
      !seat.folded &&
      !seat.eliminated &&
      seat.status !== "folded" &&
      seat.status !== "eliminated"
  );
}

function normalizeRaiseOptions(rawOpts) {
  if (!Array.isArray(rawOpts)) return [];
  return rawOpts
    .map((o) => (typeof o === "number" ? o : o && typeof o === "object" ? Number(o.stake) : NaN))
    .filter((n) => Number.isFinite(n) && n > 0);
}

function normalizeTargetSeats(rawTargets, seats) {
  if (!Array.isArray(rawTargets)) return [];
  const all = Array.isArray(seats) ? seats : [];
  return rawTargets
    .map((t) => {
      if (t && typeof t === "object") return t;
      const idx = Number(t);
      const found = all.find((s) => s.seatIndex === idx);
      return found
        ? { seatIndex: found.seatIndex, playerId: found.playerId, nickname: found.nickname, avatar: found.avatar }
        : { seatIndex: idx, nickname: `座位 ${idx + 1}`, avatar: "🎴" };
    })
    .filter((t) => Number.isFinite(Number(t.seatIndex)));
}

function isNativeWildTljCard(card) {
  if (!card) return false;
  return Boolean(
    card.isNativeWild ||
      card.id === "BIG_JOKER" ||
      card.id === "SMALL_JOKER" ||
      card.id === "WHITE_CARD" ||
      card.suit === "JOKER" ||
      card.suit === "WILD"
  );
}

function createTljCardEl(card, sizeClass = "") {
  const el = document.createElement("div");
  if (!card || card.hidden || (!card.label && !card.rank)) {
    el.className = `zh-card is-back${sizeClass ? " " + sizeClass : ""}`;
    const inner = document.createElement("div");
    inner.className = "zh-card-back-inner";
    inner.textContent = "拖";
    el.appendChild(inner);
    return el;
  }

  const label = String(card.label ?? card.rank ?? "");
  const suit = String(card.suit ?? "");
  const isCompact = sizeClass.includes("size-xs");

  if (isNativeWildTljCard(card)) {
    const isBigJoker = card.id === "BIG_JOKER" || card.value === 17 || label === "大王";
    const isSmallJoker = card.id === "SMALL_JOKER" || card.value === 16 || label === "小王";
    const classes = ["zh-card", "tlj-native-wild"];
    if (sizeClass) classes.push(sizeClass);
    if (isBigJoker) classes.push("joker-big", "red");
    else if (isSmallJoker) classes.push("joker-small");
    else classes.push("tlj-white-card");
    el.className = classes.join(" ");

    const corner = document.createElement("div");
    corner.className = "zh-card-corner";
    const jLbl = document.createElement("span");
    jLbl.className = "zh-card-joker-label";
    jLbl.textContent = isBigJoker ? "大王" : isSmallJoker ? "小王" : "白牌";
    corner.appendChild(jLbl);

    const center = document.createElement("div");
    center.className = "zh-card-center";
    center.textContent = isBigJoker ? "👑" : isSmallJoker ? "🃏" : "✨";

    const tag = document.createElement("div");
    tag.className = "tlj-wild-tag";
    tag.textContent = isCompact ? "赖" : "赖";

    el.append(corner, center, tag);
    return el;
  }

  const isRed = card.color === "red" || suit === "♥" || suit === "♦";
  el.className = `zh-card${sizeClass ? " " + sizeClass : ""}${isRed ? " red" : ""}`;

  const corner = document.createElement("div");
  corner.className = "zh-card-corner";
  const rEl = document.createElement("span");
  rEl.className = "zh-card-rank";
  rEl.textContent = label;
  const sEl = document.createElement("span");
  sEl.className = "zh-card-suit";
  sEl.textContent = suit;
  corner.append(rEl, sEl);

  const center = document.createElement("div");
  center.className = "zh-card-center";
  center.textContent = suit;

  el.append(corner, center);
  return el;
}

function createWildCardEl(wildCard, visible, sizeClass = "") {
  const el = document.createElement("div");
  const isCompact = sizeClass.includes("size-xs");
  if (!visible || !wildCard || wildCard.hidden || (!wildCard.label && !wildCard.rank)) {
    el.className = `zh-card is-back tlj-wild-card${sizeClass ? " " + sizeClass : ""}`;
    const inner = document.createElement("div");
    inner.className = "zh-card-back-inner";
    inner.textContent = "赖";
    el.appendChild(inner);
    return el;
  }

  const label = String(wildCard.label ?? wildCard.rank ?? "");
  const suit = String(wildCard.suit ?? "");
  const isRed = wildCard.color === "red" || suit === "♥" || suit === "♦";
  el.className = `zh-card tlj-wild-card${sizeClass ? " " + sizeClass : ""}${isRed ? " red" : ""}`;

  const tag = document.createElement("div");
  tag.className = "tlj-wild-tag";
  tag.textContent = isCompact ? "赖" : "✨赖";

  const corner = document.createElement("div");
  corner.className = "zh-card-corner";
  const rEl = document.createElement("span");
  rEl.className = "zh-card-rank";
  rEl.textContent = label;
  const sEl = document.createElement("span");
  sEl.className = "zh-card-suit";
  sEl.textContent = suit;
  corner.append(rEl, sEl);

  const center = document.createElement("div");
  center.className = "zh-card-center";
  center.textContent = suit;

  el.append(corner, center, tag);
  return el;
}

function isSeatCardsVisible(seat, state, isMe) {
  if (state.tuolajiMode === "dream") {
    return Boolean(state.revealAll || isMe || seat.revealed || seat.defeated);
  }
  return Boolean(state.revealAll || (isMe && seat.hasLooked));
}

function buildHandBadge(seat) {
  const rank = Number(seat.handRank) || 0;
  const name = seat.handName || "";
  if (!name) return null;
  const badge = document.createElement("span");
  let cls = "tier-low";
  if (rank >= 5) cls = "tier-special";
  else if (rank >= 4) cls = "tier-niu";
  else if (rank >= 2) cls = "tier-mid";
  else if (seat.is235) cls = "tier-special";
  else if (rank <= 0) cls = "tier-none";
  badge.className = `nn-bull-badge tlj-hand-badge ${cls}`;
  badge.textContent = rank === 5 ? `👑 ${name}` : seat.is235 ? `⚡ ${name}` : name;
  return badge;
}

function getSeatStatusLabel(seat, state) {
  if (state.tuolajiMode === "dream") {
    if (seat.isBanker) {
      return state.phase === "opening" ? { text: "庄家·开牌", cls: "" } : { text: "庄家", cls: "" };
    }
    if (seat.defeated) return { text: "已出局", cls: "loss" };
    if (state.phase === "betting") {
      if (seat.betMult > 0) return { text: `下注 ×${seat.betMult}`, cls: "" };
      return { text: "待下注", cls: "pass" };
    }
    if (seat.betMult > 0) return { text: `×${seat.betMult}`, cls: "" };
    return null;
  }

  if (seat.winner) return { text: "赢家", cls: "gain" };
  if (isSeatFolded(seat)) return { text: "弃牌", cls: "pass" };
  if (isSeatEliminated(seat)) return { text: "已淘汰", cls: "loss" };
  if (state.phase === "betting") {
    if (seat.hasLooked) return { text: "已看", cls: "" };
    return { text: "闷牌", cls: "pass" };
  }
  return null;
}

function formatDuelBannerText(duel, seats) {
  if (!duel) return "";
  const all = Array.isArray(seats) ? seats : [];
  const bSeatObj = all.find((s) => s.seatIndex === duel.bankerSeat);
  const tSeatObj = all.find((s) => s.seatIndex === duel.targetSeat);
  const amt = formatMoney(duel.amount || 0);
  const bName = duel.bankerNickname || (bSeatObj && bSeatObj.nickname) || "庄家";
  const tName = duel.targetNickname || (tSeatObj && tSeatObj.nickname) || "闲家";
  if (duel.isOpenAll) {
    const net = Number(duel.netDelta);
    const netVal = Number.isFinite(net) ? net : (duel.bankerWon ? (duel.amount || 0) : -(duel.amount || 0));
    const signStr = netVal >= 0 ? `+${formatMoney(netVal)}` : `-${formatMoney(Math.abs(netVal))}`;
    if (Number(duel.lostCount || 0) === 0) {
      return `⚡ ${bName}(${duel.bankerHandName}) 通开全场 ${duel.totalTargets || ""} 家全胜！${signStr}`;
    }
    return `${duel.triggered235 ? "⚡ 25反杀 · " : "⚔ "}${bName}(${duel.bankerHandName}) 通开 ${duel.totalTargets || ""} 家：胜${duel.wonCount || 0}负${duel.lostCount || 0}（${signStr}）${duel.redealt ? " · 存活方重发2张" : ""}`;
  }
  const winnerLabel = duel.bankerWon ? `${bName} 赢 ${amt}` : `${tName} 赢 ${amt}`;
  if (duel.triggered235) {
    return duel.redealt
      ? `⚡ 25 反杀豹子! · ${winnerLabel} · 双方重发 2 张`
      : `⚡ 25 反杀豹子! · ${winnerLabel}`;
  }
  if (duel.redealt) {
    return `⚔ ${bName}(${duel.bankerHandName}) vs ${tName}(${duel.targetHandName}) · ${winnerLabel} · 双方重发 2 张`;
  }
  return `⚔ ${bName}(${duel.bankerHandName}) vs ${tName}(${duel.targetHandName}) · ${winnerLabel}`;
}

export class TuolajiView {
  constructor(options = {}) {
    this.tableEl = options.tableEl;
    this.controlsEl = options.controlsEl;
    this.onAction = options.onAction || (() => {});
    this.onNextHand = options.onNextHand || (() => {});
    this.onRebuy = options.onRebuy || (() => {});
    this.onModeChange = options.onModeChange || null;
    this.onSeatCountChange = options.onSeatCountChange || null;
    this.onToggleLobby = options.onToggleLobby || null;
    this.onReturnLobby = options.onReturnLobby || null;
    this.isLan = Boolean(options.isLan);
    this.isHostFn = options.isHostFn || (() => true);
    this.getServerNow = options.getServerNow || (() => Date.now());

    this.state = null;
    this.subPanel = null; // null | "raise" | "compare"
    this.lastEventSig = "";
    this.fxTimer = null;
    this.countdownTimer = null;
    this._onResize = () => {
      if (this.state) this.render(this.state);
    };

    this._buildDom();
    if (typeof window !== "undefined") {
      window.addEventListener("resize", this._onResize, { passive: true });
    }
  }

  _buildDom() {
    if (!this.tableEl || !this.controlsEl) return;
    this.tableEl.innerHTML = "";
    this.controlsEl.innerHTML = "";

    const root = document.createElement("div");
    root.className = "chinese-table tlj-table";

    const topbar = document.createElement("div");
    topbar.className = "zjh-topbar nn-topbar tlj-topbar";

    const leftGroup = document.createElement("div");
    leftGroup.className = "ddz-info-left";
    const roomHandPill = document.createElement("span");
    roomHandPill.className = "ddz-pill";
    roomHandPill.textContent = "拖拉机 · 准备开局";
    const modePill = document.createElement("span");
    modePill.className = "ddz-pill tlj-mode-pill";
    modePill.textContent = "梦幻赖子";
    const stakesPill = document.createElement("span");
    stakesPill.className = "ddz-pill";
    stakesPill.textContent = "底注 $10";
    leftGroup.append(roomHandPill, modePill, stakesPill);

    const rightGroup = document.createElement("div");
    rightGroup.className = "ddz-info-right";
    const deckPill = document.createElement("span");
    deckPill.className = "ddz-pill tlj-deck-pill";
    deckPill.textContent = "余牌 55 张";
    const bankerPill = document.createElement("span");
    bankerPill.className = "ddz-pill tlj-banker-pill";
    bankerPill.textContent = "庄家 待定";
    const potPill = document.createElement("span");
    potPill.className = "ddz-pill zjh-pot-pill mult-hot hidden";
    potPill.textContent = "底池 $0";
    const timerPill = document.createElement("span");
    timerPill.className = "zh-timer-pill hidden";
    rightGroup.append(deckPill, bankerPill, potPill, timerPill);

    topbar.append(leftGroup, rightGroup);

    const seatsLayer = document.createElement("div");
    seatsLayer.className = "nn-seats-layer zjh-seats-layer tlj-seats-layer";

    const center = document.createElement("div");
    center.className = "nn-center zjh-center tlj-center";
    const fxBanner = document.createElement("div");
    fxBanner.className = "ddz-fx-banner zjh-fx-banner hidden";
    const duelBanner = document.createElement("div");
    duelBanner.className = "tlj-duel-banner hidden";
    const potDisplay = document.createElement("div");
    potDisplay.className = "zjh-pot-display hidden";
    potDisplay.textContent = "底池 $0";
    const centerBadge = document.createElement("div");
    centerBadge.className = "nn-center-badge zjh-status-msg tlj-status-msg";
    centerBadge.textContent = "点击「开始牌局」发牌";
    center.append(fxBanner, duelBanner, potDisplay, centerBadge);

    const myWrap = document.createElement("div");
    myWrap.className = "nn-my-wrap zjh-my-wrap tlj-my-wrap";
    const mySeatBox = document.createElement("div");
    mySeatBox.className = "nn-my-seat zjh-my-seat tlj-my-seat";
    myWrap.appendChild(mySeatBox);

    root.append(topbar, seatsLayer, center, myWrap);
    this.tableEl.appendChild(root);

    const ctrlRoot = document.createElement("div");
    ctrlRoot.className = "nn-controls zjh-controls tlj-controls";
    const ctrlSub = document.createElement("div");
    ctrlSub.className = "zjh-sub-picker hidden";
    const ctrlMeta = document.createElement("div");
    ctrlMeta.className = "nn-controls-meta";
    const ctrlActions = document.createElement("div");
    ctrlActions.className = "nn-controls-actions";
    const lookBtn = document.createElement("button");
    lookBtn.type = "button";
    lookBtn.className = "action-btn accent hidden";
    lookBtn.textContent = "看牌";
    lookBtn.addEventListener("click", () => this.onAction("look", {}));
    const ctrlDynActions = document.createElement("div");
    ctrlDynActions.className = "tlj-dyn-actions";
    ctrlActions.append(lookBtn, ctrlDynActions);
    ctrlRoot.append(ctrlSub, ctrlMeta, ctrlActions);
    this.controlsEl.appendChild(ctrlRoot);

    this.dom = {
      root,
      roomHandPill,
      modePill,
      stakesPill,
      deckPill,
      bankerPill,
      potPill,
      timerPill,
      seatsLayer,
      fxBanner,
      duelBanner,
      potDisplay,
      centerBadge,
      mySeatBox,
      ctrlSub,
      ctrlMeta,
      ctrlActions,
      lookBtn,
      ctrlDynActions,
    };
  }

  _showFxBanner(text, cls = "") {
    if (!this.dom || !this.dom.fxBanner) return;
    clearTimeout(this.fxTimer);
    this.dom.fxBanner.className = `ddz-fx-banner zjh-fx-banner${cls ? " " + cls : ""}`;
    this.dom.fxBanner.textContent = text;
    this.fxTimer = setTimeout(() => {
      if (this.dom && this.dom.fxBanner) {
        this.dom.fxBanner.classList.add("hidden");
      }
    }, 2600);
  }

  _renderCardsRow(container, seat, state, sizeClass, isMe) {
    const isDream = state.tuolajiMode === "dream";
    const visible = isSeatCardsVisible(seat, state, isMe);
    const rawCards = Array.isArray(seat.cards) ? seat.cards : [];

    if (isDream) {
      const realCards =
        rawCards.length >= 2
          ? rawCards.slice(0, 2)
          : [{ hidden: true }, { hidden: true }];
      realCards.forEach((c) => {
        const showCard = visible && c && !c.hidden ? c : { hidden: true };
        container.appendChild(createTljCardEl(showCard, sizeClass));
      });
      container.appendChild(
        createWildCardEl(seat.wildCard, visible, sizeClass)
      );
      return;
    }

    const cards =
      rawCards.length > 0
        ? rawCards
        : [{ hidden: true }, { hidden: true }, { hidden: true }];
    cards.forEach((c) => {
      const showCard = visible && c && !c.hidden ? c : { hidden: true };
      container.appendChild(createTljCardEl(showCard, sizeClass));
    });
  }

  _renderOpponentSeat(seat, coord, state, openableSet) {
    const box = document.createElement("div");
    const isDream = state.tuolajiMode === "dream";
    const isTopRow = Boolean(coord && coord.y <= 25);
    const isOpenable = openableSet.has(seat.seatIndex);
    const isTurn =
      (state.phase === "betting" && !isDream && state.turnSeat === seat.seatIndex) ||
      (state.phase === "opening" && isDream && seat.isBanker);
    const isOut = isDream
      ? Boolean(seat.defeated)
      : isSeatFolded(seat) || isSeatEliminated(seat);
    const visible = isSeatCardsVisible(seat, state, false);

    box.className = [
      "nn-seat",
      "zjh-seat",
      "tlj-seat",
      isTopRow ? "nn-seat-top zjh-seat-top tlj-seat-top" : "",
      isTurn ? "active is-banker" : "",
      seat.isBanker && isDream ? "is-banker" : "",
      seat.winner ? "winner" : "",
      isOut ? "is-out" : "",
      isOpenable ? "tlj-openable" : "",
      seat.connected === false ? "offline" : "",
    ]
      .filter(Boolean)
      .join(" ");

    if (coord) {
      box.style.setProperty("--nn-x", `${coord.x}%`);
      box.style.setProperty("--nn-y", `${coord.y}%`);
    }

    if (isOpenable) {
      box.title = `点击开 ${seat.nickname}`;
      box.addEventListener("click", () => {
        this.onAction("open", { targetSeat: seat.seatIndex });
      });
    }

    if (isDream && seat.isBanker) {
      const crown = document.createElement("div");
      crown.className = "nn-banker-crown";
      crown.textContent = "👑 庄家";
      box.appendChild(crown);
    } else if (isOpenable) {
      const tag = document.createElement("div");
      tag.className = "nn-banker-crown tlj-open-hint";
      tag.textContent = "⚔️ 点击开牌";
      box.appendChild(tag);
    } else if (seat.winner) {
      const crown = document.createElement("div");
      crown.className = "nn-banker-crown";
      crown.textContent = "👑 赢家";
      box.appendChild(crown);
    } else if (isTurn) {
      const tag = document.createElement("div");
      tag.className = "nn-banker-crown";
      tag.textContent = "行动中";
      box.appendChild(tag);
    }

    if (seat.bubble) {
      const bub = document.createElement("div");
      bub.className = "ddz-bubble";
      bub.textContent = seat.bubble;
      box.appendChild(bub);
    }

    const head = document.createElement("div");
    head.className = "nn-seat-head";
    const av = document.createElement("div");
    av.className = "ddz-avatar";
    av.textContent = seat.avatar || "🎴";
    const meta = document.createElement("div");
    meta.className = "ddz-opp-meta";
    const nameEl = document.createElement("div");
    nameEl.className = "ddz-name";
    nameEl.textContent = `${seat.isHost ? "👑" : ""}${seat.nickname}`;
    const chipsEl = document.createElement("div");
    chipsEl.className = "ddz-chips";
    chipsEl.textContent = formatMoney(seat.chips);
    meta.append(nameEl, chipsEl);
    head.append(av, meta);

    const cardsRow = document.createElement("div");
    cardsRow.className = "nn-cards-row zjh-cards-row tlj-cards-row";
    this._renderCardsRow(cardsRow, seat, state, "size-xs", false);

    const foot = document.createElement("div");
    foot.className = "nn-seat-foot";

    if (isDream && seat.is235 && visible) {
      const badge25 = document.createElement("span");
      badge25.className = "tlj-25-badge";
      badge25.textContent = "⚡ 25可杀豹子";
      foot.appendChild(badge25);
    }

    if (state.phase === "ended") {
      const hBadge = buildHandBadge(seat);
      if (hBadge) foot.appendChild(hBadge);
      const d = Number(seat.deltaChips) || 0;
      const deltaEl = document.createElement("span");
      deltaEl.className = `nn-delta-tag ${d > 0 ? "gain" : d < 0 ? "loss" : "even"}`;
      deltaEl.textContent =
        d > 0 ? `+${formatMoney(d)}` : d < 0 ? `-${formatMoney(Math.abs(d))}` : "±0";
      foot.appendChild(deltaEl);
    } else {
      if (visible && seat.handName) {
        const hBadge = buildHandBadge(seat);
        if (hBadge) foot.appendChild(hBadge);
      }
      const stInfo = getSeatStatusLabel(seat, state);
      if (stInfo) {
        const tag = document.createElement("span");
        tag.className = `ddz-action-tag${stInfo.cls ? " " + stInfo.cls : ""}`;
        tag.textContent = stInfo.text;
        foot.appendChild(tag);
      }
      if (
        seat.actionText &&
        !["闷牌", "已看", "弃牌", "已淘汰", "待下注", "坐庄"].includes(seat.actionText) &&
        !(isDream && seat.actionText.startsWith("×"))
      ) {
        const actEl = document.createElement("span");
        actEl.className = "ddz-action-tag";
        actEl.textContent = seat.actionText;
        foot.appendChild(actEl);
      }
    }

    box.append(head, cardsRow, foot);
    return box;
  }

  _renderMySeat(me, state) {
    const box = this.dom.mySeatBox;
    box.innerHTML = "";
    if (!me) return;

    const isDream = state.tuolajiMode === "dream";
    const visible = isSeatCardsVisible(me, state, true);
    const isTurn =
      (isDream && state.phase === "betting" && !me.isBanker && me.betMult <= 0) ||
      (isDream && state.phase === "opening" && me.isBanker) ||
      (!isDream && state.phase === "betting" && state.turnSeat === me.seatIndex);

    box.className = `nn-my-seat zjh-my-seat tlj-my-seat${isTurn || (isDream && me.isBanker) ? " active is-banker" : ""}${me.winner ? " winner" : ""}`;

    if (isDream && me.isBanker) {
      const crown = document.createElement("div");
      crown.className = "nn-banker-crown";
      crown.textContent =
        state.phase === "opening" ? "👑 庄家 · 请选择开牌对象" : "👑 本局庄家";
      box.appendChild(crown);
    } else if (me.winner) {
      const crown = document.createElement("div");
      crown.className = "nn-banker-crown";
      crown.textContent = "👑 本局赢家";
      box.appendChild(crown);
    }

    const cardsWrap = document.createElement("div");
    cardsWrap.className = "nn-cards-row nn-my-cards zjh-my-cards tlj-my-cards";
    this._renderCardsRow(cardsWrap, me, state, "", true);

    const head = document.createElement("div");
    head.className = "nn-my-head";

    const idEl = document.createElement("span");
    idEl.style.fontWeight = "800";
    idEl.style.fontSize = "0.84rem";
    const rawName = String(me.nickname || "你");
    idEl.textContent = `${me.avatar || "🤠"} ${rawName.includes("你") ? rawName : `${rawName} (你)`}`;
    head.appendChild(idEl);

    const chipsEl = document.createElement("span");
    chipsEl.className = "ddz-chips";
    chipsEl.textContent = formatMoney(me.chips);
    head.appendChild(chipsEl);

    if (me.handName && visible) {
      const hBadge = buildHandBadge(me);
      if (hBadge) head.appendChild(hBadge);
    }

    if (isDream && me.is235 && visible) {
      const badge25 = document.createElement("span");
      badge25.className = "tlj-25-badge";
      badge25.textContent = "⚡ 25可杀豹子";
      head.appendChild(badge25);
    }

    if (state.phase === "ended") {
      const d = Number(me.deltaChips) || 0;
      const deltaEl = document.createElement("span");
      deltaEl.className = `nn-delta-tag ${d > 0 ? "gain" : d < 0 ? "loss" : "even"}`;
      deltaEl.textContent =
        d > 0 ? `+${formatMoney(d)}` : d < 0 ? `-${formatMoney(Math.abs(d))}` : "±0";
      head.appendChild(deltaEl);
    } else {
      const stInfo = getSeatStatusLabel(me, state);
      if (stInfo) {
        const tag = document.createElement("span");
        tag.className = `ddz-action-tag${stInfo.cls ? " " + stInfo.cls : ""}`;
        tag.textContent = stInfo.text;
        head.appendChild(tag);
      }
      const putVal = me.totalPutIn ?? me.totalBet ?? 0;
      if (!isDream && putVal > 0) {
        const putEl = document.createElement("span");
        putEl.style.fontSize = "0.75rem";
        putEl.style.opacity = "0.82";
        putEl.textContent = `已投 ${formatMoney(putVal)}`;
        head.appendChild(putEl);
      }
    }

    box.append(cardsWrap, head);
  }

  _renderSubPicker(me, state) {
    const sub = this.dom.ctrlSub;
    sub.innerHTML = "";
    const legal = state.legalActions || {};
    if (
      state.tuolajiMode === "dream" ||
      state.phase !== "betting" ||
      !legal.isMyTurn ||
      !this.subPanel
    ) {
      this.subPanel = null;
      sub.classList.add("hidden");
      return;
    }

    const makeBtn = (text, cls, onClick) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `action-btn ${cls}`;
      b.textContent = text;
      b.addEventListener("click", onClick);
      return b;
    };

    if (this.subPanel === "raise") {
      const opts = normalizeRaiseOptions(legal.raiseOptions);
      if (opts.length === 0) {
        this.subPanel = null;
        sub.classList.add("hidden");
        return;
      }
      const lbl = document.createElement("span");
      lbl.className = "hud-hint";
      lbl.textContent =
        me && me.hasLooked
          ? "选择加注闷注额（明牌实际×2）："
          : "选择加注闷注额：";
      sub.appendChild(lbl);
      opts.forEach((stake) => {
        const pay = me && me.hasLooked ? stake * 2 : stake;
        sub.appendChild(
          makeBtn(`加至 $${stake} (付$${pay})`, "warning", () => {
            this.subPanel = null;
            this.onAction("raise", { stake });
          })
        );
      });
      sub.appendChild(
        makeBtn("取消", "secondary", () => {
          this.subPanel = null;
          this._renderSubPicker(me, state);
        })
      );
      sub.classList.remove("hidden");
      return;
    }

    if (this.subPanel === "compare") {
      const targets = normalizeTargetSeats(legal.compareTargets, state.seats);
      if (targets.length === 0) {
        this.subPanel = null;
        sub.classList.add("hidden");
        return;
      }
      const lbl = document.createElement("span");
      lbl.className = "hud-hint";
      lbl.textContent = `选择比牌对手（需付 ${formatMoney(legal.compareCost || 0)}，平局发起方负）：`;
      sub.appendChild(lbl);
      targets.forEach((t) => {
        sub.appendChild(
          makeBtn(`${t.avatar || "🎴"} ${t.nickname}`, "purple", () => {
            this.subPanel = null;
            this.onAction("compare", { targetSeat: t.seatIndex });
          })
        );
      });
      sub.appendChild(
        makeBtn("取消", "secondary", () => {
          this.subPanel = null;
          this._renderSubPicker(me, state);
        })
      );
      sub.classList.remove("hidden");
    }
  }

  _appendOfflineSwitchButtons(ctrlActions, state, makeBtn) {
    if (this.isLan) return;
    if (typeof this.onModeChange === "function") {
      const isDream = state.tuolajiMode === "dream";
      const nextMode = isDream ? "classic" : "dream";
      const modeLabel = isDream ? "切标准3张" : "切梦幻赖子";
      ctrlActions.appendChild(
        makeBtn(modeLabel, "accent", () => this.onModeChange(nextMode))
      );
    }
    if (typeof this.onSeatCountChange === "function") {
      const curN = (state.seats || []).length || 5;
      const nextN = curN === 4 ? 5 : curN === 5 ? 6 : 4;
      ctrlActions.appendChild(
        makeBtn(`切${nextN}人桌`, "secondary", () => this.onSeatCountChange(nextN))
      );
    }
  }

  _renderControls(me, state) {
    const { ctrlMeta, ctrlDynActions, lookBtn } = this.dom;
    ctrlMeta.innerHTML = "";
    ctrlDynActions.innerHTML = "";

    const isDream = state.tuolajiMode === "dream";
    const legal = state.legalActions || {};
    const isHost = Boolean(this.isHostFn(state));
    const ctrlActions = ctrlDynActions;
    const deckCountVal = state.deckCount ?? state.deckRemaining ?? 0;

    // 持久化「看牌」按钮：只切 hidden，避免非本人回合 AI/他人下注刷新吞点击
    const canShowLook =
      !isDream &&
      state.phase === "betting" &&
      Boolean(legal.canLook) &&
      Boolean(me) &&
      !me.hasLooked &&
      isSeatActive(me);
    lookBtn.classList.toggle("hidden", !canShowLook);

    const makeBtn = (text, cls, onClick, disabled = false) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `action-btn ${cls}`;
      btn.textContent = text;
      btn.disabled = disabled;
      btn.addEventListener("click", onClick);
      return btn;
    };

    const modeName = isDream ? "梦幻赖子" : "标准3张";
    const metaHint = document.createElement("span");
    metaHint.className = "hud-hint";
    if (isDream) {
      metaHint.textContent =
        state.handNo > 0
          ? `拖拉机(${modeName}) · 第 ${state.handNo} 局 · 底注 ${formatMoney(state.baseBet || 10)} · 余牌 ${deckCountVal} 张`
          : `拖拉机(${modeName}) · 底注 ${formatMoney(state.baseBet || 10)} · ${(state.seats || []).length}人桌`;
    } else {
      metaHint.textContent =
        state.handNo > 0
          ? `拖拉机(${modeName}) · 第 ${state.handNo} 局 · 第 ${state.roundNo}/${state.maxRounds || 15} 轮 · 底池 ${formatMoney(state.pot)}`
          : `拖拉机(${modeName}) · 底注 ${formatMoney(state.baseBet || 10)} · ${(state.seats || []).length}人桌`;
    }
    ctrlMeta.appendChild(metaHint);

    if (state.phase === "idle") {
      this._appendOfflineSwitchButtons(ctrlActions, state, makeBtn);
      if (!this.isLan || isHost) {
        ctrlActions.appendChild(makeBtn("开始牌局", "primary gold", () => this.onNextHand()));
      } else {
        const wait = document.createElement("span");
        wait.className = "nn-wait-pill";
        wait.textContent = "等待房主开始牌局…";
        ctrlActions.appendChild(wait);
      }
    } else if (isDream && state.phase === "betting") {
      const isMeBanker = Boolean(legal.isBanker || (me && me.isBanker));
      if (isMeBanker) {
        const wait = document.createElement("span");
        wait.className = "nn-wait-pill";
        wait.textContent = "👑 你是本局庄家，等待闲家下注…";
        ctrlActions.appendChild(wait);
      } else if (legal.canBet) {
        const opts = Array.isArray(legal.betOptions) ? legal.betOptions : [1, 2, 3, 5];
        const clsMap = { 1: "secondary", 2: "accent", 3: "warning", 5: "primary gold" };
        opts.forEach((m) => {
          ctrlActions.appendChild(
            makeBtn(`${m} 倍`, clsMap[m] || "secondary", () =>
              this.onAction("bet", { mult: m })
            )
          );
        });
      } else {
        const wait = document.createElement("span");
        wait.className = "nn-wait-pill";
        wait.textContent = "已完成下注，等待庄家开牌…";
        ctrlActions.appendChild(wait);
      }
    } else if (isDream && state.phase === "opening") {
      if (legal.canOpen) {
        const targets = normalizeTargetSeats(legal.openTargets, state.seats);
        if (legal.canOpenAll || targets.length >= 2) {
          ctrlActions.appendChild(
            makeBtn("⚡ 通开全场", "warning", () => this.onAction("open_all", {}))
          );
        }
        targets.forEach((t) => {
          ctrlActions.appendChild(
            makeBtn(`⚔️ 开 ${t.nickname}`, "primary gold", () =>
              this.onAction("open", { targetSeat: t.seatIndex })
            )
          );
        });
      } else {
        const banker = (state.seats || []).find((s) => s.seatIndex === state.bankerSeat);
        const wait = document.createElement("span");
        wait.className = "nn-wait-pill";
        wait.textContent = `等待庄家 ${banker ? banker.nickname : ""} 开牌…`;
        ctrlActions.appendChild(wait);
      }
    } else if (!isDream && state.phase === "betting") {
      if (legal.isMyTurn) {
        const callLabel =
          me && me.hasLooked
            ? `明跟 (${formatMoney(legal.callCost)})`
            : `闷跟 (${formatMoney(legal.callCost)})`;
        ctrlActions.appendChild(
          makeBtn(
            callLabel,
            "primary gold",
            () => {
              this.subPanel = null;
              this.onAction("call", {});
            },
            !legal.canCall
          )
        );
        ctrlActions.appendChild(
          makeBtn(
            "加注",
            "warning",
            () => {
              this.subPanel = this.subPanel === "raise" ? null : "raise";
              this._renderSubPicker(me, state);
            },
            !legal.canRaise
          )
        );
        ctrlActions.appendChild(
          makeBtn(
            "比牌",
            "purple",
            () => {
              const targets = normalizeTargetSeats(legal.compareTargets, state.seats);
              if (targets.length === 1) {
                this.subPanel = null;
                this.onAction("compare", { targetSeat: targets[0].seatIndex });
                return;
              }
              this.subPanel = this.subPanel === "compare" ? null : "compare";
              this._renderSubPicker(me, state);
            },
            !legal.canCompare
          )
        );
        ctrlActions.appendChild(
          makeBtn(
            "弃牌",
            "secondary",
            () => {
              this.subPanel = null;
              this.onAction("fold", {});
            },
            !legal.canFold
          )
        );
      } else {
        const turnP = (state.seats || []).find((s) => s.seatIndex === state.turnSeat);
        const wait = document.createElement("span");
        wait.className = "nn-wait-pill";
        wait.textContent = `等待 ${turnP ? turnP.nickname : "玩家"} 行动…`;
        ctrlActions.appendChild(wait);
      }
    } else if (state.phase === "ended") {
      this._appendOfflineSwitchButtons(ctrlActions, state, makeBtn);
      if (this.isLan && me && me.chips < (state.baseBet || 10) * 5) {
        ctrlActions.appendChild(makeBtn("补码", "warning", () => this.onRebuy()));
      }
      if (!this.isLan || isHost) {
        ctrlActions.appendChild(makeBtn("下一局", "primary gold", () => this.onNextHand()));
      } else {
        const wait = document.createElement("span");
        wait.className = "nn-wait-pill";
        wait.textContent = "等待房主开启下一局…";
        ctrlActions.appendChild(wait);
      }
    }

    if (this.isLan) {
      if (typeof this.onToggleLobby === "function") {
        ctrlActions.appendChild(makeBtn("房间大厅", "secondary", () => this.onToggleLobby()));
      }
      if (isHost && typeof this.onReturnLobby === "function") {
        ctrlActions.appendChild(makeBtn("换玩法", "purple", () => this.onReturnLobby()));
      }
    }

    this._renderSubPicker(me, state);
  }

  _syncCountdown() {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    if (!this.dom || !this.dom.timerPill) return;
    const st = this.state;
    const deadline = st && Number(st.turnDeadlineTs);
    if (
      !st ||
      (st.phase !== "betting" && st.phase !== "opening") ||
      !Number.isFinite(deadline) ||
      deadline <= 0
    ) {
      this.dom.timerPill.classList.add("hidden");
      return;
    }

    const tick = () => {
      if (!this.state || !this.dom || !this.dom.timerPill) return;
      const leftMs = Math.max(0, Number(this.state.turnDeadlineTs) - this.getServerNow());
      const sec = Math.ceil(leftMs / 1000);
      const isMe = Boolean(this.state.legalActions && this.state.legalActions.isMyTurn);
      this.dom.timerPill.classList.remove("hidden");
      this.dom.timerPill.classList.toggle("urgent", sec <= 5);
      const actLabel = this.state.phase === "opening" ? "开牌" : "思考中";
      this.dom.timerPill.textContent = isMe ? `⏱ 轮到你 ${sec}s` : `⏱ ${actLabel} ${sec}s`;
    };
    tick();
    this.countdownTimer = setInterval(tick, 200);
  }

  render(gameState) {
    if (!gameState || !this.dom) return;
    this.state = gameState;

    const isDream = gameState.tuolajiMode === "dream";
    const seats = gameState.seats || [];
    const total = seats.length;
    this.dom.root.classList.toggle("nn-dense", total >= 6);
    this.dom.root.classList.toggle("tlj-dream", isDream);
    this.dom.root.classList.toggle("tlj-classic", !isDream);

    const myIdx = seats.findIndex((s) => s.playerId === gameState.myPlayerId);
    const pivot = myIdx >= 0 ? myIdx : 0;
    const rotated = [];
    for (let i = 0; i < total; i++) {
      rotated.push(seats[(pivot + i) % total]);
    }
    const me = rotated[0] || null;
    const opponents = rotated.slice(1);
    const layout = getLayoutForOpponents(opponents.length);

    const roomPrefix = gameState.roomCode ? `房号 ${gameState.roomCode} · ` : "";
    this.dom.roomHandPill.textContent =
      gameState.handNo > 0
        ? `${roomPrefix}第 ${gameState.handNo} 局`
        : `${roomPrefix}拖拉机 · ${total}人桌`;
    this.dom.modePill.textContent = isDream ? "梦幻赖子" : "标准3张";

    if (isDream) {
      const deckCountVal = gameState.deckCount ?? gameState.deckRemaining ?? 0;
      const banker = seats.find((s) => s.seatIndex === gameState.bankerSeat);
      const bNick = banker ? String(banker.nickname || "待定").slice(0, 4) : "待定";
      this.dom.stakesPill.textContent = `底$${gameState.baseBet || 10}`;
      this.dom.deckPill.classList.remove("hidden");
      this.dom.deckPill.textContent = `余${deckCountVal}张`;
      this.dom.bankerPill.classList.remove("hidden");
      this.dom.bankerPill.textContent = `庄:${bNick}`;
      this.dom.potPill.classList.add("hidden");
      this.dom.potDisplay.classList.add("hidden");
    } else {
      this.dom.stakesPill.textContent = `底注 ${formatMoney(gameState.baseBet || 10)} · 单注 ${formatMoney(gameState.currentStake || 10)} · 第 ${gameState.roundNo || 0}/${gameState.maxRounds || 15} 轮`;
      this.dom.deckPill.classList.add("hidden");
      this.dom.bankerPill.classList.add("hidden");
      this.dom.potPill.classList.remove("hidden");
      this.dom.potPill.textContent = `底池 ${formatMoney(gameState.pot || 0)}`;
      this.dom.potDisplay.classList.remove("hidden");
      this.dom.potDisplay.textContent = `底池 ${formatMoney(gameState.pot || 0)}`;
    }

    this.dom.centerBadge.textContent = gameState.message || "";

    // 对决横幅（梦幻赖子 lastDuel）
    if (isDream && gameState.lastDuel) {
      const duel = gameState.lastDuel;
      this.dom.duelBanner.textContent = formatDuelBannerText(duel, seats);
      this.dom.duelBanner.classList.toggle("is-235", Boolean(duel.triggered235));
      this.dom.duelBanner.classList.toggle("banker-won", Boolean(duel.bankerWon));
      this.dom.duelBanner.classList.remove("hidden");
    } else {
      this.dom.duelBanner.classList.add("hidden");
    }

    // FX 横幅
    if (gameState.lastEvent) {
      const ev = gameState.lastEvent;
      const sig = `${gameState.handNo}_${ev.type}_${ev.bankerSeat ?? ev.fromSeat ?? ""}_${ev.targetSeat ?? ev.toSeat ?? ""}_${ev.winnerSeat ?? ""}_${ev.amount ?? ""}_${ev.deckCount ?? ""}`;
      if (sig !== this.lastEventSig) {
        this.lastEventSig = sig;
        if (ev.type === "tlj_open" || ev.type === "tuolaji_open" || ev.type === "open") {
          const endReason = ev.endReason || gameState.endReason;
          const duel = gameState.lastDuel || {};
          const is235 = Boolean(ev.triggered235 || duel.triggered235);
          if (is235) {
            this._showFxBanner("⚡ 25 反杀豹子!!", "rocket");
          } else if (endReason === "all_cleared") {
            this._showFxBanner("👑 庄家通杀清场!", "bomb");
          } else if (endReason === "banker_busted") {
            this._showFxBanner("💥 庄家破产下庄!", "bomb");
          } else if (ev.isOpenAll || duel.isOpenAll) {
            this._showFxBanner(`⚡ 通开 ${duel.totalTargets || ""} 家`, "");
          }
        } else if (ev.type === "tlj_compare") {
          const cmp = gameState.lastCompare;
          if (ev.special235) {
            this._showFxBanner("⚡ 235 反杀豹子!!", "rocket");
          } else if (ev.hitLeopard) {
            this._showFxBanner("👑 豹子对决!", "bomb");
          } else if (cmp) {
            this._showFxBanner(`⚔ ${cmp.winnerNickname} 比牌胜出`, "");
          }
        } else if (ev.type === "hand_ended") {
          if (ev.winnerIs235) {
            this._showFxBanner("⚡ 235 逆袭!", "rocket");
          } else if (ev.winnerHandRank === 5) {
            this._showFxBanner("👑 豹子通吃!", "bomb");
          }
        }
      }
    }

    // 可点击开牌目标集合
    const openableSet = new Set();
    const legal = gameState.legalActions || {};
    if (isDream && gameState.phase === "opening" && legal.canOpen) {
      const targets = normalizeTargetSeats(legal.openTargets, seats);
      targets.forEach((t) => openableSet.add(t.seatIndex));
    }

    this.dom.seatsLayer.innerHTML = "";
    opponents.forEach((seat, idx) => {
      this.dom.seatsLayer.appendChild(
        this._renderOpponentSeat(seat, layout[idx], gameState, openableSet)
      );
    });

    this._renderMySeat(me, gameState);
    this._renderControls(me, gameState);
    this._syncCountdown();
  }

  destroy() {
    clearTimeout(this.fxTimer);
    if (this.countdownTimer) clearInterval(this.countdownTimer);
    this.countdownTimer = null;
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", this._onResize);
    }
    if (this.tableEl) this.tableEl.innerHTML = "";
    if (this.controlsEl) this.controlsEl.innerHTML = "";
    this.dom = null;
    this.state = null;
  }
}

/* =========================================================
   单机拖拉机外壳控制器（兼容 CasinoShell { init, destroy, reset }）
   ========================================================= */
export const OfflineTuolajiGame = (function () {
  let engine = null;
  let view = null;
  let active = false;
  let aiTimer = null;

  function clearAiTimer() {
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
  }

  function updateTopStats(state) {
    if (!active || !window.CasinoShell || !state) return;
    const me = (state.seats || []).find((s) => s.playerId === state.myPlayerId);
    const chipsText = me ? formatMoney(me.chips) : "$1,000";
    const modeLabel = state.tuolajiMode === "dream" ? "梦幻赖子" : "标准3张";
    const infoText = `${modeLabel} · ${(state.seats || []).length}人`;
    window.CasinoShell.setStats("拖拉机筹码 STACK", chipsText, "拖拉机 TUOLAJI", infoText);
  }

  function playSfxForState(state, prevPhase) {
    const s = getSound();
    if (!s || !state) return;
    const ev = state.lastEvent;
    if (!ev) return;

    if (ev.type === "hand_started") {
      s.playShuffle();
    } else if (ev.type === "tlj_bet") {
      s.playChip((ev.mult || 1) * 50);
    } else if (ev.type === "tlj_open") {
      if (typeof s.playZjhCompare === "function") s.playZjhCompare();
      else s.playCardFlip();
    } else if (ev.type === "tlj_look") {
      s.playCardFlip();
    } else if (ev.type === "tlj_call") {
      s.playChip(ev.hasLooked ? 120 : 0);
    } else if (ev.type === "tlj_raise") {
      s.playChip(260);
    } else if (ev.type === "tlj_fold") {
      s.playFold();
    } else if (ev.type === "tlj_compare") {
      if (typeof s.playZjhCompare === "function") s.playZjhCompare();
      else s.playAllIn();
    } else if (ev.type === "hand_ended" && prevPhase && prevPhase !== "ended") {
      const meWon = (ev.winners || []).some((w) => w.playerId === state.myPlayerId);
      if (meWon) s.playWin();
      else s.playLose();
      if (window.ProfileClient && typeof window.ProfileClient.reportOfflineHandResult === "function") {
        const me = (state.seats || []).find((p) => p.playerId === state.myPlayerId);
        const tags = [];
        if (meWon && state.lastDuel && state.lastDuel.is235Kill && state.lastDuel.winnerId === state.myPlayerId) {
          tags.push("235_kill");
        }
        if (meWon && state.lastDuel && state.lastDuel.isOpenAll && state.lastDuel.bankerId === state.myPlayerId) {
          tags.push("open_all_win");
        }
        window.ProfileClient.reportOfflineHandResult({
          gameType: "tuolaji",
          delta: Math.round((me && me.lastDelta) || 0),
          won: meWon,
          tags,
        });
      }
    }
  }

  function renderAndSchedule(prevPhase = null, preserveAiTimer = false) {
    if (!active || !engine || !view) return;
    const st = engine.getView();
    view.render(st);
    window.CasinoShell.saveTable("tuolaji", engine.state);
    if (prevPhase || st.phase !== "ended") playSfxForState(st, prevPhase);
    updateTopStats(st);

    if (preserveAiTimer && aiTimer && engine.isAITurn()) {
      return;
    }

    clearAiTimer();
    if (engine.tuolajiMode === "dream" && engine.state.phase === "betting") {
      const pending = engine.getPendingAIPlayers();
      if (pending.length > 0) {
        aiTimer = setTimeout(() => {
          aiTimer = null;
          if (!active || !engine) return;
          const before = engine.state.phase;
          engine.stepOneAI();
          renderAndSchedule(before);
        }, 320);
      }
      return;
    }

    if (engine.isAITurn()) {
      aiTimer = setTimeout(() => {
        aiTimer = null;
        if (!active || !engine) return;
        const before = engine.state.phase;
        engine.stepAI();
        renderAndSchedule(before);
      }, 680);
    }
  }

  function handleAction(action, payload) {
    if (!active || !engine) return;
    try {
      const before = engine.state.phase;
      const isOffTurnLook =
        action === "look" && engine.tuolajiMode === "classic" && engine.isAITurn();
      engine.applyAction(engine.humanPlayerId, action, payload);
      renderAndSchedule(before, isOffTurnLook);
    } catch (err) {
      showToast(err.message || "操作失败", 2200);
    }
  }

  function handleNextHand() {
    if (!active || !engine) return;
    clearAiTimer();
    const before = engine.state.phase;
    engine.startHand();
    renderAndSchedule(before);
  }

  function handleModeChange(nextMode) {
    if (!active || !engine) return;
    clearAiTimer();
    engine.setMode(nextMode);
    const s = getSound();
    if (s) s.playClick();
    showToast(
      nextMode === "dream" ? "已切换为「梦幻赖子」模式" : "已切换为「标准3张」模式",
      1800
    );
    renderAndSchedule(null);
  }

  function handleSeatCountChange(nextCount) {
    if (!active || !engine) return;
    clearAiTimer();
    engine.setSeatCount(nextCount);
    const s = getSound();
    if (s) s.playClick();
    showToast(`已切换为 ${nextCount} 人拖拉机桌`, 1800);
    renderAndSchedule(null);
  }

  function init(saved) {
    active = true;
    {
      engine = new OfflineTuolajiEngine({
        baseBet: 10,
        startingChips: 1000,
        seatCount: 5,
        tuolajiMode: "dream",
      });
    }
    if (saved) {
      restoreEngine(engine, saved);
    }
    const tableEl = document.getElementById("tuolaji-table-host");
    const controlsEl = document.getElementById("tuolaji-controls");
    if (view) view.destroy();
    view = new TuolajiView({
      tableEl,
      controlsEl,
      onAction: handleAction,
      onNextHand: handleNextHand,
      onModeChange: handleModeChange,
      onSeatCountChange: handleSeatCountChange,
      isLan: false,
      isHostFn: () => true,
    });
    if (!saved && engine.state.phase === "idle") {
      engine.startHand();
    }
    renderAndSchedule(null);
  }

  function destroy() {
    active = false;
    clearAiTimer();
    if (view) {
      view.destroy();
      view = null;
    }
  }

  function reset() {
    clearAiTimer();
    if (!engine) {
      engine = new OfflineTuolajiEngine({
        baseBet: 10,
        startingChips: 1000,
        seatCount: 5,
        tuolajiMode: "dream",
      });
    }
    engine.reset();
    engine.startHand();
    if (active) renderAndSchedule(null);
  }

  return { init, destroy, reset };
})();

export default TuolajiView;
