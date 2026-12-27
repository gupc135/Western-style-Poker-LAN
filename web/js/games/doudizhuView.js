import { restoreEngine } from "../shared/engineResume.js";
/**
 * 欢乐斗地主牌桌视图（单机 + 局域网联机共用渲染器 · v2.2）
 *
 * 导出：
 * - DoudizhuView：可挂载视图类，接收统一 game_state 渲染茶馆玉翠牌桌与扇形手牌（支持点选与滑动连选）
 * - OfflineDoudizhuGame：实现 { init, destroy, reset } 外壳接口的单机欢乐斗地主控制器
 */

import {
  OfflineDoudizhuEngine,
  classifyDdzPlay,
  canBeatDdzPlay,
  findAllDdzHints,
} from "./doudizhuCore.js";

function formatMoney(n) {
  return "$" + Math.max(0, Math.round(Number(n) || 0)).toLocaleString("en-US");
}

function getSound() {
  return typeof window !== "undefined" ? window.CasinoSound : null;
}

function showToast(msg, duration = 2600) {
  if (typeof window !== "undefined" && window.CasinoShell && typeof window.CasinoShell.toast === "function") {
    window.CasinoShell.toast(msg, duration);
  }
}

function createChineseCardEl(card, sizeClass = "") {
  const el = document.createElement("div");
  if (!card || card.hidden || (!card.label && !card.rank)) {
    el.className = `zh-card is-back${sizeClass ? " " + sizeClass : ""}`;
    const inner = document.createElement("div");
    inner.className = "zh-card-back-inner";
    inner.textContent = "福";
    el.appendChild(inner);
    return el;
  }

  const label = String(card.label ?? card.rank ?? "");
  const suit = String(card.suit ?? "");
  const isSmallJoker = card.id === "SJ" || card.value === 16 || label === "小王";
  const isBigJoker = card.id === "BJ" || card.value === 17 || label === "大王";
  const isRed =
    isBigJoker ||
    card.color === "red" ||
    suit === "♥" ||
    suit === "♦";

  const classes = ["zh-card"];
  if (sizeClass) classes.push(sizeClass);
  if (isBigJoker) classes.push("joker-big", "red");
  else if (isSmallJoker) classes.push("joker-small");
  else if (isRed) classes.push("red");

  el.className = classes.join(" ");
  if (card.id) el.dataset.cardId = String(card.id);

  const corner = document.createElement("div");
  corner.className = "zh-card-corner";

  if (isBigJoker || isSmallJoker) {
    const jLbl = document.createElement("span");
    jLbl.className = "zh-card-joker-label";
    jLbl.textContent = isBigJoker ? "大王" : "小王";
    corner.appendChild(jLbl);
  } else {
    const rEl = document.createElement("span");
    rEl.className = "zh-card-rank";
    rEl.textContent = label;
    const sEl = document.createElement("span");
    sEl.className = "zh-card-suit";
    sEl.textContent = suit;
    corner.append(rEl, sEl);
  }

  const center = document.createElement("div");
  center.className = "zh-card-center";
  center.textContent = isBigJoker ? "👑" : isSmallJoker ? "🃏" : suit;

  el.append(corner, center);
  return el;
}

function getPlayBannerText(play) {
  if (!play) return null;
  if (play.type === "rocket") return { text: "🚀 王炸!! ×2", cls: "rocket" };
  if (play.type === "bomb") return { text: "🔥 炸弹 ×2!", cls: "bomb" };
  if (play.type === "straight") return { text: `✨ 顺子 (${play.count}张)`, cls: "" };
  if (play.type === "pair_straight") return { text: `✨ 连对 (${play.length}连)`, cls: "" };
  if (
    play.type === "airplane" ||
    play.type === "airplane_single" ||
    play.type === "airplane_pair"
  ) {
    return { text: `✈️ ${play.typeName}!`, cls: "" };
  }
  return null;
}

export class DoudizhuView {
  constructor(options = {}) {
    this.tableEl = options.tableEl;
    this.controlsEl = options.controlsEl;
    this.onAction = options.onAction || (() => {});
    this.onNextHand = options.onNextHand || (() => {});
    this.onRebuy = options.onRebuy || (() => {});
    this.onBidModeChange = options.onBidModeChange || null;
    this.onToggleLobby = options.onToggleLobby || null;
    this.onReturnLobby = options.onReturnLobby || null;
    this.isLan = Boolean(options.isLan);
    this.isHostFn = options.isHostFn || (() => true);
    this.getServerNow = options.getServerNow || (() => Date.now());

    this.state = null;
    this.selectedIds = new Set();
    this.hintCursor = 0;
    this.lastHintKey = "";
    this.lastHandNo = -1;
    this.lastEventSig = "";
    this.resultDismissedHand = -1;
    this.fxTimer = null;
    this.countdownTimer = null;

    // 指针划选状态
    this.dragActive = false;
    this.dragTouched = new Set();

    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onResize = () => {
      this._syncControlsPlacement();
      this._applyDynamicFanOverlap();
    };

    this._buildDom();
    if (typeof window !== "undefined") {
      window.addEventListener("pointermove", this._onPointerMove, { passive: true });
      window.addEventListener("pointerup", this._onPointerUp, { passive: true });
      window.addEventListener("pointercancel", this._onPointerUp, { passive: true });
      window.addEventListener("resize", this._onResize, { passive: true });
      window.addEventListener("orientationchange", this._onResize, { passive: true });
    }
  }

  _buildDom() {
    if (!this.tableEl || !this.controlsEl) return;
    this.tableEl.innerHTML = "";
    this.controlsEl.innerHTML = "";

    const root = document.createElement("div");
    root.className = "chinese-table ddz-table";

    // 顶部信息栏：局数/房号 | 3张底牌 | 底分与倍数
    const topbar = document.createElement("div");
    topbar.className = "ddz-topbar";

    const infoLeft = document.createElement("div");
    infoLeft.className = "ddz-info-left";
    const roomHandPill = document.createElement("span");
    roomHandPill.className = "ddz-pill";
    roomHandPill.textContent = "欢乐斗地主 · 准备开局";
    const modePill = document.createElement("span");
    modePill.className = "ddz-pill";
    modePill.textContent = "抢地主";
    const timerPill = document.createElement("span");
    timerPill.className = "zh-timer-pill hidden";
    infoLeft.append(roomHandPill, modePill, timerPill);

    const kittyBox = document.createElement("div");
    kittyBox.className = "ddz-kitty-box";
    const kittyLabel = document.createElement("span");
    kittyLabel.className = "ddz-kitty-label";
    kittyLabel.textContent = "底牌";
    const kittyCards = document.createElement("div");
    kittyCards.className = "ddz-kitty-cards";
    kittyBox.append(kittyLabel, kittyCards);

    const infoRight = document.createElement("div");
    infoRight.className = "ddz-info-right";
    const multPill = document.createElement("span");
    multPill.className = "ddz-pill";
    multPill.textContent = "底分 $10 · ×1倍";
    infoRight.appendChild(multPill);

    topbar.append(infoLeft, kittyBox, infoRight);

    // 中部三栏：左对手（上家）| 中央出牌竞技场 | 右对手（下家）
    const middle = document.createElement("div");
    middle.className = "ddz-middle";

    const leftCol = document.createElement("div");
    leftCol.className = "ddz-opp-col left";
    const leftSeatBox = document.createElement("div");
    leftSeatBox.className = "ddz-opp-card";
    const leftPlayed = document.createElement("div");
    leftPlayed.className = "ddz-played-row ddz-played-overlap";
    leftCol.append(leftSeatBox, leftPlayed);

    const arena = document.createElement("div");
    arena.className = "ddz-arena";
    const fxBanner = document.createElement("div");
    fxBanner.className = "ddz-fx-banner hidden";
    const centerCards = document.createElement("div");
    centerCards.className = "ddz-center-cards ddz-played-overlap";
    const statusMsg = document.createElement("div");
    statusMsg.className = "ddz-status-msg";
    statusMsg.textContent = "点击下方「开始牌局」开启欢乐斗地主";
    arena.append(fxBanner, centerCards, statusMsg);

    const rightCol = document.createElement("div");
    rightCol.className = "ddz-opp-col right";
    const rightSeatBox = document.createElement("div");
    rightSeatBox.className = "ddz-opp-card";
    const rightPlayed = document.createElement("div");
    rightPlayed.className = "ddz-played-row ddz-played-overlap";
    rightCol.append(rightSeatBox, rightPlayed);

    middle.append(leftCol, arena, rightCol);

    // 结算浮卡（点击可关闭以查看残局明牌）
    const resultCard = document.createElement("div");
    resultCard.className = "ddz-result-card hidden";
    resultCard.title = "点击收起结算横幅";
    resultCard.addEventListener("click", () => {
      if (this.state) this.resultDismissedHand = this.state.handNo;
      resultCard.classList.add("hidden");
    });

    // 底部玩家区：自己出的牌 + 身份栏 + 扇形重叠手牌
    const myZone = document.createElement("div");
    myZone.className = "ddz-my-zone";

    const myPlayed = document.createElement("div");
    myPlayed.className = "ddz-my-played ddz-played-overlap";

    const myBar = document.createElement("div");
    myBar.className = "ddz-my-bar";

    const handFan = document.createElement("div");
    handFan.className = "ddz-hand-fan";

    // 双击桌面空白快速取消选牌
    arena.addEventListener("dblclick", () => {
      if (this.selectedIds.size > 0) {
        this.selectedIds.clear();
        this._syncHandSelectionDom();
        this._renderControls();
      }
    });

    handFan.addEventListener("pointerdown", (e) => {
      const cardEl = e.target && e.target.closest && e.target.closest(".zh-card[data-card-id]");
      if (!cardEl || !handFan.contains(cardEl)) return;
      if (!this.state || this.state.phase !== "playing") return;
      const id = cardEl.dataset.cardId;
      if (!id) return;
      this.dragActive = true;
      this.dragTouched.clear();
      this.dragTouched.add(id);
      this._toggleCardId(id);
    });

    const floatControlsSlot = document.createElement("div");
    floatControlsSlot.className = "ddz-float-controls-slot";

    myZone.append(myPlayed, myBar, floatControlsSlot, handFan);
    root.append(topbar, middle, resultCard, myZone);
    this.tableEl.appendChild(root);

    // 底部控制栏骨架
    const ctrlRoot = document.createElement("div");
    ctrlRoot.className = "ddz-controls";
    const ctrlMeta = document.createElement("div");
    ctrlMeta.className = "ddz-controls-meta";
    const ctrlActions = document.createElement("div");
    ctrlActions.className = "ddz-controls-actions";
    ctrlRoot.append(ctrlMeta, ctrlActions);
    this.controlsEl.appendChild(ctrlRoot);

    this.dom = {
      root,
      roomHandPill,
      modePill,
      timerPill,
      kittyCards,
      multPill,
      leftSeatBox,
      leftPlayed,
      rightSeatBox,
      rightPlayed,
      fxBanner,
      centerCards,
      statusMsg,
      resultCard,
      myPlayed,
      myBar,
      floatControlsSlot,
      handFan,
      ctrlRoot,
      ctrlMeta,
      ctrlActions,
    };
    this._syncControlsPlacement();
  }

  _isLandscapeFloating() {
    if (typeof window === "undefined") return false;
    const w = window.innerWidth || 0;
    const h = window.innerHeight || 0;
    return w > h && h >= 200 && h <= 540;
  }

  _syncControlsPlacement() {
    if (!this.dom || !this.dom.ctrlRoot) return;
    if (this._isLandscapeFloating() && this.dom.floatControlsSlot) {
      if (this.dom.ctrlRoot.parentNode !== this.dom.floatControlsSlot) {
        this.dom.floatControlsSlot.appendChild(this.dom.ctrlRoot);
      }
    } else if (this.controlsEl && this.dom.ctrlRoot.parentNode !== this.controlsEl) {
      this.controlsEl.appendChild(this.dom.ctrlRoot);
    }
  }

  _toggleCardId(id) {
    if (this.selectedIds.has(id)) {
      this.selectedIds.delete(id);
    } else {
      this.selectedIds.add(id);
    }
    const s = getSound();
    if (s) s.playClick();
    this._syncHandSelectionDom();
    this._renderMyBar();
    this._renderControls();
  }

  _handlePointerMove(e) {
    if (!this.dragActive || !this.dom || !this.dom.handFan) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const cardEl = hit && hit.closest && hit.closest(".zh-card[data-card-id]");
    if (!cardEl || !this.dom.handFan.contains(cardEl)) return;
    const id = cardEl.dataset.cardId;
    if (!id || this.dragTouched.has(id)) return;
    this.dragTouched.add(id);
    this._toggleCardId(id);
  }

  _handlePointerUp() {
    if (!this.dragActive) return;
    this.dragActive = false;
    this.dragTouched.clear();
  }

  _getMySeat() {
    if (!this.state || !Array.isArray(this.state.seats)) return null;
    return (
      this.state.seats.find((s) => s.playerId === this.state.myPlayerId) ||
      this.state.seats[0] ||
      null
    );
  }

  _getSelectedCards() {
    const me = this._getMySeat();
    if (!me || !Array.isArray(me.cards)) return [];
    return me.cards.filter((c) => c && c.id && this.selectedIds.has(c.id));
  }

  _evaluateSelection() {
    const selected = this._getSelectedCards();
    if (selected.length === 0) return { count: 0, classified: null, canPlayNow: false };
    const classified = classifyDdzPlay(selected);
    const legal = (this.state && this.state.legalActions) || {};
    const mustPlay = Boolean(legal.mustPlay);
    const prevPlay = mustPlay ? null : this.state ? this.state.lastPlay : null;
    const canPlayNow = Boolean(
      legal.isMyTurn &&
        this.state &&
        this.state.phase === "playing" &&
        classified &&
        (mustPlay || canBeatDdzPlay(classified, prevPlay))
    );
    return { count: selected.length, classified, canPlayNow };
  }

  _syncHandSelectionDom() {
    if (!this.dom || !this.dom.handFan) return;
    const nodes = this.dom.handFan.querySelectorAll(".zh-card[data-card-id]");
    nodes.forEach((node) => {
      node.classList.toggle("selected", this.selectedIds.has(node.dataset.cardId));
    });
  }

  _applyDynamicFanOverlap() {
    if (!this.dom || !this.dom.handFan) return;
    const count = this.dom.handFan.children.length;
    if (count <= 1) {
      this.dom.handFan.style.setProperty("--ddz-overlap", "0px");
      return;
    }
    const first = this.dom.handFan.children[0];
    const cardW = first ? first.getBoundingClientRect().width || 60 : 60;
    const availW = Math.max(240, (this.dom.handFan.clientWidth || 340) - 18);
    // 计算每张卡牌可视步长：既尽量宽敞好点，又绝不撑破容器宽度
    const maxStep = Math.round(cardW * 0.62);
    const fitStep = Math.floor((availW - cardW) / (count - 1));
    const step = Math.max(15, Math.min(maxStep, fitStep));
    const marginLeft = Math.min(-4, step - cardW);
    this.dom.handFan.style.setProperty("--ddz-overlap", `${marginLeft}px`);
  }

  _showFxBanner(text, cls = "") {
    if (!this.dom || !this.dom.fxBanner) return;
    clearTimeout(this.fxTimer);
    this.dom.fxBanner.className = `ddz-fx-banner${cls ? " " + cls : ""}`;
    this.dom.fxBanner.textContent = text;
    this.fxTimer = setTimeout(() => {
      if (this.dom && this.dom.fxBanner) {
        this.dom.fxBanner.classList.add("hidden");
      }
    }, 2200);
  }

  _renderOpponent(boxEl, playedEl, seat, state) {
    boxEl.innerHTML = "";
    playedEl.innerHTML = "";

    if (!seat) return;
    const isTurn =
      (state.phase === "bidding" || state.phase === "playing") &&
      state.turnSeat === seat.seatIndex;
    boxEl.className = `ddz-opp-card${isTurn ? " active" : ""}${seat.winner ? " winner" : ""}`;

    if (seat.bubble) {
      const bub = document.createElement("div");
      bub.className = "ddz-bubble";
      bub.textContent = seat.bubble;
      boxEl.appendChild(bub);
    }

    const head = document.createElement("div");
    head.className = "ddz-opp-head";
    const av = document.createElement("div");
    av.className = "ddz-avatar";
    av.textContent = seat.avatar || "🍵";

    const meta = document.createElement("div");
    meta.className = "ddz-opp-meta";
    const nameRow = document.createElement("div");
    nameRow.className = "ddz-name-row";
    const nameEl = document.createElement("span");
    nameEl.className = "ddz-name";
    nameEl.textContent = `${seat.isHost ? "👑" : ""}${seat.nickname}`;
    nameRow.appendChild(nameEl);

    if (seat.role === "landlord" || seat.isLandlord) {
      const badge = document.createElement("span");
      badge.className = "ddz-role-badge landlord";
      badge.textContent = "👑 地主";
      nameRow.appendChild(badge);
    } else if (seat.role === "peasant") {
      const badge = document.createElement("span");
      badge.className = "ddz-role-badge peasant";
      badge.textContent = "🌾 农民";
      nameRow.appendChild(badge);
    }

    const chipsEl = document.createElement("div");
    chipsEl.className = "ddz-chips";
    chipsEl.textContent = formatMoney(seat.chips);

    meta.append(nameRow, chipsEl);
    head.append(av, meta);

    const foot = document.createElement("div");
    foot.className = "ddz-opp-foot";

    const countBadge = document.createElement("span");
    const isAlarm =
      state.phase === "playing" &&
      typeof seat.cardCount === "number" &&
      seat.cardCount > 0 &&
      seat.cardCount <= 2;
    countBadge.className = `ddz-count-badge${isAlarm ? " alarm" : ""}`;
    const miniIco = document.createElement("span");
    miniIco.className = "ddz-card-mini-ico";
    const cntTxt = document.createElement("span");
    cntTxt.textContent = isAlarm ? `剩 ${seat.cardCount} 张!` : `${seat.cardCount ?? 0} 张`;
    countBadge.append(miniIco, cntTxt);
    foot.appendChild(countBadge);

    if (seat.actionText) {
      const actTag = document.createElement("span");
      const deltaCls =
        state.phase === "ended"
          ? seat.deltaChips > 0
            ? " gain"
            : seat.deltaChips < 0
              ? " loss"
              : ""
          : seat.actionText === "不出" || seat.actionText === "不叫" || seat.actionText === "不抢"
            ? " pass"
            : "";
      actTag.className = `ddz-action-tag${deltaCls}`;
      actTag.textContent = seat.actionText;
      foot.appendChild(actTag);
    }

    boxEl.append(head, foot);

    // 展示该对手最新出的牌（或在结束阶段明牌展示剩余手牌）
    const cardsToShow =
      state.phase === "ended" && Array.isArray(seat.cards) && seat.cards.length > 0 && !seat.cards[0].hidden
        ? seat.cards
        : Array.isArray(seat.lastPlayedCards)
          ? seat.lastPlayedCards
          : [];

    if (cardsToShow.length > 0) {
      cardsToShow.slice(0, 12).forEach((c) => {
        playedEl.appendChild(createChineseCardEl(c, "size-xs"));
      });
    } else if (seat.lastAction === "不出" || seat.actionText === "不出") {
      const passTag = document.createElement("span");
      passTag.className = "ddz-action-tag pass";
      passTag.textContent = "不出";
      playedEl.appendChild(passTag);
    }
  }

  _renderMyBar() {
    if (!this.dom || !this.dom.myBar || !this.state) return;
    const me = this._getMySeat();
    const bar = this.dom.myBar;
    bar.innerHTML = "";
    if (!me) return;

    const isMyTurn = Boolean(this.state.legalActions && this.state.legalActions.isMyTurn);
    bar.className = `ddz-my-bar${isMyTurn ? " active" : ""}`;

    const idSpan = document.createElement("span");
    idSpan.textContent = `${me.avatar || "🤠"} ${me.nickname}`;
    bar.appendChild(idSpan);

    if (me.role === "landlord" || me.isLandlord) {
      const r = document.createElement("span");
      r.className = "ddz-role-badge landlord";
      r.textContent = "👑 地主";
      bar.appendChild(r);
    } else if (me.role === "peasant") {
      const r = document.createElement("span");
      r.className = "ddz-role-badge peasant";
      r.textContent = "🌾 农民";
      bar.appendChild(r);
    }

    const chipSpan = document.createElement("span");
    chipSpan.className = "ddz-chips";
    chipSpan.textContent = formatMoney(me.chips);
    bar.appendChild(chipSpan);

    const cntSpan = document.createElement("span");
    cntSpan.style.opacity = "0.82";
    cntSpan.textContent = `手牌 ${me.cardCount ?? (me.cards ? me.cards.length : 0)} 张`;
    bar.appendChild(cntSpan);

    if (this.state.phase === "playing" && this.selectedIds.size > 0) {
      const sel = this._evaluateSelection();
      const prev = document.createElement("span");
      if (sel.classified) {
        const beatOk = sel.canPlayNow || !isMyTurn;
        prev.className = `ddz-sel-preview ${beatOk ? "valid" : "invalid"}`;
        prev.textContent = beatOk
          ? `已选：${sel.classified.typeName} (${sel.count}张)`
          : `${sel.classified.typeName} · 压不过上家`;
      } else {
        prev.className = "ddz-sel-preview invalid";
        prev.textContent = `已选 ${sel.count} 张 · 牌型无效`;
      }
      bar.appendChild(prev);
    }
  }

  _handleHintClick() {
    if (!this.state || this.state.phase !== "playing") return;
    const me = this._getMySeat();
    const legal = this.state.legalActions || {};
    if (!me || !legal.isMyTurn) return;

    const myCards = (me.cards || []).filter((c) => c && !c.hidden && c.id);
    const prevPlay = legal.mustPlay ? null : this.state.lastPlay;
    const key = `${this.state.handNo}_${this.state.lastPlaySeat}_${prevPlay ? prevPlay.type + prevPlay.mainRank + prevPlay.count : "lead"}_${myCards.length}`;

    if (key !== this.lastHintKey) {
      this.lastHintKey = key;
      this.hintCursor = 0;
    }

    let hints = findAllDdzHints(myCards, prevPlay);
    if (hints.length === 0 && Array.isArray(legal.hintCardIds) && legal.hintCardIds.length > 0) {
      hints = [legal.hintCardIds];
    }

    if (hints.length === 0) {
      showToast("当前没有能压过上家的牌，请点击「不出」", 2000);
      const s = getSound();
      if (s) s.playDdzPass();
      return;
    }

    const picked = hints[this.hintCursor % hints.length];
    this.hintCursor = (this.hintCursor + 1) % hints.length;
    this.selectedIds = new Set(picked);
    const s = getSound();
    if (s) s.playClick();
    this._syncHandSelectionDom();
    this._renderMyBar();
    this._renderControls();
  }

  _renderControls() {
    if (!this.dom || !this.state) return;
    const { ctrlMeta, ctrlActions } = this.dom;
    ctrlMeta.innerHTML = "";
    ctrlActions.innerHTML = "";

    const st = this.state;
    const legal = st.legalActions || {};
    const me = this._getMySeat();
    const isHost = Boolean(this.isHostFn(st));

    const makeBtn = (text, cls, onClick, disabled = false) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `action-btn ${cls}`;
      btn.textContent = text;
      btn.disabled = disabled;
      btn.addEventListener("click", onClick);
      return btn;
    };

    const isRobMode = st.ddzBidMode === "rob";
    const metaHint = document.createElement("span");
    metaHint.className = "hud-hint";
    metaHint.textContent =
      st.phase === "idle"
        ? `欢乐斗地主（${isRobMode ? "抢地主" : "叫分制"}）· 底分 ${formatMoney(st.baseBet)}`
        : isRobMode
          ? `第 ${st.handNo} 局 · 抢地主 · 底分 ${formatMoney(st.baseBet)} · 抢×${st.robCount || 0} · ×${st.multiplier || 1}倍`
          : `第 ${st.handNo} 局 · 底分 ${formatMoney(st.baseBet)} · ${st.bidScore || 0}分 × ${st.multiplier || 1}倍`;
    ctrlMeta.appendChild(metaHint);

    if (st.phase === "idle") {
      if (!this.isLan && typeof this.onBidModeChange === "function") {
        const nextMode = isRobMode ? "score" : "rob";
        ctrlActions.appendChild(
          makeBtn(isRobMode ? "切叫分制" : "切抢地主", "secondary", () => this.onBidModeChange(nextMode))
        );
      }
      if (!this.isLan || isHost) {
        ctrlActions.appendChild(makeBtn("开始牌局", "primary gold", () => this.onNextHand()));
      } else {
        const wait = document.createElement("span");
        wait.className = "ddz-wait-pill";
        wait.textContent = "等待房主开始牌局…";
        ctrlActions.appendChild(wait);
      }
    } else if (st.phase === "bidding") {
      if (legal.isMyTurn) {
        if (isRobMode) {
          const isRobSub = st.bidSubPhase === "rob" || Boolean(legal.canRobLandlord);
          if (isRobSub) {
            ctrlActions.appendChild(
              makeBtn("不抢", "secondary", () => this.onAction("bid", { bid: 0 }), false)
            );
            ctrlActions.appendChild(
              makeBtn("抢地主 (×2)", "primary gold", () => this.onAction("bid", { bid: 1 }), false)
            );
          } else {
            ctrlActions.appendChild(
              makeBtn("不叫", "secondary", () => this.onAction("bid", { bid: 0 }), false)
            );
            ctrlActions.appendChild(
              makeBtn("叫地主", "primary gold", () => this.onAction("bid", { bid: 1 }), false)
            );
          }
        } else {
          const valid = new Set(legal.validBids || [0, 1, 2, 3]);
          ctrlActions.appendChild(
            makeBtn("不叫", "secondary", () => this.onAction("bid", { bid: 0 }), !valid.has(0))
          );
          ctrlActions.appendChild(
            makeBtn("1 分", "accent", () => this.onAction("bid", { bid: 1 }), !valid.has(1))
          );
          ctrlActions.appendChild(
            makeBtn("2 分", "warning", () => this.onAction("bid", { bid: 2 }), !valid.has(2))
          );
          ctrlActions.appendChild(
            makeBtn("3 分（抢地主）", "primary gold", () => this.onAction("bid", { bid: 3 }), !valid.has(3))
          );
        }
      } else {
        const turnP = (st.seats || []).find((s) => s.seatIndex === st.turnSeat);
        const wait = document.createElement("span");
        wait.className = "ddz-wait-pill";
        const verb = isRobMode ? (st.bidSubPhase === "rob" ? "抢地主" : "叫地主") : "叫分";
        wait.textContent = `等待 ${turnP ? turnP.nickname : "玩家"} ${verb}…`;
        ctrlActions.appendChild(wait);
      }
    } else if (st.phase === "playing") {
      if (legal.isMyTurn) {
        const sel = this._evaluateSelection();
        ctrlActions.appendChild(
          makeBtn("不出", "secondary", () => {
            this.selectedIds.clear();
            this.onAction("pass", {});
          }, Boolean(legal.mustPlay))
        );
        ctrlActions.appendChild(
          makeBtn("提示", "accent", () => this._handleHintClick(), false)
        );
        ctrlActions.appendChild(
          makeBtn("重选", "secondary", () => {
            this.selectedIds.clear();
            this._syncHandSelectionDom();
            this._renderMyBar();
            this._renderControls();
          }, this.selectedIds.size === 0)
        );
        ctrlActions.appendChild(
          makeBtn(
            "出牌",
            "primary gold",
            () => {
              const ids = Array.from(this.selectedIds);
              if (ids.length === 0) return;
              this.selectedIds.clear();
              this.onAction("play", { cardIds: ids });
            },
            !sel.canPlayNow
          )
        );
      } else {
        const turnP = (st.seats || []).find((s) => s.seatIndex === st.turnSeat);
        const wait = document.createElement("span");
        wait.className = "ddz-wait-pill";
        wait.textContent = `等待 ${turnP ? turnP.nickname : "玩家"} 出牌…`;
        ctrlActions.appendChild(wait);
      }
    } else if (st.phase === "ended") {
      if (!this.isLan && typeof this.onBidModeChange === "function") {
        const nextMode = isRobMode ? "score" : "rob";
        ctrlActions.appendChild(
          makeBtn(isRobMode ? "切叫分制" : "切抢地主", "secondary", () => this.onBidModeChange(nextMode))
        );
      }
      if (this.isLan && !st.party && me && me.chips < (st.baseBet || 10) * 6) {
        ctrlActions.appendChild(makeBtn("补码", "warning", () => this.onRebuy()));
      }
      if (!this.isLan || isHost) {
        ctrlActions.appendChild(makeBtn("下一局", "primary gold", () => this.onNextHand()));
      } else {
        const wait = document.createElement("span");
        wait.className = "ddz-wait-pill";
        wait.textContent = "等待房主开启下一局…";
        ctrlActions.appendChild(wait);
      }
    }

    if (this.isLan) {
      if (typeof this.onToggleLobby === "function") {
        ctrlActions.appendChild(makeBtn(st.party ? "聚会战报" : "房间大厅", "secondary", () => this.onToggleLobby()));
      }
      if (!st.party && isHost && typeof this.onReturnLobby === "function") {
        ctrlActions.appendChild(makeBtn("换玩法", "purple", () => this.onReturnLobby()));
      }
    }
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
      (st.phase !== "bidding" && st.phase !== "playing") ||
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
      this.dom.timerPill.textContent = isMe ? `⏱ 轮到你 ${sec}s` : `⏱ 思考中 ${sec}s`;
    };
    tick();
    this.countdownTimer = setInterval(tick, 200);
  }

  render(gameState) {
    if (!gameState || !this.dom) return;
    this.state = gameState;

    if (gameState.handNo !== this.lastHandNo) {
      this.lastHandNo = gameState.handNo;
      this.selectedIds.clear();
      this.hintCursor = 0;
      this.resultDismissedHand = -1;
    }
    if (gameState.phase !== "playing") {
      this.selectedIds.clear();
    }

    const seats = gameState.seats || [];
    const myIdx = seats.findIndex((s) => s.playerId === gameState.myPlayerId);
    const pivot = myIdx >= 0 ? myIdx : 0;
    const me = seats[pivot] || null;
    // 欢乐斗地主逆时针出牌序：自己(底) -> 下家(右: +1) -> 上家(左: +2)
    const rightOpp = seats.length >= 2 ? seats[(pivot + 1) % seats.length] : null;
    const leftOpp = seats.length >= 3 ? seats[(pivot + 2) % seats.length] : null;

    // 清理已经不在手牌里的选中 ID
    if (me && Array.isArray(me.cards)) {
      const validIds = new Set(me.cards.map((c) => c && c.id).filter(Boolean));
      for (const id of Array.from(this.selectedIds)) {
        if (!validIds.has(id)) this.selectedIds.delete(id);
      }
    }

    // 顶栏信息
    const isRobMode = gameState.ddzBidMode === "rob";
    const roomPrefix = gameState.roomCode ? `房号 ${gameState.roomCode} · ` : "";
    this.dom.roomHandPill.textContent =
      gameState.handNo > 0
        ? `${roomPrefix}第 ${gameState.handNo} 局`
        : `${roomPrefix}欢乐斗地主`;
    if (this.dom.modePill) {
      this.dom.modePill.textContent = isRobMode ? "抢地主" : "叫分制";
      this.dom.modePill.className = `ddz-pill${isRobMode ? " mult-hot" : ""}`;
    }

    const mult = gameState.multiplier || 1;
    this.dom.multPill.className = `ddz-pill${mult >= 4 ? " mult-hot" : ""}`;
    if (isRobMode) {
      const robText =
        gameState.robCount > 0
          ? `抢×${gameState.robCount}`
          : gameState.landlordSeat >= 0
            ? "已叫地主"
            : "待叫地主";
      this.dom.multPill.textContent = `底分 ${formatMoney(gameState.baseBet || 10)} · ${robText} × ${mult}倍`;
    } else {
      const bidText = gameState.bidScore > 0 ? `${gameState.bidScore}分` : "待叫分";
      this.dom.multPill.textContent = `底分 ${formatMoney(gameState.baseBet || 10)} · ${bidText} × ${mult}倍`;
    }

    // 3 张底牌
    this.dom.kittyCards.innerHTML = "";
    const kitty = Array.isArray(gameState.kittyCards) && gameState.kittyCards.length > 0
      ? gameState.kittyCards
      : [{ hidden: true }, { hidden: true }, { hidden: true }];
    kitty.forEach((c) => {
      this.dom.kittyCards.appendChild(createChineseCardEl(c, "size-xs"));
    });

    // 左右对手
    this._renderOpponent(this.dom.leftSeatBox, this.dom.leftPlayed, leftOpp, gameState);
    this._renderOpponent(this.dom.rightSeatBox, this.dom.rightPlayed, rightOpp, gameState);

    // 中央最新牌型与提示
    this.dom.centerCards.innerHTML = "";
    if (gameState.lastPlay && Array.isArray(gameState.lastPlay.cards) && gameState.lastPlay.cards.length > 0) {
      gameState.lastPlay.cards.forEach((c) => {
        this.dom.centerCards.appendChild(createChineseCardEl(c, "size-sm"));
      });
    }
    this.dom.statusMsg.textContent = gameState.message || "";

    // 触发炫酷牌型横幅（每次新事件触发一次）
    if (gameState.lastEvent) {
      const ev = gameState.lastEvent;
      const sig = `${gameState.handNo}_${ev.type}_${ev.seatIndex ?? ""}_${ev.play ? ev.play.type + ev.play.mainRank + ev.play.count : ""}_${ev.isSpring ? 1 : 0}`;
      if (sig !== this.lastEventSig) {
        this.lastEventSig = sig;
        if (ev.type === "ddz_play" && ev.play) {
          const banner = getPlayBannerText(ev.play);
          if (banner) this._showFxBanner(banner.text, banner.cls);
        } else if (ev.type === "hand_ended" && ev.isSpring) {
          this._showFxBanner("🌸 春天 ×2!!", "spring");
        }
      }
    }

    // 结算浮卡
    if (gameState.phase === "ended" && this.resultDismissedHand !== gameState.handNo) {
      this.dom.resultCard.innerHTML = "";
      const title = document.createElement("div");
      title.className = "ddz-result-title";
      title.textContent =
        gameState.winnerSide === "landlord" ? "👑 地主获胜！" : "🌾 农民阵营获胜！";
      const sub = document.createElement("div");
      sub.className = "ddz-result-sub";
      const tags = [
        gameState.ddzBidMode === "rob"
          ? `抢地主 ${gameState.robCount || 0}次`
          : `叫分 ${gameState.bidScore || 1}分`,
        `总倍数 ×${gameState.multiplier || 1}`,
      ];
      if (gameState.bombCount > 0) tags.push(`炸弹 ${gameState.bombCount}个`);
      if (gameState.isSpring) tags.push("🌸 春天 ×2");
      sub.textContent = tags.join(" · ");

      const rows = document.createElement("div");
      rows.className = "ddz-result-rows";
      seats.forEach((s) => {
        const row = document.createElement("div");
        row.className = "ddz-result-row";
        const leftTxt = document.createElement("span");
        const roleIco = s.role === "landlord" || s.isLandlord ? "👑" : "🌾";
        leftTxt.textContent = `${roleIco} ${s.nickname}`;
        const rightTxt = document.createElement("span");
        const d = Number(s.deltaChips) || 0;
        rightTxt.className = d >= 0 ? "gain" : "loss";
        rightTxt.textContent = d >= 0 ? `+${formatMoney(d)}` : `-${formatMoney(Math.abs(d))}`;
        row.append(leftTxt, rightTxt);
        rows.appendChild(row);
      });
      this.dom.resultCard.append(title, sub, rows);
      this.dom.resultCard.classList.remove("hidden");
    } else {
      this.dom.resultCard.classList.add("hidden");
    }

    // 自己已出的牌
    this.dom.myPlayed.innerHTML = "";
    if (me) {
      if (Array.isArray(me.lastPlayedCards) && me.lastPlayedCards.length > 0) {
        me.lastPlayedCards.forEach((c) => {
          this.dom.myPlayed.appendChild(createChineseCardEl(c, "size-sm"));
        });
      } else if (me.actionText && (gameState.phase === "bidding" || me.lastAction === "不出")) {
        const tag = document.createElement("span");
        tag.className = `ddz-action-tag${me.actionText === "不出" || me.actionText === "不叫" || me.actionText === "不抢" ? " pass" : ""}`;
        tag.textContent = me.actionText;
        this.dom.myPlayed.appendChild(tag);
      }
    }

    // 底部自己信息条 & 扇形手牌
    this._renderMyBar();
    this.dom.handFan.innerHTML = "";
    if (me && Array.isArray(me.cards)) {
      me.cards.forEach((c) => {
        const cardEl = createChineseCardEl(c, "");
        if (c && c.id && this.selectedIds.has(c.id)) {
          cardEl.classList.add("selected");
        }
        this.dom.handFan.appendChild(cardEl);
      });
    }
    this._syncControlsPlacement();
    this._applyDynamicFanOverlap();
    this._renderControls();
    this._syncCountdown();
  }

  destroy() {
    clearTimeout(this.fxTimer);
    if (this.countdownTimer) clearInterval(this.countdownTimer);
    this.countdownTimer = null;
    if (typeof window !== "undefined") {
      window.removeEventListener("pointermove", this._onPointerMove);
      window.removeEventListener("pointerup", this._onPointerUp);
      window.removeEventListener("pointercancel", this._onPointerUp);
      window.removeEventListener("resize", this._onResize);
      window.removeEventListener("orientationchange", this._onResize);
    }
    if (this.dom && this.dom.ctrlRoot && this.controlsEl && this.dom.ctrlRoot.parentNode !== this.controlsEl) {
      this.controlsEl.appendChild(this.dom.ctrlRoot);
    }
    if (this.tableEl) this.tableEl.innerHTML = "";
    if (this.controlsEl) this.controlsEl.innerHTML = "";
    this.dom = null;
    this.state = null;
  }
}

/* =========================================================
   单机欢乐斗地主外壳控制器（兼容 CasinoShell { init, destroy, reset }）
   ========================================================= */
export const OfflineDoudizhuGame = (function () {
  let engine = null;
  let view = null;
  let active = false;
  let aiTimer = null;
  let lastAlertedMap = new Map();

  function clearAiTimer() {
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
  }

  function playSfxForState(state, prevPhase) {
    const s = getSound();
    if (!s || !state) return;
    const ev = state.lastEvent;
    if (!ev) return;

    if (ev.type === "hand_started" || ev.type === "ddz_redeal") {
      lastAlertedMap.clear();
      s.playShuffle();
    } else if (ev.type === "ddz_bid") {
      s.playDdzBid(ev.bid);
    } else if (ev.type === "ddz_landlord_appointed") {
      s.playDdzBid(3);
    } else if (ev.type === "ddz_pass") {
      s.playDdzPass();
    } else if (ev.type === "ddz_play" && ev.play) {
      s.playDdzPlay(ev.play.type);
      const actor = (state.seats || []).find((p) => p.seatIndex === ev.seatIndex);
      if (actor && actor.cardCount > 0 && actor.cardCount <= 2) {
        const prevCnt = lastAlertedMap.get(actor.playerId);
        if (prevCnt !== actor.cardCount) {
          lastAlertedMap.set(actor.playerId, actor.cardCount);
          setTimeout(() => {
            const snd = getSound();
            if (active && snd) snd.playDdzAlert();
          }, 220);
        }
      }
    } else if (ev.type === "hand_ended" && prevPhase && prevPhase !== "ended") {
      const meWon = (ev.winners || []).some((w) => w.playerId === state.myPlayerId);
      if (meWon) s.playDdzWin(Boolean(ev.isSpring));
      else s.playDdzLose();
      if (window.ProfileClient && typeof window.ProfileClient.reportOfflineHandResult === "function") {
        const me = (state.seats || []).find((p) => p.playerId === state.myPlayerId);
        window.ProfileClient.reportOfflineHandResult({
          gameType: "doudizhu",
          delta: Math.round((me && me.lastDelta) || 0),
          won: meWon,
          tags: [],
        });
      }
    }
  }

  function updateTopStats(state) {
    if (!active || !window.CasinoShell || !state) return;
    const me = (state.seats || []).find((s) => s.playerId === state.myPlayerId);
    const chipsText = me ? formatMoney(me.chips) : "$1,000";
    const infoText =
      state.handNo > 0
        ? `第${state.handNo}局 ×${state.multiplier || 1}`
        : "3人茶馆 · 单机";
    window.CasinoShell.setStats("茶馆积分 SCORE", chipsText, "欢乐斗地主 DDZ", infoText);
  }

  function renderAndSchedule(prevPhase = null) {
    if (!active || !engine || !view) return;
    const st = engine.getView();
    view.render(st);
    window.CasinoShell.saveTable("doudizhu", { ...engine.state, nextBidMode: engine.ddzBidMode });
    if (prevPhase || st.phase !== "ended") playSfxForState(st, prevPhase);
    updateTopStats(st);

    clearAiTimer();
    if (engine.isAITurn()) {
      aiTimer = setTimeout(() => {
        if (!active || !engine) return;
        const before = engine.state.phase;
        engine.stepAI();
        renderAndSchedule(before);
      }, 720);
    }
  }

  function handleAction(action, payload) {
    if (!active || !engine) return;
    try {
      const before = engine.state.phase;
      engine.applyAction(engine.humanPlayerId, action, payload);
      renderAndSchedule(before);
    } catch (err) {
      showToast(err.message || "出牌不合法", 2200);
    }
  }

  function handleNextHand() {
    if (!active || !engine) return;
    clearAiTimer();
    const before = engine.state.phase;
    engine.startHand();
    renderAndSchedule(before);
  }

  function handleBidModeChange(nextMode) {
    if (!active || !engine) return;
    clearAiTimer();
    engine.setBidMode(nextMode);
    const s = getSound();
    if (s) s.playClick();
    showToast(nextMode === "rob" ? "已切换为「抢地主」模式（下局生效）" : "已切换为「叫分制」模式（下局生效）", 2000);
    renderAndSchedule(null);
  }

  function init(saved) {
    active = true;
    {
      engine = new OfflineDoudizhuEngine({ baseBet: 10, startingChips: 1000, ddzBidMode: "rob" });
    }
    if (saved) {
      restoreEngine(engine, saved);
    }
    const tableEl = document.getElementById("doudizhu-table-host");
    const controlsEl = document.getElementById("doudizhu-controls");
    if (view) view.destroy();
    view = new DoudizhuView({
      tableEl,
      controlsEl,
      onAction: handleAction,
      onNextHand: handleNextHand,
      onBidModeChange: handleBidModeChange,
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
    if (!engine) engine = new OfflineDoudizhuEngine({ baseBet: 10, startingChips: 1000 });
    engine.reset();
    engine.startHand();
    if (active) renderAndSchedule(null);
  }

  return { init, destroy, reset };
})();

export default DoudizhuView;
