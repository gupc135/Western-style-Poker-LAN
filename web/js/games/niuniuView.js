import { restoreEngine } from "../shared/engineResume.js";
/**
 * 明牌抢庄斗牛牌桌视图（单机 + 局域网联机共用渲染器 · v2.2）
 *
 * 导出：
 * - NiuNiuView：可挂载视图类，2~8人玉翠金阁椭圆桌 + 3+2 拆牌 + 牛型分级徽章
 * - OfflineNiuNiuGame：实现 { init, destroy, reset } 外壳接口的单机斗牛控制器（默认 5 人桌，支持局间切换 4/5/6 人桌）
 */

import { OfflineNiuNiuEngine } from "./niuniuCore.js";

const NN_DESKTOP_LAYOUTS = {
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

const NN_PORTRAIT_LAYOUTS = {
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
    { x: 20, y: 44 },
    { x: 27, y: 18 },
    { x: 73, y: 18 },
    { x: 80, y: 44 },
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

const NN_LANDSCAPE_LAYOUTS = {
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
      ? NN_PORTRAIT_LAYOUTS
      : mode === "landscape"
        ? NN_LANDSCAPE_LAYOUTS
        : NN_DESKTOP_LAYOUTS;
  return map[count] || map[7];
}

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

function createBullCardEl(card, sizeClass = "") {
  const el = document.createElement("div");
  if (!card || card.hidden || (!card.label && !card.rank)) {
    el.className = `zh-card is-back${sizeClass ? " " + sizeClass : ""}`;
    const inner = document.createElement("div");
    inner.className = "zh-card-back-inner";
    inner.textContent = "牛";
    el.appendChild(inner);
    return el;
  }

  const label = String(card.label ?? card.rank ?? "");
  const suit = String(card.suit ?? "");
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

function renderFiveCards(container, seat, revealAll, sizeClass, isMe) {
  container.innerHTML = "";
  const cards = Array.isArray(seat.cards) ? seat.cards : [];
  if (cards.length === 0) return;

  const bullGroupSet = new Set(Array.isArray(seat.bullGroup) ? seat.bullGroup : []);
  const splitIdx =
    revealAll && bullGroupSet.size === 3
      ? 3
      : revealAll && bullGroupSet.size === 4
        ? 4
        : -1;

  cards.forEach((c, idx) => {
    const node = createBullCardEl(c, sizeClass);
    if (revealAll && bullGroupSet.has(idx) && seat.handRank > 0) {
      node.classList.add("bull-group-card");
    }
    if (idx === splitIdx) {
      node.classList.add("bull-split-gap");
    }
    if (isMe && !revealAll && idx === 4 && c && c.hidden) {
      node.classList.add("nn-suspense-card");
    }
    container.appendChild(node);
  });
}

function buildBullBadge(seat) {
  const rank = Number(seat.handRank) || 0;
  const mult = Number(seat.handMult) || 1;
  const name = seat.handName || "无牛";

  const badge = document.createElement("span");
  let cls = "tier-none";
  let text = name;
  if (rank >= 11) {
    cls = "tier-special";
    const ico = rank === 13 ? "👑" : rank === 12 ? "💣" : "🌟";
    text = `${ico} ${name} ×${mult}`;
  } else if (rank === 10) {
    cls = "tier-niu";
    text = `🔥 ${name} ×${mult}`;
  } else if (rank >= 7) {
    cls = "tier-mid";
    text = `${name} ×${mult}`;
  } else if (rank >= 1) {
    cls = "tier-low";
    text = name;
  }
  badge.className = `nn-bull-badge ${cls}`;
  badge.textContent = text;
  return badge;
}

function buildStatusPill(seat, state) {
  if (state.phase === "robbing") {
    if (seat.robMult > 0) return { text: `抢 ×${seat.robMult}`, cls: "" };
    if (seat.robMult === 0) return { text: "不抢", cls: "pass" };
    return { text: "思考中…", cls: "pass" };
  }
  if (state.phase === "betting") {
    if (seat.isBanker) return { text: `庄 ×${state.bankerMult || 1}`, cls: "" };
    if (seat.betMult > 0) return { text: `下注 ×${seat.betMult}`, cls: "" };
    return { text: "下注中…", cls: "pass" };
  }
  return null;
}

export class NiuNiuView {
  constructor(options = {}) {
    this.tableEl = options.tableEl;
    this.controlsEl = options.controlsEl;
    this.onAction = options.onAction || (() => {});
    this.onNextHand = options.onNextHand || (() => {});
    this.onRebuy = options.onRebuy || (() => {});
    this.onSeatCountChange = options.onSeatCountChange || null;
    this.onToggleLobby = options.onToggleLobby || null;
    this.onReturnLobby = options.onReturnLobby || null;
    this.isLan = Boolean(options.isLan);
    this.isHostFn = options.isHostFn || (() => true);
    this.getServerNow = options.getServerNow || (() => Date.now());

    this.state = null;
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
    root.className = "chinese-table nn-table";

    const topbar = document.createElement("div");
    topbar.className = "nn-topbar";
    const infoPill = document.createElement("span");
    infoPill.className = "ddz-pill";
    infoPill.textContent = "明牌斗牛 · 准备开局";
    const timerPill = document.createElement("span");
    timerPill.className = "zh-timer-pill hidden";
    topbar.append(infoPill, timerPill);

    const seatsLayer = document.createElement("div");
    seatsLayer.className = "nn-seats-layer";

    const center = document.createElement("div");
    center.className = "nn-center";
    const centerBadge = document.createElement("div");
    centerBadge.className = "nn-center-badge";
    centerBadge.textContent = "点击「开始牌局」发牌";
    center.appendChild(centerBadge);

    const myWrap = document.createElement("div");
    myWrap.className = "nn-my-wrap";
    const mySeatBox = document.createElement("div");
    mySeatBox.className = "nn-my-seat";
    myWrap.appendChild(mySeatBox);

    root.append(topbar, seatsLayer, center, myWrap);
    this.tableEl.appendChild(root);

    const ctrlRoot = document.createElement("div");
    ctrlRoot.className = "nn-controls";
    const ctrlMeta = document.createElement("div");
    ctrlMeta.className = "nn-controls-meta";
    const ctrlActions = document.createElement("div");
    ctrlActions.className = "nn-controls-actions";
    ctrlRoot.append(ctrlMeta, ctrlActions);
    this.controlsEl.appendChild(ctrlRoot);

    this.dom = {
      root,
      infoPill,
      timerPill,
      seatsLayer,
      centerBadge,
      mySeatBox,
      ctrlMeta,
      ctrlActions,
    };
  }

  _renderOpponentSeat(seat, coord, state) {
    const box = document.createElement("div");
    const isTopRow = Boolean(coord && coord.y <= 25);
    box.className = `nn-seat${isTopRow ? " nn-seat-top" : ""}${seat.isBanker ? " is-banker" : ""}${seat.winner ? " winner" : ""}${seat.connected === false ? " offline" : ""}`;
    if (coord) {
      box.style.setProperty("--nn-x", `${coord.x}%`);
      box.style.setProperty("--nn-y", `${coord.y}%`);
    }

    if (seat.isBanker) {
      const crown = document.createElement("div");
      crown.className = "nn-banker-crown";
      crown.textContent = `👑 庄 ×${state.bankerMult || 1}`;
      box.appendChild(crown);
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
    av.textContent = seat.avatar || "🐂";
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
    cardsRow.className = "nn-cards-row";
    renderFiveCards(cardsRow, seat, Boolean(state.revealAll), "size-xs", false);

    const foot = document.createElement("div");
    foot.className = "nn-seat-foot";

    if (state.phase === "ended" && seat.handName) {
      foot.appendChild(buildBullBadge(seat));
      const d = Number(seat.deltaChips) || 0;
      const deltaEl = document.createElement("span");
      deltaEl.className = `nn-delta-tag ${d > 0 ? "gain" : d < 0 ? "loss" : "even"}`;
      deltaEl.textContent = d > 0 ? `+${formatMoney(d)}` : d < 0 ? `-${formatMoney(Math.abs(d))}` : "±0";
      foot.appendChild(deltaEl);
    } else {
      const pill = buildStatusPill(seat, state);
      if (pill) {
        const tag = document.createElement("span");
        tag.className = `ddz-action-tag${pill.cls ? " " + pill.cls : ""}`;
        tag.textContent = pill.text;
        foot.appendChild(tag);
      }
    }

    box.append(head, cardsRow, foot);
    return box;
  }

  _renderMySeat(me, state) {
    const box = this.dom.mySeatBox;
    box.innerHTML = "";
    if (!me) return;

    box.className = `nn-my-seat${me.isBanker ? " is-banker" : ""}${me.winner ? " winner" : ""}`;

    if (me.isBanker) {
      const crown = document.createElement("div");
      crown.className = "nn-banker-crown";
      crown.textContent = `👑 庄家 ×${state.bankerMult || 1}`;
      box.appendChild(crown);
    }

    const cardsWrap = document.createElement("div");
    cardsWrap.className = "nn-cards-row nn-my-cards";
    renderFiveCards(cardsWrap, me, Boolean(state.revealAll), "", true);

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

    if (state.phase === "ended" && me.handName) {
      head.appendChild(buildBullBadge(me));
      const d = Number(me.deltaChips) || 0;
      const deltaEl = document.createElement("span");
      deltaEl.className = `nn-delta-tag ${d > 0 ? "gain" : d < 0 ? "loss" : "even"}`;
      deltaEl.textContent = d > 0 ? `+${formatMoney(d)}` : d < 0 ? `-${formatMoney(Math.abs(d))}` : "±0";
      head.appendChild(deltaEl);
    } else {
      const pill = buildStatusPill(me, state);
      if (pill) {
        const tag = document.createElement("span");
        tag.className = `ddz-action-tag${pill.cls ? " " + pill.cls : ""}`;
        tag.textContent = pill.text;
        head.appendChild(tag);
      }
    }

    box.append(cardsWrap, head);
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

    const metaHint = document.createElement("span");
    metaHint.className = "hud-hint";
    metaHint.textContent =
      state.handNo > 0
        ? `明牌斗牛 · 第 ${state.handNo} 局 · 底注 ${formatMoney(state.baseBet || 10)} · ${(state.seats || []).length}人桌`
        : `明牌抢庄斗牛 · 底注 ${formatMoney(state.baseBet || 10)}`;
    ctrlMeta.appendChild(metaHint);

    if (state.phase === "idle") {
      if (!this.isLan && typeof this.onSeatCountChange === "function") {
        const curN = (state.seats || []).length || 5;
        const nextN = curN === 4 ? 5 : curN === 5 ? 6 : 4;
        ctrlActions.appendChild(
          makeBtn(`切${nextN}人桌`, "secondary", () => this.onSeatCountChange(nextN))
        );
      }
      if (!this.isLan || isHost) {
        ctrlActions.appendChild(makeBtn("开始牌局", "primary gold", () => this.onNextHand()));
      } else {
        const wait = document.createElement("span");
        wait.className = "nn-wait-pill";
        wait.textContent = "等待房主开始牌局…";
        ctrlActions.appendChild(wait);
      }
    } else if (state.phase === "robbing") {
      if (legal.canRob) {
        ctrlActions.appendChild(makeBtn("不抢", "secondary", () => this.onAction("rob", { mult: 0 })));
        ctrlActions.appendChild(makeBtn("抢 1倍", "accent", () => this.onAction("rob", { mult: 1 })));
        ctrlActions.appendChild(makeBtn("抢 2倍", "warning", () => this.onAction("rob", { mult: 2 })));
        ctrlActions.appendChild(makeBtn("抢 3倍", "primary gold", () => this.onAction("rob", { mult: 3 })));
      } else {
        const wait = document.createElement("span");
        wait.className = "nn-wait-pill";
        wait.textContent = "已完成抢庄，等待其他玩家…";
        ctrlActions.appendChild(wait);
      }
    } else if (state.phase === "betting") {
      if (legal.isBanker) {
        const wait = document.createElement("span");
        wait.className = "nn-wait-pill";
        wait.textContent = `👑 你是本局庄家（×${state.bankerMult || 1}），等待闲家下注…`;
        ctrlActions.appendChild(wait);
      } else if (legal.canBet) {
        ctrlActions.appendChild(makeBtn("1 倍", "secondary", () => this.onAction("bet", { mult: 1 })));
        ctrlActions.appendChild(makeBtn("2 倍", "accent", () => this.onAction("bet", { mult: 2 })));
        ctrlActions.appendChild(makeBtn("3 倍", "warning", () => this.onAction("bet", { mult: 3 })));
        ctrlActions.appendChild(makeBtn("5 倍", "primary gold", () => this.onAction("bet", { mult: 5 })));
      } else {
        const wait = document.createElement("span");
        wait.className = "nn-wait-pill";
        wait.textContent = "已下注，等待所有玩家开牌…";
        ctrlActions.appendChild(wait);
      }
    } else if (state.phase === "ended") {
      if (!this.isLan && typeof this.onSeatCountChange === "function") {
        const curN = (state.seats || []).length || 5;
        const nextN = curN === 4 ? 5 : curN === 5 ? 6 : 4;
        ctrlActions.appendChild(
          makeBtn(`切${nextN}人桌`, "secondary", () => this.onSeatCountChange(nextN))
        );
      }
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
      (st.phase !== "robbing" && st.phase !== "betting") ||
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
      const label = this.state.phase === "robbing" ? "抢庄倒计时" : "下注倒计时";
      this.dom.timerPill.classList.remove("hidden");
      this.dom.timerPill.classList.toggle("urgent", sec <= 5);
      this.dom.timerPill.textContent = `⏱ ${label} ${sec}s`;
    };
    tick();
    this.countdownTimer = setInterval(tick, 200);
  }

  render(gameState) {
    if (!gameState || !this.dom) return;
    this.state = gameState;

    const seats = gameState.seats || [];
    const total = seats.length;
    this.dom.root.classList.toggle("nn-dense", total >= 6);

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
    const bankerPart = gameState.bankerSeat >= 0 ? ` · 庄×${gameState.bankerMult || 1}` : "";
    this.dom.infoPill.textContent =
      gameState.handNo > 0
        ? `${roomPrefix}第 ${gameState.handNo} 局 · 底注 ${formatMoney(gameState.baseBet || 10)}${bankerPart}`
        : `${roomPrefix}明牌斗牛 · ${total}人桌`;

    this.dom.centerBadge.textContent = gameState.message || "";

    this.dom.seatsLayer.innerHTML = "";
    opponents.forEach((seat, idx) => {
      this.dom.seatsLayer.appendChild(this._renderOpponentSeat(seat, layout[idx], gameState));
    });

    this._renderMySeat(me, gameState);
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
   单机明牌斗牛外壳控制器（兼容 CasinoShell { init, destroy, reset }）
   ========================================================= */
export const OfflineNiuNiuGame = (function () {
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
    const infoText = `${(state.seats || []).length}人 · 底${formatMoney(state.baseBet || 10)}`;
    window.CasinoShell.setStats("斗牛筹码 STACK", chipsText, "明牌斗牛 NIUNIU", infoText);
  }

  function playSfxForState(state, prevPhase) {
    const s = getSound();
    if (!s || !state) return;
    const ev = state.lastEvent;
    if (!ev) return;

    if (ev.type === "hand_started") {
      s.playShuffle();
    } else if (ev.type === "niuniu_rob") {
      s.playChip(ev.mult > 0 ? ev.mult * 80 : -80);
    } else if (ev.type === "niuniu_banker_chosen") {
      s.playTurnNotify();
    } else if (ev.type === "niuniu_bet") {
      s.playChip(ev.mult * 50);
    } else if (ev.type === "hand_ended" && prevPhase && prevPhase !== "ended") {
      s.playCardFlip();
      const me = (state.seats || []).find((p) => p.playerId === state.myPlayerId);
      const rank = me ? me.handRank : 0;
      setTimeout(() => {
        const snd = getSound();
        if (active && snd) snd.playNiuniuBull(rank);
      }, 180);
      if (window.ProfileClient && typeof window.ProfileClient.reportOfflineHandResult === "function") {
        const delta = Math.round((me && me.lastDelta) || 0);
        const tags = delta > 0 && rank >= 10 ? ["niuniu_high"] : [];
        window.ProfileClient.reportOfflineHandResult({
          gameType: "niuniu",
          delta,
          won: delta > 0,
          tags,
        });
      }
    }
  }

  function renderAndSchedule(prevPhase = null) {
    if (!active || !engine || !view) return;
    const st = engine.getView();
    view.render(st);
    window.CasinoShell.saveTable("niuniu", engine.state);
    if (prevPhase || st.phase !== "ended") playSfxForState(st, prevPhase);
    updateTopStats(st);

    clearAiTimer();
    const pendingAI = engine.getPendingAIPlayers();
    // 玩家自己先选完，或者分批模拟 AI 同步抢庄/下注，节奏明快不卡顿
    if (pendingAI.length > 0) {
      const legal = st.legalActions || {};
      const shouldStepNow = !legal.isMyTurn || pendingAI.length > 1;
      if (shouldStepNow) {
        aiTimer = setTimeout(() => {
          if (!active || !engine) return;
          const before = engine.state.phase;
          engine.stepOneAI();
          renderAndSchedule(before);
        }, 320);
      }
    }
  }

  function handleAction(action, payload) {
    if (!active || !engine) return;
    try {
      const before = engine.state.phase;
      engine.applyAction(engine.humanPlayerId, action, payload);
      renderAndSchedule(before);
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

  function handleSeatCountChange(nextCount) {
    if (!active || !engine) return;
    clearAiTimer();
    engine.setSeatCount(nextCount);
    const s = getSound();
    if (s) s.playClick();
    showToast(`已切换为 ${nextCount} 人斗牛桌`, 1800);
    renderAndSchedule(null);
  }

  function init(saved) {
    active = true;
    {
      engine = new OfflineNiuNiuEngine({ baseBet: 10, startingChips: 1000, seatCount: 5 });
    }
    if (saved) {
      restoreEngine(engine, saved);
    }
    const tableEl = document.getElementById("niuniu-table-host");
    const controlsEl = document.getElementById("niuniu-controls");
    if (view) view.destroy();
    view = new NiuNiuView({
      tableEl,
      controlsEl,
      onAction: handleAction,
      onNextHand: handleNextHand,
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
    if (!engine) engine = new OfflineNiuNiuEngine({ baseBet: 10, startingChips: 1000, seatCount: 5 });
    engine.reset();
    engine.startHand();
    if (active) renderAndSchedule(null);
  }

  return { init, destroy, reset };
})();

export default NiuNiuView;
