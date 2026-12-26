"use strict";

const { evaluateBest, preflopStrength, monteCarloEquity } = require("./evaluator");

const AI_PROFILES = [
  {
    name: "独眼杰克",
    avatar: "🤠",
    tag: "LOOSE",
    tight: 0.36,
    aggr: 0.72,
    bluff: 0.28,
    lines: {
      fold: ["这手牌连马厩里的老鼠都嫌臭，我撤。", "牌太烂，留着子弹下一局再打。"],
      check: ["先看看荷官怎么发，不急。", "过牌，子弹先上膛。"],
      call: ["这点筹码也想吓住独眼龙？跟了！", "跟注！别以为就你有胆子。"],
      callAllin: ["动不动就全下？老子今天专门治你，接了！", "吓唬谁呢！独眼龙跟到底，亮牌！"],
      raise: ["加注！胆小鬼现在就该滚下牌桌！", "把筹码推出来，这才叫西部扑克！"],
      allin: ["全下！要么带走金子，要么留下靴子！"],
      win: ["哈哈哈！金子归我，威士忌记我账上！"],
    },
  },
  {
    name: "神枪手艾琳",
    avatar: "🎯",
    tag: "TIGHT",
    tight: 0.66,
    aggr: 0.56,
    bluff: 0.12,
    lines: {
      fold: ["赔率不对，没必要浪费子弹。", "等真正的好牌出现再扣扳机。"],
      check: ["过牌，观察一下局势。", "先按兵不动。"],
      call: ["在我的射程之内，跟注。", "数字合理，我跟进。"],
      callAllin: ["你推得太急了——破绽已露，我接全下。", "既然把全部筹码送上门，我收下了。"],
      raise: ["瞄准好了——加注。", "提高价码，筛选一下对手。"],
      allin: ["一击毙命，全下。"],
      win: ["精准命中，谢谢款待。"],
    },
  },
  {
    name: "醉汉比利",
    avatar: "🥃",
    tag: "CALLING",
    tight: 0.28,
    aggr: 0.32,
    bluff: 0.16,
    lines: {
      fold: ["嗝……这牌看得我头晕，算了不玩了。"],
      check: ["嗝，过牌过牌，再来一口波本。"],
      call: ["嘿嘿，我就喜欢看翻牌，跟了！", "反正也不贵，陪你们玩玩，跟注！"],
      callAllin: ["嗝！全下才够劲！比利陪你干了这杯！", "哈哈哈赌命是吧？我接了！"],
      raise: ["嗝！今天手气发热，加一点！"],
      allin: ["管他呢！全部推进去，喝完再说！"],
      win: ["嗝哈哈！喝醉了反而看得更清！"],
    },
  },
  {
    name: "魔术师老K",
    avatar: "🎭",
    tag: "TRICKY",
    tight: 0.52,
    aggr: 0.78,
    bluff: 0.34,
    lines: {
      fold: ["戏法还没准备好，这幕先跳过。"],
      check: ["猜猜我手里藏着哪张牌？过牌。"],
      call: ["你的表情出卖了你，我跟注。"],
      callAllin: ["拙劣的恐吓把戏——我接全下，揭晓谜底吧！", "想靠全下吓退魔术师？接招！"],
      raise: ["注意看我的手指——加注！", "真真假假，你敢猜我是不是在偷鸡吗？"],
      allin: ["压轴大戏——全下！敢不敢揭开底牌？"],
      win: ["谢谢掌声，魔术从不失手。"],
    },
  },
  {
    name: "淘金客汉克",
    avatar: "⛏️",
    tag: "ROCK",
    tight: 0.72,
    aggr: 0.42,
    bluff: 0.08,
    lines: {
      fold: ["全是沙子，淘不到金子，丢了。"],
      check: ["先蹲在矿坑边看看风向，过牌。"],
      call: ["有点金砂的影子，跟注看看。"],
      callAllin: ["老汉克手里的可是纯金，你这把全下我接定了！", "想抢我的金矿？全下我也跟！"],
      raise: ["挖到硬货了！加注！"],
      allin: ["狗头金到手！老汉克全压了！"],
      win: ["稳扎稳打才能笑到最后。"],
    },
  },
  {
    name: "警长怀亚特",
    avatar: "⭐",
    tag: "BALANCED",
    tight: 0.56,
    aggr: 0.62,
    bluff: 0.2,
    lines: {
      fold: ["警徽告诉我这局该收手了。"],
      check: ["保持警惕，过牌。"],
      call: ["我奉陪到底，跟注。"],
      callAllin: ["狂徒，你的虚张声势到此为止——接你全下！", "在我的镇子上乱推全下？我奉陪到底！"],
      raise: ["这里我说了算，加注！"],
      allin: ["以法律之名——全下！"],
      win: ["正义与筹码都站在我这边。"],
    },
  },
  {
    name: "神父摩西",
    avatar: "⛪",
    tag: "PREACHER",
    tight: 0.64,
    aggr: 0.36,
    bluff: 0.09,
    lines: {
      fold: ["主说贪婪是罪，这手牌我放下。"],
      check: ["静候天意，过牌。"],
      call: ["经书上说要有耐心，跟了。"],
      callAllin: ["傲慢必遭惩戒，我接下你的全下。", "天意已决，跟注全下。"],
      raise: ["天意站在我这边——加注！"],
      allin: ["将一切交托于天命——全下！"],
      win: ["善恶终有报，阿门。"],
    },
  },
  {
    name: "红皇后凯特",
    avatar: "💃",
    tag: "MADAM",
    tight: 0.44,
    aggr: 0.74,
    bluff: 0.26,
    lines: {
      fold: ["哎呀，这牌可配不上我的红丝绒裙，丢了。"],
      check: ["女士优先，不过我先看看戏，过牌。"],
      call: ["想从我沙龙里赢钱？没那么容易，跟了！"],
      callAllin: ["哟，这么急着全下？姐姐今天就接你的招！", "虚张声势的男人最可爱了，我全接！"],
      raise: ["把金币再堆高一点，这才够刺激嘛！"],
      allin: ["玩就玩个大的，老娘全压了！"],
      win: ["多谢各位绅士慷慨解囊~"],
    },
  },
  {
    name: "利维亚的杰洛特",
    avatar: "🐺",
    tag: "MONTE_CARLO",
    tight: 0.55,
    aggr: 0.65,
    bluff: 0.15,
    lines: {
      fold: ["风在嚎……这手牌不值得拔剑，我撤。"],
      check: ["冥想片刻，看看下一张牌。"],
      call: ["赔率勉强过得去，跟注。"],
      callAllin: ["徽章在颤动……你在虚张声势，我接全下。", "算清胜率了，这把全下我接。"],
      raise: ["算清楚胜率了——加注。"],
      allin: ["剑已出鞘，全下！"],
      win: ["不错的牌局。顺便问一句，想来一局昆特牌吗？"],
    },
  },
  {
    name: "新维加斯的邮差",
    avatar: "🎰",
    tag: "MONTE_CARLO",
    tight: 0.45,
    aggr: 0.78,
    bluff: 0.28,
    lines: {
      fold: ["连哔哔小子都提示胜率太低，弃牌。"],
      check: ["我在等幸运10点属性生效，先过牌。"],
      call: ["赌一把废土的运气，跟了！"],
      callAllin: ["天天梭哈是吧？V.A.T.S. 锁定抓鸡，全接！", "赌上白金筹码，接你全下！"],
      raise: ["V.A.T.S. 瞄准弱点，加注！"],
      allin: ["真理终究掌握在扣动扳机的人手里——全下！"],
      win: ["幸运10点从不让人失望，瓶盖归我了！"],
    },
  },
  {
    name: "桐生一马",
    avatar: "🐉",
    tag: "MONTE_CARLO",
    tight: 0.58,
    aggr: 0.72,
    bluff: 0.04,
    lines: {
      fold: ["没胜算的架，没必要硬撑，我退一步。"],
      check: ["不动如山，静观其变。"],
      call: ["既然坐上了这张牌桌，就没有退缩的道理，跟了！"],
      callAllin: ["用全下试探我？堂岛之龙绝不退缩，接下了！", "放马过来吧，全下我照单全收！"],
      raise: ["堂堂正正一决胜负——加注！"],
      allin: ["赌上背上的刺青——全下！"],
      win: ["承让了，是场痛快的对决。"],
    },
  },
];

function pick(arr) {
  if (!arr || arr.length === 0) return "";
  return arr[Math.floor(Math.random() * arr.length)];
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function getProfileByName(name) {
  return AI_PROFILES.find((p) => p.name === name) || AI_PROFILES[0];
}

/**
 * 真实翻牌前单挑对抗随机/宽范围全下的胜率估算（0.32 ~ 0.85）
 * 用于避免面对直接点全下时出现“拿 JJ/TT/AQ/KQ 都不敢接”的保守陷阱
 */
function preflopHeadsUpEquity(cards) {
  if (!cards || cards.length < 2) return 0.35;
  const hi = Math.max(cards[0].value, cards[1].value);
  const lo = Math.min(cards[0].value, cards[1].value);
  const pair = hi === lo;
  const suited = cards[0].suit === cards[1].suit;
  const gap = hi - lo;

  if (pair) {
    // 22 ≈ 0.50, 55 ≈ 0.60, 77 ≈ 0.66, 99 ≈ 0.72, JJ ≈ 0.77, QQ ≈ 0.80, KK ≈ 0.825, AA ≈ 0.85
    const table = {
      2: 0.50, 3: 0.54, 4: 0.57, 5: 0.60, 6: 0.63, 7: 0.66,
      8: 0.69, 9: 0.72, 10: 0.75, 11: 0.775, 12: 0.80, 13: 0.825, 14: 0.852,
    };
    return table[hi] || 0.55;
  }

  // 非对子真实单挑胜率拟合（AKs≈0.68, AKo≈0.655, AQo≈0.63, KQs≈0.635, K7o≈0.545, Q8o≈0.525, 72o≈0.365）
  let eq = 0.205 + hi * 0.02 + lo * 0.01;
  if (hi === 14) eq += 0.025;
  else if (hi === 13) eq += 0.01;
  if (suited) eq += 0.025;
  if (gap === 1 && lo >= 7) eq += 0.015;
  else if (gap === 2 && lo >= 8) eq += 0.008;
  else if (gap >= 5 && hi < 13) eq -= 0.02;
  return Math.max(0.32, Math.min(0.685, eq));
}

/**
 * 细粒度翻牌后成牌 + 听牌强度（区分超对 / 顶对好踢脚 / 中对 / 两对 / 三条 / 听牌）
 */
function detailedPostflopStrength(cards, board, aliveOpponents) {
  const all = [...cards, ...board];
  const ev = evaluateBest(all);
  if (!ev) return { strength: 0.35, made: 0.35, drawBonus: 0, scaryBoard: false, category: 0 };

  const boardRanks = [...new Set(board.map((c) => c.value))].sort((a, b) => b - a);
  const boardTop = boardRanks[0] || 0;
  const boardSecond = boardRanks[1] || 0;
  const holeRanks = cards.map((c) => c.value).sort((a, b) => b - a);
  const pocket = holeRanks[0] === holeRanks[1];
  const holeUses = (v) => cards.some((c) => c.value === v);

  const suitCountsBoard = {};
  for (const c of board) suitCountsBoard[c.suit] = (suitCountsBoard[c.suit] || 0) + 1;
  const maxBoardSuit = Math.max(0, ...Object.values(suitCountsBoard));
  const scaryBoard = maxBoardSuit >= 4;

  const freq = new Map();
  for (const c of all) freq.set(c.value, (freq.get(c.value) || 0) + 1);
  const groups = [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const pairRank = groups[0] && groups[0][1] >= 2 ? groups[0][0] : 0;
  const kickNorm = (v) => clamp01((v - 2) / 12);

  let made = 0.2;
  const cat = ev.category;
  if (cat >= 7) made = 0.98;
  else if (cat === 6) made = 0.95;
  else if (cat === 5) made = 0.92;
  else if (cat === 4) made = 0.89;
  else if (cat === 3) made = pocket && holeRanks[0] === groups[0][0] ? 0.91 : holeUses(groups[0][0]) ? 0.87 : 0.82;
  else if (cat === 2) {
    const u1 = holeUses(groups[0][0]);
    const u2 = holeUses(groups[1][0]);
    made = u1 && u2 ? 0.81 : u1 || u2 ? 0.76 : 0.36 + kickNorm(holeRanks[0]) * 0.08;
  } else if (cat === 1) {
    if (pocket) {
      made = pairRank > boardTop ? Math.min(0.84, 0.72 + (pairRank - boardTop) * 0.015) : 0.48 + kickNorm(pairRank) * 0.08;
    } else if (!holeUses(pairRank)) {
      made = 0.16 + holeRanks.filter((v) => v > boardTop).length * 0.07;
    } else {
      const kicker = cards.find((c) => c.value !== pairRank)?.value || holeRanks[0];
      if (pairRank === boardTop) made = 0.62 + kickNorm(kicker) * 0.11;
      else if (pairRank === boardSecond) made = 0.48 + kickNorm(kicker) * 0.06;
      else made = 0.40 + kickNorm(kicker) * 0.05;
    }
  } else {
    made = 0.12 + holeRanks.filter((v) => v > boardTop).length * 0.08;
  }

  // 听牌潜能（仅翻牌/转牌）
  let drawBonus = 0;
  if (board.length < 5 && cat < 5) {
    const suitCountsAll = {};
    for (const c of all) suitCountsAll[c.suit] = (suitCountsAll[c.suit] || 0) + 1;
    const hasFlushDraw = Object.entries(suitCountsAll).some(
      ([s, cnt]) => cnt === 4 && cards.some((c) => c.suit === s)
    );
    if (hasFlushDraw) drawBonus += board.length === 3 ? 0.18 : 0.12;

    const uniq = [...new Set(all.map((c) => c.value))];
    if (uniq.includes(14)) uniq.push(1);
    uniq.sort((a, b) => a - b);
    let oesd = false;
    for (let i = 0; i + 3 < uniq.length; i++) {
      if (uniq[i + 3] - uniq[i] === 3 && uniq[i] > 1 && uniq[i + 3] < 14) {
        oesd = true;
        break;
      }
    }
    if (oesd && cat < 4) drawBonus += board.length === 3 ? 0.14 : 0.09;
  }

  const multiwayPenalty = Math.max(0, aliveOpponents - 1) * 0.025;
  const strength = clamp01(Math.max(0.08, made + drawBonus * (1 - made * 0.45) - multiwayPenalty));
  return { strength, made, drawBonus, scaryBoard, category: cat };
}

/**
 * 评估当前加注/全下者的“全下狂魔指数”(0 ~ 1)
 */
function getAggressorManiacLevel(state, toCall, priorPot, isFacingAllIn) {
  const statsMap = state.opponentStats || {};
  const aggId = state.lastAggressorId;
  const st = aggId ? statsMap[aggId] : null;
  const bb = Math.max(1, state.bigBlind || 20);
  const isOverbetShove = isFacingAllIn && toCall > Math.max(bb * 6, priorPot * 2.0);

  let maniac = 0;
  if (st && st.hands > 0 && st.allIns >= 2) {
    // 至少出现 2 次主动全下才触发跨手“全下狂魔”识别，避免首手误判为满级疯子
    const denom = Math.max(2, st.hands);
    const rate = (st.preflopAllIns * 1.15 + st.allIns * 0.75 + st.overbets * 0.3) / denom;
    maniac = clamp01((rate - 0.35) * 0.9);
    if (st.allIns >= 2 && st.allIns / Math.max(2, st.hands) >= 0.5) {
      maniac = Math.max(maniac, 0.55);
    }
    if (st.allIns >= 3 && st.allIns / Math.max(2, st.hands) >= 0.55) {
      maniac = Math.max(maniac, 0.85);
    }
  }
  // 首手突兀超池盲推全下自带轻度诈唬嫌疑（不至于让紧手拿垃圾牌瞎接，但会用真强牌果断接招）
  if (isOverbetShove) {
    const instant = state.board.length < 3 && toCall >= bb * 15 ? 0.16 : 0.14;
    maniac = Math.min(1, maniac + instant);
  }
  return { maniac, isOverbetShove };
}

/**
 * 纯函数 AI 决策：保证返回合法动作，并针对“直接全下偷盲/盲推”具备果断抓鸡反杀能力
 * @returns {{ action: string, raiseTo?: number, speech: string }}
 */
function decideAIAction(state, aiPlayer, legalActions) {
  const profile = aiPlayer.aiProfile || AI_PROFILES[0];
  const aliveOthers = state.players.filter(
    (p) => !p.sittingOut && !p.folded && p.playerId !== aiPlayer.playerId
  );
  const aliveOpponents = Math.max(1, aliveOthers.length);
  const bb = Math.max(1, state.bigBlind || 20);

  const toCall = legalActions.callAmount || 0;
  const priorPot = Math.max(bb, state.pot - toCall);
  const potOdds = toCall > 0 ? toCall / Math.max(1, state.pot + toCall) : 0;
  const allInOpponents = aliveOthers.filter((p) => p.allIn);
  const isFacingAllIn =
    !legalActions.canCheck &&
    (toCall >= aiPlayer.chips * 0.72 ||
      (allInOpponents.length > 0 && toCall >= bb * 6) ||
      toCall >= bb * 14);

  const { maniac } = getAggressorManiacLevel(state, toCall, priorPot, isFacingAllIn);

  const chooseRaiseTarget = (mult) => {
    const desired = Math.round((state.currentBet + Math.max(bb, state.pot * mult)) / 10) * 10;
    return Math.max(legalActions.minRaiseTo, Math.min(legalActions.maxRaiseTo, desired));
  };

  let decision = { action: "fold" };
  let calledAllIn = false;

  if (isFacingAllIn) {
    // 专门的「面对全下 / 巨额推注」决策分支：按单挑真实胜率 + 性格 + 对手全下狂魔指数接招
    const alreadyCommittedOpps = Math.max(
      1,
      aliveOthers.filter((p) => p.allIn || p.bet >= state.currentBet * 0.8).length
    );
    const extraCallerPenalty = Math.max(0, alreadyCommittedOpps - 1) * 0.035;
    const shortStackDiscount = potOdds < 0.36 ? (0.36 - potOdds) * 0.42 : 0;

    if (state.board.length < 3) {
      const huEq = preflopHeadsUpEquity(aiPlayer.cards);
      // 紧手首手接 77+/AK/AQs，平衡接 77+/AQ+/AJs/KQs，松手接 55+/AT+/KQ；对手连续全下狂推时阈值再降 0.105 狠狠抓鸡！
      const baseNeed = 0.645 + (profile.tight - 0.5) * 0.18;
      const need = Math.max(
        0.50,
        baseNeed - maniac * 0.105 - shortStackDiscount + extraCallerPenalty
      );
      const jitter = (Math.random() - 0.5) * 0.035;
      if (huEq + jitter >= need) {
        decision = legalActions.canCall ? { action: "call" } : { action: "allin" };
        calledAllIn = true;
      } else {
        decision = { action: "fold" };
      }
    } else {
      const pf = detailedPostflopStrength(aiPlayer.cards, state.board, alreadyCommittedOpps);
      let effectiveStrength = pf.strength;
      if (profile.tag === "MONTE_CARLO") {
        const mc = monteCarloEquity(aiPlayer.cards, state.board, alreadyCommittedOpps, 180);
        effectiveStrength = Math.max(effectiveStrength, mc);
      }
      // 翻后面对全下：两对+/超对/强顶对直接跟，对手狂推全下时普通顶对、强听牌、好中对也果断抓鸡
      const scaryPenalty = pf.scaryBoard && pf.category <= 3 ? 0.09 : 0;
      const baseNeed = 0.61 + (profile.tight - 0.5) * 0.15 + scaryPenalty;
      const need = Math.max(
        0.44,
        baseNeed - maniac * 0.15 - shortStackDiscount + extraCallerPenalty
      );
      const jitter = (Math.random() - 0.5) * 0.04;
      if (effectiveStrength + jitter >= need) {
        decision = legalActions.canCall ? { action: "call" } : { action: "allin" };
        calledAllIn = true;
      } else {
        decision = { action: "fold" };
      }
    }
  } else {
    // 常规下注 / 加注分支
    let strength;
    if (state.board.length < 3) {
      strength = preflopStrength(aiPlayer.cards);
    } else {
      const pf = detailedPostflopStrength(aiPlayer.cards, state.board, aliveOpponents);
      strength =
        profile.tag === "MONTE_CARLO"
          ? Math.max(pf.strength * 0.65 + monteCarloEquity(aiPlayer.cards, state.board, aliveOpponents, 160) * 0.35, pf.made * 0.85)
          : pf.strength;
    }

    const noise = (Math.random() - 0.5) * 0.09;
    const effStrength = Math.max(0.05, Math.min(0.99, strength + noise));

    if (legalActions.canCheck) {
      if (legalActions.canRaise && effStrength > 0.61 + (1 - profile.aggr) * 0.17) {
        decision = { action: "raise", raiseTo: chooseRaiseTarget(0.55) };
      } else if (legalActions.canRaise && Math.random() < profile.bluff * 0.35) {
        decision = { action: "raise", raiseTo: chooseRaiseTarget(0.4) };
      } else {
        decision = { action: "check" };
      }
    } else {
      const callThreshold = Math.max(0.18, potOdds + (profile.tight - 0.5) * 0.2 - maniac * 0.1);
      const raiseThreshold = 0.72 + (1 - profile.aggr) * 0.14;

      if (legalActions.canRaise && effStrength >= raiseThreshold) {
        if (effStrength > 0.91 && aiPlayer.chips <= state.pot * 1.5 && legalActions.canAllIn) {
          decision = { action: "allin" };
        } else {
          decision = { action: "raise", raiseTo: chooseRaiseTarget(0.65) };
        }
      } else if (legalActions.canCall && effStrength >= callThreshold) {
        decision = { action: "call" };
      } else if (
        legalActions.canRaise &&
        toCall <= bb * 4 &&
        Math.random() < profile.bluff * 0.25
      ) {
        decision = { action: "raise", raiseTo: chooseRaiseTarget(0.5) };
      } else if (legalActions.canCall && toCall <= bb && effStrength > 0.22) {
        decision = { action: "call" };
      } else {
        decision = { action: "fold" };
      }
    }
  }

  // 安全兜底：确保动作严格落在 legalActions 内
  if (decision.action === "raise" && !legalActions.canRaise) {
    decision = legalActions.canCall ? { action: "call" } : { action: "check" };
  }
  if (decision.action === "allin" && !legalActions.canAllIn) {
    decision = legalActions.canCall ? { action: "call" } : { action: "check" };
  }
  if (decision.action === "call" && !legalActions.canCall) {
    decision = legalActions.canCheck ? { action: "check" } : { action: "fold" };
  }
  if (decision.action === "check" && !legalActions.canCheck) {
    decision = { action: "fold" };
  }

  const speechKey = calledAllIn && profile.lines.callAllin ? "callAllin" : decision.action;
  const speechProb = calledAllIn ? 0.82 : 0.32;
  const speech = Math.random() < speechProb ? pick(profile.lines[speechKey]) : "";
  return { ...decision, speech };
}

module.exports = {
  AI_PROFILES,
  getProfileByName,
  preflopHeadsUpEquity,
  decideAIAction,
};
