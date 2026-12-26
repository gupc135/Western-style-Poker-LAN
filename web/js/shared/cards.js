/**
 * 统一扑克牌 DOM 渲染与增量同步组件
 *
 * 严格对齐 web/styles.css 中的真实 3D 扑克牌结构：
 * .card-slot > .card-inner(.is-flipped?) > [
 *   .card-face.card-front(.red | .black),
 *   .card-face.card-back > .card-back-pattern > .card-back-emblem
 * ]
 *
 * 修复旧联机版红牌不红、暗牌牌背丢失及全量 innerHTML 重绘闪屏问题。
 */

const RED_SUITS = new Set(["♥", "♦", "h", "d", "H", "D"]);

export function inferCardColor(card) {
  if (!card) return "black";
  if (card.color === "red" || card.color === "black") return card.color;
  return RED_SUITS.has(card.suit) ? "red" : "black";
}

export function normalizeCard(card, forceFaceUp = null) {
  const isHidden =
    forceFaceUp === false ||
    !card ||
    Boolean(card.hidden) ||
    (!card.label && !card.rank);

  const label = card ? String(card.label ?? card.rank ?? "") : "";
  const suit = card ? String(card.suit ?? "") : "";
  const color = inferCardColor(card);

  return {
    hidden: isHidden,
    label,
    suit,
    color,
    key: isHidden ? "D-HIDDEN" : `U-${suit}${label}`,
    faceKey: label || suit ? `${suit}${label}` : "HIDDEN",
  };
}

function populateFront(frontEl, norm) {
  frontEl.className = `card-face card-front ${norm.color}`;

  const topRank = frontEl.querySelector(".card-corner.top .card-rank");
  const topSuit = frontEl.querySelector(".card-corner.top .card-suit-small");
  const centerSuit = frontEl.querySelector(".card-center-suit");
  const botRank = frontEl.querySelector(".card-corner.bottom .card-rank");
  const botSuit = frontEl.querySelector(".card-corner.bottom .card-suit-small");

  const labelText = norm.hidden ? "" : norm.label;
  const suitText = norm.hidden ? "" : norm.suit;

  if (topRank) topRank.textContent = labelText;
  if (topSuit) topSuit.textContent = suitText;
  if (centerSuit) centerSuit.textContent = suitText;
  if (botRank) botRank.textContent = labelText;
  if (botSuit) botSuit.textContent = suitText;
}

/**
 * 创建单张扑克牌 DOM 节点（支持 3D 翻牌与入场动效）
 * @param {object} card - { label|rank, suit, color?, hidden? }
 * @param {object} [options]
 * @param {boolean|null} [options.faceUp=null] - 显式指定正面/背面，null 时依据 card.hidden 判断
 * @param {string} [options.emblem="♦"] - 牌背中央徽标符号
 * @param {boolean} [options.animateEnter=false] - 是否添加 .card-enter 飞牌入场动效
 */
export function createCardSlot(card, options = {}) {
  const { faceUp = null, emblem = "♦", animateEnter = false } = options;
  const norm = normalizeCard(card, faceUp);

  const slot = document.createElement("div");
  slot.className = animateEnter ? "card-slot card-enter" : "card-slot";
  slot.dataset.cardKey = norm.key;
  slot.dataset.faceState = norm.hidden ? "down" : "up";
  slot.dataset.faceKey = norm.faceKey;

  const inner = document.createElement("div");
  inner.className = norm.hidden ? "card-inner is-flipped" : "card-inner";

  const front = document.createElement("div");
  front.className = `card-face card-front ${norm.color}`;

  const topCorner = document.createElement("div");
  topCorner.className = "card-corner top";
  const topRank = document.createElement("span");
  topRank.className = "card-rank";
  const topSuit = document.createElement("span");
  topSuit.className = "card-suit-small";
  topCorner.append(topRank, topSuit);

  const centerSuit = document.createElement("div");
  centerSuit.className = "card-center-suit";

  const botCorner = document.createElement("div");
  botCorner.className = "card-corner bottom";
  const botRank = document.createElement("span");
  botRank.className = "card-rank";
  const botSuit = document.createElement("span");
  botSuit.className = "card-suit-small";
  botCorner.append(botRank, botSuit);

  front.append(topCorner, centerSuit, botCorner);
  populateFront(front, norm);

  const back = document.createElement("div");
  back.className = "card-face card-back";
  const pattern = document.createElement("div");
  pattern.className = "card-back-pattern";
  const emblemEl = document.createElement("div");
  emblemEl.className = "card-back-emblem";
  emblemEl.textContent = emblem;
  pattern.appendChild(emblemEl);
  back.appendChild(pattern);

  inner.append(front, back);
  slot.appendChild(inner);
  return slot;
}

/**
 * 增量同步牌组容器，杜绝无意义的全量 innerHTML 重绘闪屏，并保留 3D 翻牌与逐张飞牌动画
 *
 * @param {HTMLElement} container
 * @param {Array<object>} cards
 * @param {object} [options]
 * @param {boolean|null} [options.forceFaceUp=null]
 * @param {string} [options.emblem="♦"]
 * @param {boolean} [options.animateEnter=true]
 * @param {(count: number) => void} [options.onDeal]
 * @param {(count: number) => void} [options.onFlip]
 */
export function syncCardsIncremental(container, cards, options = {}) {
  if (!container) return { dealt: 0, flipped: 0 };
  const {
    forceFaceUp = null,
    emblem = "♦",
    animateEnter = true,
    onDeal = null,
    onFlip = null,
  } = options;

  const list = Array.isArray(cards) ? cards : [];
  const normalized = list.map((c) => normalizeCard(c, forceFaceUp));
  const currentNodes = Array.from(container.children);

  if (normalized.length === 0) {
    if (currentNodes.length > 0) {
      container.innerHTML = "";
    }
    container.dataset.cardsKey = "";
    return { dealt: 0, flipped: 0 };
  }

  const nextSignature = normalized.map((n) => n.key).join(",");
  if (container.dataset.cardsKey === nextSignature && currentNodes.length === normalized.length) {
    return { dealt: 0, flipped: 0 };
  }

  // 情况 1：张数一致，且可以原地平滑翻牌（如摊牌时对手暗牌 -> 明牌，或单机翻牌）
  if (currentNodes.length === normalized.length) {
    let canInPlaceUpdate = true;
    let flipCount = 0;

    for (let i = 0; i < normalized.length; i++) {
      const node = currentNodes[i];
      const target = normalized[i];
      const curKey = node.dataset.cardKey;
      const curFace = node.dataset.faceState;

      if (curKey === target.key) continue;

      // 从暗牌翻开成明牌（服务端联机下暗牌原本没有牌面信息，摊牌后下发明牌）
      if (curFace === "down" && !target.hidden) {
        flipCount += 1;
        continue;
      }

      // 其他不兼容变更（例如新的一手牌换了完全不同的两张明牌）则重建
      canInPlaceUpdate = false;
      break;
    }

    if (canInPlaceUpdate) {
      for (let i = 0; i < normalized.length; i++) {
        const node = currentNodes[i];
        const target = normalized[i];
        if (node.dataset.cardKey === target.key) continue;

        const front = node.querySelector(".card-front");
        const inner = node.querySelector(".card-inner");
        if (front) populateFront(front, target);

        node.dataset.cardKey = target.key;
        node.dataset.faceState = target.hidden ? "down" : "up";
        node.dataset.faceKey = target.faceKey;

        if (inner && !target.hidden) {
          // 强制读取一次布局以确保 3D 翻转过渡生效
          void inner.offsetWidth;
          inner.classList.remove("is-flipped");
        }
      }

      container.dataset.cardsKey = nextSignature;
      if (flipCount > 0 && typeof onFlip === "function") onFlip(flipCount);
      return { dealt: 0, flipped: flipCount };
    }
  }

  // 情况 2：增量追加（例如公共牌 0 -> 3 -> 4 -> 5，或手牌逐张发入）
  if (currentNodes.length > 0 && currentNodes.length < normalized.length) {
    const prefixMatches = currentNodes.every(
      (node, i) => node.dataset.cardKey === normalized[i].key
    );
    if (prefixMatches) {
      const dealtCount = normalized.length - currentNodes.length;
      for (let i = currentNodes.length; i < normalized.length; i++) {
        const slot = createCardSlot(list[i], {
          faceUp: forceFaceUp,
          emblem,
          animateEnter,
        });
        container.appendChild(slot);
      }
      container.dataset.cardsKey = nextSignature;
      if (dealtCount > 0 && typeof onDeal === "function") onDeal(dealtCount);
      return { dealt: dealtCount, flipped: 0 };
    }
  }

  // 情况 3：新一局或牌组整体变化，重新渲染
  container.innerHTML = "";
  for (let i = 0; i < list.length; i++) {
    const slot = createCardSlot(list[i], {
      faceUp: forceFaceUp,
      emblem,
      animateEnter,
    });
    container.appendChild(slot);
  }
  container.dataset.cardsKey = nextSignature;
  if (list.length > 0 && typeof onDeal === "function") onDeal(list.length);
  return { dealt: list.length, flipped: 0 };
}
