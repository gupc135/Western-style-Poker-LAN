import { restoreEngine } from "../shared/engineResume.js";
/**
 * 升级 80 分（双升 4人2v2）牌桌视图（单机 + 局域网联机共用渲染器 · v2.3）
 *
 * 导出：
 * - TractorView：可挂载视图类，4方2v2玉翠茶馆牌桌 + 2行自适应手牌（竖屏<=640px零挤压）+ 亮主/埋底/上一墩浮层
 * - OfflineTractorGame：实现 { init, destroy, reset } 外壳接口的单机升级 80 分控制器
 */

import {
  OfflineTractorEngine,
  TRC_LEVEL_LABELS,
  isTractorTrump,
  classifyTractorPlay,
  validateTractorFollow,
  findTractorHint,
  chooseTractorBury,
} from "./tractorCore.js";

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

function isPortraitNarrow() {
  if (typeof window === "undefined") return false;
  return (window.innerWidth || 1024) <= 640;
}

function formatTrumpLabel(trumpSuit) {
  if (!trumpSuit) return "待亮主";
  if (trumpSuit === "NT") return "无主";
  return `主: ${trumpSuit}`;
}

function createTractorCardEl(card, sizeClass = "", levelRank = 2, trumpSuit = null) {
  const el = document.createElement("div");
  if (!card || card.hidden || (!card.label && !card.rank)) {
    el.className = `zh-card is-back${sizeClass ? " " + sizeClass : ""}`;
    const inner = document.createElement("div");
    inner.className = "zh-card-back-inner";
    inner.textContent = "升";
    el.appendChild(inner);
    return el;
  }

  const label = String(card.label ?? card.rank ?? "");
  const suit = String(card.suit ?? "");
  const isSmallJoker = card.value === 16 || label === "小王";
  const isBigJoker = card.value === 17 || label === "大王";
  const isRed = isBigJoker || card.color === "red" || suit === "♥" || suit === "♦";
  const isTrump = isTractorTrump(card, levelRank, trumpSuit);
  const isPoint = card.value === 5 || card.value === 10 || card.value === 13;

  const classes = ["zh-card", "trc-card"];
  if (sizeClass) classes.push(sizeClass);
  if (isBigJoker) classes.push("joker-big", "red");
  else if (isSmallJoker) classes.push("joker-small");
  else if (isRed) classes.push("red");
  if (isTrump) classes.push("trc-is-trump");
  if (isPoint) classes.push("trc-point-card");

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

  if (isTrump) {
    const tag = document.createElement("span");
    tag.className = "trc-trump-tag";
    tag.textContent = "主";
    el.appendChild(tag);
  }

  const center = document.createElement("div");
  center.className = "zh-card-center";
  center.textContent = isBigJoker ? "👑" : isSmallJoker ? "🃏" : suit;

  el.append(corner, center);
  return el;
}

export class TractorView {
  constructor(options = {}) {
    this.tableEl = options.tableEl;
    this.controlsEl = options.controlsEl;
    this.onAction = options.onAction || (() => {});
    this.onNextHand = options.onNextHand || (() => {});
    this.onRebuy = options.onRebuy || (() => {});
    this.onToggleLobby = options.onToggleLobby || null;
    this.onReturnLobby = options.onReturnLobby || null;
    this.isLan = Boolean(options.isLan);
    this.isHostFn = options.isHostFn || (() => true);
    this.getServerNow = options.getServerNow || (() => Date.now());

    this.state = null;
    this.selectedIds = new Set();
    this.showLastTrick = false;
    this.lastHandNo = -1;
    this.resultDismissedHand = -1;
    this.countdownTimer = null;
    this._onResize = () => {
      if (this.state) this.render(this.state);
      this._applyDynamicRowOverlap();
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
    root.className = "chinese-table trc-table";

    // 顶栏
    const topbar = document.createElement("div");
    topbar.className = "ddz-topbar trc-topbar";

    const infoLeft = document.createElement("div");
    infoLeft.className = "ddz-info-left";
    const handPill = document.createElement("span");
    handPill.className = "ddz-pill";
    handPill.textContent = "升级 80 分 · 打2";
    const trumpBadge = document.createElement("span");
    trumpBadge.className = "ddz-pill trc-trump-pill";
    trumpBadge.textContent = "待亮主";
    const timerPill = document.createElement("span");
    timerPill.className = "zh-timer-pill hidden";
    infoLeft.append(handPill, trumpBadge, timerPill);

    const scorePill = document.createElement("span");
    scorePill.className = "ddz-pill trc-score-pill";
    scorePill.textContent = "闲家抓分 0 / 80";

    const infoRight = document.createElement("div");
    infoRight.className = "ddz-info-right";
    const lastTrickBtn = document.createElement("button");
    lastTrickBtn.type = "button";
    lastTrickBtn.className = "ddz-pill trc-last-trick-btn";
    lastTrickBtn.textContent = "上一墩";
    lastTrickBtn.addEventListener("click", () => {
      this.showLastTrick = !this.showLastTrick;
      this._renderLastTrickOverlay();
    });
    infoRight.appendChild(lastTrickBtn);

    topbar.append(infoLeft, scorePill, infoRight);

    // 上方对家（队友 +2）
    const partnerZone = document.createElement("div");
    partnerZone.className = "trc-partner-zone";
    const partnerCard = document.createElement("div");
    partnerCard.className = "ddz-opp-card trc-seat-card";
    partnerZone.appendChild(partnerCard);

    // 中部三栏：西家(+3) | 中央出牌竞技场 | 东家(+1)
    const middle = document.createElement("div");
    middle.className = "ddz-middle trc-middle";

    const leftCol = document.createElement("div");
    leftCol.className = "ddz-opp-col left";
    const leftSeat = document.createElement("div");
    leftSeat.className = "ddz-opp-card trc-seat-card";
    leftCol.appendChild(leftSeat);

    const arena = document.createElement("div");
    arena.className = "ddz-arena trc-arena";
    const trickGrid = document.createElement("div");
    trickGrid.className = "trc-trick-grid";
    const slotTop = document.createElement("div");
    slotTop.className = "trc-trick-slot top ddz-played-overlap";
    const slotLeft = document.createElement("div");
    slotLeft.className = "trc-trick-slot left ddz-played-overlap";
    const slotRight = document.createElement("div");
    slotRight.className = "trc-trick-slot right ddz-played-overlap";
    const slotBottom = document.createElement("div");
    slotBottom.className = "trc-trick-slot bottom ddz-played-overlap";
    trickGrid.append(slotTop, slotLeft, slotRight, slotBottom);

    const statusMsg = document.createElement("div");
    statusMsg.className = "ddz-status-msg trc-status-msg";
    statusMsg.textContent = "点击下方「开始牌局」开启升级 80 分";
    arena.append(trickGrid, statusMsg);

    const rightCol = document.createElement("div");
    rightCol.className = "ddz-opp-col right";
    const rightSeat = document.createElement("div");
    rightSeat.className = "ddz-opp-card trc-seat-card";
    rightCol.appendChild(rightSeat);

    middle.append(leftCol, arena, rightCol);

    // 上一墩回看浮层
    const lastTrickOverlay = document.createElement("div");
    lastTrickOverlay.className = "trc-last-trick-overlay hidden";
    lastTrickOverlay.addEventListener("click", () => {
      this.showLastTrick = false;
      lastTrickOverlay.classList.add("hidden");
    });

    // 结算浮卡
    const resultCard = document.createElement("div");
    resultCard.className = "ddz-result-card trc-result-card hidden";
    resultCard.title = "点击收起结算横幅";
    resultCard.addEventListener("click", () => {
      if (this.state) this.resultDismissedHand = this.state.handNo;
      resultCard.classList.add("hidden");
    });

    // 底部自己区域：身份栏 + 1/2行自适应手牌
    const myZone = document.createElement("div");
    myZone.className = "ddz-my-zone trc-my-zone";

    const myBar = document.createElement("div");
    myBar.className = "ddz-my-bar trc-my-bar";

    const handRows = document.createElement("div");
    handRows.className = "trc-hand-rows";
    handRows.addEventListener("click", (e) => {
      const cardEl = e.target && e.target.closest && e.target.closest(".zh-card[data-card-id]");
      if (!cardEl || !handRows.contains(cardEl)) return;
      if (!this.state || (this.state.phase !== "playing" && this.state.phase !== "burying")) return;
      const id = cardEl.dataset.cardId;
      if (!id) return;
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
    });

    myZone.append(myBar, handRows);
    root.append(topbar, partnerZone, middle, lastTrickOverlay, resultCard, myZone);
    this.tableEl.appendChild(root);

    // 底部控制栏
    const ctrlRoot = document.createElement("div");
    ctrlRoot.className = "ddz-controls trc-controls";
    const ctrlMeta = document.createElement("div");
    ctrlMeta.className = "ddz-controls-meta";
    const ctrlActions = document.createElement("div");
    ctrlActions.className = "ddz-controls-actions";
    ctrlRoot.append(ctrlMeta, ctrlActions);
    this.controlsEl.appendChild(ctrlRoot);

    this.dom = {
      root,
      handPill,
      trumpBadge,
      timerPill,
      scorePill,
      lastTrickBtn,
      partnerCard,
      leftSeat,
      rightSeat,
      slotTop,
      slotLeft,
      slotRight,
      slotBottom,
      statusMsg,
      lastTrickOverlay,
      resultCard,
      myBar,
      handRows,
      ctrlMeta,
      ctrlActions,
    };
  }

  _getMySeat() {
    if (!this.state || !Array.isArray(this.state.seats)) return null;
    return this.state.seats.find((s) => s.playerId === this.state.myPlayerId) || this.state.seats[0] || null;
  }

  _getSelectedCards() {
    const me = this._getMySeat();
    if (!me || !Array.isArray(me.cards)) return [];
    return me.cards.filter((c) => c && c.id && this.selectedIds.has(c.id));
  }

  _syncHandSelectionDom() {
    if (!this.dom || !this.dom.handRows) return;
    const nodes = this.dom.handRows.querySelectorAll(".zh-card[data-card-id]");
    nodes.forEach((n) => {
      n.classList.toggle("selected", this.selectedIds.has(n.dataset.cardId));
    });
  }

  _evaluatePlaySelection() {
    const st = this.state;
    const me = this._getMySeat();
    const selected = this._getSelectedCards();
    if (!st || !me || selected.length === 0) {
      return { valid: false, reason: "", count: 0 };
    }
    const check = validateTractorFollow(
      selected,
      me.cards || [],
      st.leadPlay || null,
      st.levelRank || 2,
      st.trumpSuit || null
    );
    const cls = classifyTractorPlay(selected, st.levelRank || 2, st.trumpSuit || null);
    return {
      valid: check.valid,
      reason: check.reason,
      count: selected.length,
      typeName: cls
        ? cls.type === "single"
          ? "单张"
          : cls.type === "pair"
            ? "对子"
            : `${cls.pairCount}连拖拉机`
        : "垫牌",
    };
  }

  _renderOpponentCard(boxEl, seat, state) {
    boxEl.innerHTML = "";
    if (!seat) return;
    const isTurn =
      (state.phase === "calling" || state.phase === "burying" || state.phase === "playing") &&
      state.turnSeat === seat.seatIndex;
    boxEl.className = `ddz-opp-card trc-seat-card${isTurn ? " active" : ""}${seat.winner ? " winner" : ""}`;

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

    if (seat.isBanker) {
      const b = document.createElement("span");
      b.className = "ddz-role-badge landlord";
      b.textContent = "庄家";
      nameRow.appendChild(b);
    }
    if (seat.isPartner) {
      const p = document.createElement("span");
      p.className = "ddz-role-badge peasant";
      p.textContent = "队友";
      nameRow.appendChild(p);
    }

    const chipsEl = document.createElement("div");
    chipsEl.className = "ddz-chips";
    chipsEl.textContent = formatMoney(seat.chips);
    meta.append(nameRow, chipsEl);
    head.append(av, meta);

    const foot = document.createElement("div");
    foot.className = "ddz-opp-foot";
    const cnt = document.createElement("span");
    cnt.className = "ddz-count-badge";
    cnt.textContent = `${seat.cardCount ?? 0} 张`;
    foot.appendChild(cnt);

    if (seat.actionText) {
      const tag = document.createElement("span");
      const deltaCls =
        state.phase === "ended"
          ? seat.deltaChips > 0
            ? " gain"
            : seat.deltaChips < 0
              ? " loss"
              : ""
          : seat.actionText === "不亮"
            ? " pass"
            : "";
      tag.className = `ddz-action-tag${deltaCls}`;
      tag.textContent = seat.actionText;
      foot.appendChild(tag);
    }

    boxEl.append(head, foot);
  }

  _renderTrickSlot(slotEl, entry, state) {
    slotEl.innerHTML = "";
    if (!entry || !Array.isArray(entry.cards) || entry.cards.length === 0) return;
    entry.cards.forEach((c) => {
      slotEl.appendChild(createTractorCardEl(c, "size-xs", state.levelRank, state.trumpSuit));
    });
    if (entry.isRuff) {
      const badge = document.createElement("span");
      badge.className = "ddz-action-tag trc-ruff-badge";
      badge.textContent = "毙!";
      slotEl.appendChild(badge);
    }
  }

  _renderLastTrickOverlay() {
    const ov = this.dom.lastTrickOverlay;
    if (!this.showLastTrick || !this.state || !this.state.lastTrick) {
      ov.classList.add("hidden");
      return;
    }
    const lt = this.state.lastTrick;
    ov.innerHTML = "";
    const title = document.createElement("div");
    title.className = "ddz-result-title";
    title.textContent = `上一墩（第 ${lt.trickNo} 墩）· ${lt.winnerNickname} 胜${lt.points > 0 ? ` +${lt.points}分` : ""}`;
    ov.appendChild(title);

    const list = document.createElement("div");
    list.className = "trc-last-trick-list";
    (lt.entries || []).forEach((e) => {
      const row = document.createElement("div");
      row.className = "trc-last-trick-row";
      const nm = document.createElement("span");
      nm.className = "trc-lt-name";
      nm.textContent = e.nickname;
      const cardsWrap = document.createElement("div");
      cardsWrap.className = "trc-lt-cards";
      (e.cards || []).forEach((c) => {
        cardsWrap.appendChild(createTractorCardEl(c, "size-xs", this.state.levelRank, this.state.trumpSuit));
      });
      row.append(nm, cardsWrap);
      list.appendChild(row);
    });
    ov.appendChild(list);
    ov.classList.remove("hidden");
  }

  _renderMyBar() {
    if (!this.dom || !this.dom.myBar || !this.state) return;
    const me = this._getMySeat();
    const bar = this.dom.myBar;
    bar.innerHTML = "";
    if (!me) return;

    const isMyTurn = Boolean(this.state.legalActions && this.state.legalActions.isMyTurn);
    bar.className = `ddz-my-bar trc-my-bar${isMyTurn ? " active" : ""}`;

    const idSpan = document.createElement("span");
    idSpan.textContent = `${me.avatar || "🤠"} ${me.nickname}`;
    bar.appendChild(idSpan);

    if (me.isBanker) {
      const b = document.createElement("span");
      b.className = "ddz-role-badge landlord";
      b.textContent = "庄家";
      bar.appendChild(b);
    }

    const chipSpan = document.createElement("span");
    chipSpan.className = "ddz-chips";
    chipSpan.textContent = formatMoney(me.chips);
    bar.appendChild(chipSpan);

    const cntSpan = document.createElement("span");
    cntSpan.style.opacity = "0.84";
    cntSpan.textContent = `手牌 ${me.cardCount ?? (me.cards ? me.cards.length : 0)} 张`;
    bar.appendChild(cntSpan);

    if (this.state.phase === "burying" && isMyTurn) {
      const selInfo = document.createElement("span");
      const ok = this.selectedIds.size === 8;
      selInfo.className = `ddz-sel-preview ${ok ? "valid" : "invalid"}`;
      selInfo.textContent = `已选底牌 ${this.selectedIds.size} / 8`;
      bar.appendChild(selInfo);
    } else if (this.state.phase === "playing" && this.selectedIds.size > 0) {
      const ev = this._evaluatePlaySelection();
      const selInfo = document.createElement("span");
      selInfo.className = `ddz-sel-preview ${ev.valid ? "valid" : "invalid"}`;
      selInfo.textContent = ev.valid
        ? `已选：${ev.typeName} (${ev.count}张)`
        : `${ev.reason || "牌型不符"} (${ev.count}张)`;
      bar.appendChild(selInfo);
    }
  }

  _applyDynamicRowOverlap() {
    if (!this.dom || !this.dom.handRows) return;
    const rows = this.dom.handRows.querySelectorAll(".trc-hand-row");
    rows.forEach((rowEl) => {
      const count = rowEl.children.length;
      if (count <= 1) {
        rowEl.style.setProperty("--trc-overlap", "0px");
        return;
      }
      const first = rowEl.children[0];
      const cardW = first ? first.getBoundingClientRect().width || 38 : 38;
      const availW = Math.max(220, (rowEl.clientWidth || this.dom.handRows.clientWidth || 340) - 12);
      const maxStep = Math.round(cardW * 0.78);
      const fitStep = Math.floor((availW - cardW) / (count - 1));
      const step = Math.max(14, Math.min(maxStep, fitStep));
      const marginLeft = Math.min(-2, step - cardW);
      rowEl.style.setProperty("--trc-overlap", `${marginLeft}px`);
    });
  }

  _renderHandRows(me, state) {
    const container = this.dom.handRows;
    container.innerHTML = "";
    const cards = me && Array.isArray(me.cards) ? me.cards : [];
    if (cards.length === 0) return;

    const twoRows = isPortraitNarrow() || cards.length > 18;
    const rows = twoRows
      ? [cards.slice(0, Math.ceil(cards.length / 2)), cards.slice(Math.ceil(cards.length / 2))]
      : [cards];

    rows.forEach((rowCards) => {
      const rowEl = document.createElement("div");
      rowEl.className = "trc-hand-row";
      rowCards.forEach((c) => {
        const cardEl = createTractorCardEl(c, "", state.levelRank, state.trumpSuit);
        if (c && c.id && this.selectedIds.has(c.id)) {
          cardEl.classList.add("selected");
        }
        rowEl.appendChild(cardEl);
      });
      container.appendChild(rowEl);
    });
    this._applyDynamicRowOverlap();
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => this._applyDynamicRowOverlap());
    }
  }

  _renderControls(me, state) {
    const { ctrlMeta, ctrlActions } = this.dom;
    ctrlMeta.innerHTML = "";
    ctrlActions.innerHTML = "";

    const legal = state.legalActions || {};
    const isHost = Boolean(this.isHostFn(state));

    const makeBtn = (text, cls, onClick, disabled = false) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `action-btn ${cls}`;
      btn.textContent = text;
      btn.disabled = disabled;
      btn.addEventListener("click", onClick);
      return btn;
    };

    const lvText = state.levelLabel || TRC_LEVEL_LABELS[state.levelRank] || "2";
    const metaHint = document.createElement("span");
    metaHint.className = "hud-hint";
    metaHint.textContent =
      state.handNo > 0
        ? `第 ${state.handNo} 局 · 打 ${lvText} · ${formatTrumpLabel(state.trumpSuit)} · 闲家 ${state.defenderPoints || 0}/80`
        : `升级 80 分（双升）· 4人 2v2 · 底分 ${formatMoney(state.baseBet || 10)}`;
    ctrlMeta.appendChild(metaHint);

    if (state.phase === "idle") {
      if (!this.isLan || isHost) {
        ctrlActions.appendChild(makeBtn("开始牌局", "primary gold", () => this.onNextHand()));
      } else {
        const wait = document.createElement("span");
        wait.className = "ddz-wait-pill";
        wait.textContent = "等待房主开始牌局…";
        ctrlActions.appendChild(wait);
      }
    } else if (state.phase === "calling") {
      if (legal.isMyTurn) {
        const suits = Array.isArray(legal.callableSuits) ? legal.callableSuits : [];
        suits.forEach((s) => {
          ctrlActions.appendChild(
            makeBtn(`亮主 ${s}`, "primary gold", () => this.onAction("call", { suit: s }))
          );
        });
        ctrlActions.appendChild(
          makeBtn("不亮主", "secondary", () => this.onAction("pass", {}))
        );
      } else {
        const turnP = (state.seats || []).find((s) => s.seatIndex === state.turnSeat);
        const wait = document.createElement("span");
        wait.className = "ddz-wait-pill";
        wait.textContent = `等待 ${turnP ? turnP.nickname : "玩家"} 亮主…`;
        ctrlActions.appendChild(wait);
      }
    } else if (state.phase === "burying") {
      if (legal.isMyTurn) {
        const count = this.selectedIds.size;
        ctrlActions.appendChild(
          makeBtn("智能选底", "accent", () => {
            const suggested =
              Array.isArray(legal.suggestedBuryIds) && legal.suggestedBuryIds.length === 8
                ? legal.suggestedBuryIds
                : chooseTractorBury((me && me.cards) || [], state.levelRank, state.trumpSuit, 8);
            this.selectedIds = new Set(suggested);
            const s = getSound();
            if (s) s.playClick();
            this._syncHandSelectionDom();
            this._renderMyBar();
            this._renderControls(me, state);
          })
        );
        ctrlActions.appendChild(
          makeBtn(
            `确认埋底 (${count}/8)`,
            "primary gold",
            () => {
              if (this.selectedIds.size !== 8) {
                showToast("必须恰好选择 8 张底牌", 2000);
                return;
              }
              const ids = Array.from(this.selectedIds);
              this.selectedIds.clear();
              this.onAction("bury", { cardIds: ids });
            },
            count !== 8
          )
        );
      } else {
        const turnP = (state.seats || []).find((s) => s.seatIndex === state.turnSeat);
        const wait = document.createElement("span");
        wait.className = "ddz-wait-pill";
        wait.textContent = `等待庄家 ${turnP ? turnP.nickname : ""} 埋底…`;
        ctrlActions.appendChild(wait);
      }
    } else if (state.phase === "playing") {
      if (legal.isMyTurn) {
        const ev = this._evaluatePlaySelection();
        ctrlActions.appendChild(
          makeBtn("提示", "accent", () => {
            const hint =
              Array.isArray(legal.hintCardIds) && legal.hintCardIds.length > 0
                ? legal.hintCardIds
                : findTractorHint((me && me.cards) || [], state.leadPlay, state.levelRank, state.trumpSuit);
            if (!hint || hint.length === 0) {
              showToast("暂无可用提示", 1800);
              return;
            }
            this.selectedIds = new Set(hint);
            const s = getSound();
            if (s) s.playClick();
            this._syncHandSelectionDom();
            this._renderMyBar();
            this._renderControls(me, state);
          })
        );
        ctrlActions.appendChild(
          makeBtn(
            "重选",
            "secondary",
            () => {
              this.selectedIds.clear();
              this._syncHandSelectionDom();
              this._renderMyBar();
              this._renderControls(me, state);
            },
            this.selectedIds.size === 0
          )
        );
        ctrlActions.appendChild(
          makeBtn(
            "出牌",
            "primary gold",
            () => {
              if (!ev.valid) {
                showToast(ev.reason || "不符合出牌规则", 2200);
                return;
              }
              const ids = Array.from(this.selectedIds);
              this.selectedIds.clear();
              this.onAction("play", { cardIds: ids });
            },
            !ev.valid
          )
        );
      } else {
        const turnP = (state.seats || []).find((s) => s.seatIndex === state.turnSeat);
        const wait = document.createElement("span");
        wait.className = "ddz-wait-pill";
        wait.textContent = `等待 ${turnP ? turnP.nickname : "玩家"} 出牌…`;
        ctrlActions.appendChild(wait);
      }
    } else if (state.phase === "ended") {
      if (this.isLan && me && me.chips < (state.baseBet || 10) * 4) {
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

    if (state.lastTrick) {
      ctrlActions.appendChild(
        makeBtn(this.showLastTrick ? "隐藏上墩" : "上一墩", "secondary", () => {
          this.showLastTrick = !this.showLastTrick;
          this._renderLastTrickOverlay();
          this._renderControls(me, state);
        })
      );
    }

    if (this.isLan) {
      if (typeof this.onToggleLobby === "function") {
        ctrlActions.appendChild(makeBtn("房间大厅", "secondary", () => this.onToggleLobby()));
      }
      if (isHost && typeof this.onReturnLobby === "function") {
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
      (st.phase !== "calling" && st.phase !== "burying" && st.phase !== "playing") ||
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
      this.resultDismissedHand = -1;
      this.showLastTrick = false;
    }
    if (gameState.phase !== "playing" && gameState.phase !== "burying") {
      this.selectedIds.clear();
    }

    const seats = gameState.seats || [];
    const myIdx = seats.findIndex((s) => s.playerId === gameState.myPlayerId);
    const pivot = myIdx >= 0 ? myIdx : 0;
    const me = seats[pivot] || null;
    const rightSeat = seats.length >= 2 ? seats[(pivot + 1) % seats.length] : null;
    const partnerSeat = seats.length >= 3 ? seats[(pivot + 2) % seats.length] : null;
    const leftSeat = seats.length >= 4 ? seats[(pivot + 3) % seats.length] : null;

    if (me && Array.isArray(me.cards)) {
      const validIds = new Set(me.cards.map((c) => c && c.id).filter(Boolean));
      for (const id of Array.from(this.selectedIds)) {
        if (!validIds.has(id)) this.selectedIds.delete(id);
      }
    }

    // 顶栏信息
    const lvText = gameState.levelLabel || TRC_LEVEL_LABELS[gameState.levelRank] || "2";
    const roomPrefix = gameState.roomCode ? `房号 ${gameState.roomCode} · ` : "";
    this.dom.handPill.textContent =
      gameState.handNo > 0
        ? `${roomPrefix}第 ${gameState.handNo} 局 · 打 ${lvText}`
        : `${roomPrefix}升级 80 分 · 打 ${lvText}`;
    this.dom.trumpBadge.textContent = formatTrumpLabel(gameState.trumpSuit);
    const pts = Number(gameState.defenderPoints) || 0;
    this.dom.scorePill.className = `ddz-pill trc-score-pill${pts >= 80 ? " mult-hot" : ""}`;
    this.dom.scorePill.textContent = `闲家抓分 ${pts} / 80`;
    this.dom.lastTrickBtn.disabled = !gameState.lastTrick;

    // 4 方座位
    this._renderOpponentCard(this.dom.partnerCard, partnerSeat, gameState);
    this._renderOpponentCard(this.dom.leftSeat, leftSeat, gameState);
    this._renderOpponentCard(this.dom.rightSeat, rightSeat, gameState);

    // 中央当前墩出牌
    const trickBySeat = new Map((gameState.currentTrick || []).map((e) => [e.seatIndex, e]));
    this._renderTrickSlot(this.dom.slotTop, partnerSeat ? trickBySeat.get(partnerSeat.seatIndex) : null, gameState);
    this._renderTrickSlot(this.dom.slotLeft, leftSeat ? trickBySeat.get(leftSeat.seatIndex) : null, gameState);
    this._renderTrickSlot(this.dom.slotRight, rightSeat ? trickBySeat.get(rightSeat.seatIndex) : null, gameState);
    this._renderTrickSlot(this.dom.slotBottom, me ? trickBySeat.get(me.seatIndex) : null, gameState);
    this.dom.statusMsg.textContent = gameState.message || "";

    // 上一墩浮层
    this._renderLastTrickOverlay();

    // 结算浮卡
    if (gameState.phase === "ended" && this.resultDismissedHand !== gameState.handNo) {
      this.dom.resultCard.innerHTML = "";
      const title = document.createElement("div");
      title.className = "ddz-result-title";
      title.textContent = gameState.winnerTeam === 0 ? "🏆 南北队获胜！" : "🏆 东西队获胜！";

      const sub = document.createElement("div");
      sub.className = "ddz-result-sub";
      const levels = Array.isArray(gameState.teamLevels) ? gameState.teamLevels : [2, 2];
      const lv0 = TRC_LEVEL_LABELS[levels[0]] || levels[0];
      const lv1 = TRC_LEVEL_LABELS[levels[1]] || levels[1];
      sub.textContent = [
        `闲家抓分 ${gameState.defenderPoints || 0}`,
        `底牌分 ${gameState.kittyPoints || 0}×${gameState.kittyMultiplier || 1}`,
        `升 ${gameState.levelGain || 0} 级`,
        `新级数 南北${lv0}/东西${lv1}`,
      ].join(" · ");

      const rows = document.createElement("div");
      rows.className = "ddz-result-rows";
      seats.forEach((s) => {
        const row = document.createElement("div");
        row.className = "ddz-result-row";
        const l = document.createElement("span");
        l.textContent = `${s.team === 0 ? "南北" : "东西"} · ${s.nickname}`;
        const r = document.createElement("span");
        const d = Number(s.deltaChips) || 0;
        r.className = d >= 0 ? "gain" : "loss";
        r.textContent = d >= 0 ? `+${formatMoney(d)}` : `-${formatMoney(Math.abs(d))}`;
        row.append(l, r);
        rows.appendChild(row);
      });

      this.dom.resultCard.append(title, sub, rows);
      this.dom.resultCard.classList.remove("hidden");
    } else {
      this.dom.resultCard.classList.add("hidden");
    }

    // 底部自己信息条 + 1/2 行自适应手牌
    this._renderMyBar();
    this._renderHandRows(me, gameState);
    this._renderControls(me, gameState);
    this._syncCountdown();
  }

  destroy() {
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
   单机升级 80 分（双升）外壳控制器（兼容 CasinoShell { init, destroy, reset }）
   ========================================================= */
export const OfflineTractorGame = (function () {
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
    const lv = state.levelLabel || TRC_LEVEL_LABELS[state.levelRank] || "2";
    const infoText = `打${lv} · 分${state.defenderPoints || 0}/80`;
    window.CasinoShell.setStats("双升积分 SCORE", chipsText, "升级 80 分", infoText);
  }

  function playSfxForState(state, prevPhase) {
    const s = getSound();
    if (!s || !state) return;
    const ev = state.lastEvent;
    if (!ev) return;

    if (ev.type === "hand_started") {
      s.playShuffle();
    } else if (ev.type === "tractor_trump_called") {
      if (typeof s.playTractorTrump === "function") s.playTractorTrump();
      else s.playTurnNotify();
    } else if (ev.type === "tractor_play") {
      if (ev.didRuff && typeof s.playTractorTrump === "function") s.playTractorTrump();
      else s.playCardSlide();
    } else if (ev.type === "tractor_buried") {
      s.playCardFlip();
    } else if (ev.type === "hand_ended" && prevPhase && prevPhase !== "ended") {
      const meWon = (ev.winners || []).some((w) => w.playerId === state.myPlayerId);
      if (meWon) s.playDdzWin(false);
      else s.playDdzLose();
      if (window.ProfileClient && typeof window.ProfileClient.reportOfflineHandResult === "function") {
        const me = (state.seats || []).find((p) => p.playerId === state.myPlayerId);
        window.ProfileClient.reportOfflineHandResult({
          gameType: "tractor",
          delta: Math.round((me && me.lastDelta) || 0),
          won: meWon,
          tags: [],
        });
      }
    }
  }

  function renderAndSchedule(prevPhase = null) {
    if (!active || !engine || !view) return;
    const st = engine.getView();
    view.render(st);
    window.CasinoShell.saveTable("tractor", engine.state);
    if (prevPhase || st.phase !== "ended") playSfxForState(st, prevPhase);
    updateTopStats(st);

    clearAiTimer();
    if (engine.isAITurn()) {
      aiTimer = setTimeout(() => {
        if (!active || !engine) return;
        const before = engine.state.phase;
        engine.stepAI();
        renderAndSchedule(before);
      }, 620);
    }
  }

  function handleAction(action, payload) {
    if (!active || !engine) return;
    try {
      const before = engine.state.phase;
      engine.applyAction(engine.humanPlayerId, action, payload);
      renderAndSchedule(before);
    } catch (err) {
      showToast(err.message || "操作不合法", 2200);
    }
  }

  function handleNextHand() {
    if (!active || !engine) return;
    clearAiTimer();
    const before = engine.state.phase;
    engine.startHand();
    renderAndSchedule(before);
  }

  function init(saved) {
    active = true;
    {
      engine = new OfflineTractorEngine({ baseBet: 10, startingChips: 1000 });
    }
    if (saved) {
      restoreEngine(engine, saved);
    }
    const tableEl = document.getElementById("tractor-table-host");
    const controlsEl = document.getElementById("tractor-controls");
    if (view) view.destroy();
    view = new TractorView({
      tableEl,
      controlsEl,
      onAction: handleAction,
      onNextHand: handleNextHand,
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
    if (!engine) engine = new OfflineTractorEngine({ baseBet: 10, startingChips: 1000 });
    engine.reset();
    engine.startHand();
    if (active) renderAndSchedule(null);
  }

  return { init, destroy, reset };
})();

export default TractorView;
