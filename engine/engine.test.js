"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { evaluate5, evaluateBest } = require("./evaluator");
const { resolveSidePots } = require("./sidepot");
const { HoldemEngine, EngineError } = require("./holdemEngine");
const {
  DoudizhuEngine,
  classifyDdzPlay,
  canBeatDdzPlay,
  findDdzHint,
  decideDdzAI,
  DDZ_TYPE_NAMES,
} = require("./doudizhuEngine");
const {
  NiuNiuEngine,
  evaluateNiuNiu,
  compareNiuNiu,
  decideNiuNiuAI,
} = require("./niuniuEngine");
const {
  ZhajinhuaEngine,
  evaluateZjhHand,
  compareZjhHands,
  decideZjhAI,
} = require("./zhajinhuaEngine");
const {
  TuolajiEngine,
  DREAM_NATIVE_WILDS,
  createDreamTuolajiDeck,
  evaluateTuolajiHand,
  evaluateDreamHand,
  compareTuolajiHands,
  decideTuolajiAI,
} = require("./tuolajiEngine");
const {
  TractorEngine,
  createTractorDeck,
  isTractorTrump,
  getTractorCardPower,
  classifyTractorPlay,
  validateTractorFollow,
  findTractorHint,
  chooseTractorBury,
  decideTractorAI,
} = require("./tractorEngine");
const { AI_PROFILES, decideAIAction } = require("./ai");

const GOLDEN_PATH = path.resolve(__dirname, "..", "shared", "fixtures", "poker-golden.json");

function card(rankLabel, suit) {
  const map = { J: 11, Q: 12, K: 13, A: 14 };
  const value = map[rankLabel] || Number(rankLabel);
  const color = suit === "♥" || suit === "♦" ? "red" : "black";
  return { suit, color, label: String(rankLabel), value };
}

function testGoldenFixtures() {
  const raw = fs.readFileSync(GOLDEN_PATH, "utf8");
  const golden = JSON.parse(raw);

  assert.ok(Array.isArray(golden.evaluatorCases) && golden.evaluatorCases.length > 0);
  for (const tc of golden.evaluatorCases) {
    const ev = evaluateBest(tc.cards);
    assert.ok(ev, `golden evaluator case ${tc.name} 应返回评估结果`);
    assert.strictEqual(
      ev.category,
      tc.expectedCategory,
      `golden evaluator case ${tc.name}: expected category ${tc.expectedCategory}, got ${ev.category}`
    );
    assert.strictEqual(
      ev.name,
      tc.expectedName,
      `golden evaluator case ${tc.name}: expected name ${tc.expectedName}, got ${ev.name}`
    );
  }

  assert.ok(Array.isArray(golden.sidePotCases) && golden.sidePotCases.length > 0);
  for (const tc of golden.sidePotCases) {
    const evalMap = new Map();
    for (const p of tc.players) {
      if (!p.folded) {
        evalMap.set(p.playerId, { score: p.score, name: "fixture" });
      }
    }
    const res = resolveSidePots(tc.players, evalMap, tc.dealerSeatIndex, tc.expectedPot);
    assert.strictEqual(
      res.distributed,
      tc.expectedPot,
      `golden sidepot case ${tc.name}: distributed 必须等于 expectedPot`
    );
    for (const [playerId, expectedAmount] of Object.entries(tc.expectedPayouts)) {
      assert.strictEqual(
        res.payouts.get(playerId) || 0,
        expectedAmount,
        `golden sidepot case ${tc.name}: player ${playerId} payout mismatch`
      );
    }
  }
}

function testEvaluator() {
  const royal = evaluate5([
    card("A", "♠"),
    card("K", "♠"),
    card("Q", "♠"),
    card("J", "♠"),
    card("10", "♠"),
  ]);
  assert.strictEqual(royal.category, 9);
  assert.strictEqual(royal.name, "皇家同花顺");

  const wheel = evaluate5([
    card("A", "♥"),
    card("2", "♣"),
    card("3", "♦"),
    card("4", "♠"),
    card("5", "♥"),
  ]);
  assert.strictEqual(wheel.category, 4);
  assert.strictEqual(wheel.name, "顺子");
}

function testNonContiguousOddChipDealerAbsent() {
  // 庄家在 seat 7（已离席未参与底池），仅 seat 1 与 seat 3 平分带 1 死钱的 101 底池
  // 顺时针从 seat 7 左侧起：seat 1 距离 2 < seat 3 距离 4，应由 seat 1 拿奇偶尾差 +1（绝不能出现负数取模）
  const players = [
    { playerId: "p1", seatIndex: 1, totalBet: 50, folded: false },
    { playerId: "p3", seatIndex: 3, totalBet: 50, folded: false },
    { playerId: "p6", seatIndex: 6, totalBet: 1, folded: true },
  ];
  const evalMap = new Map([
    ["p1", { score: 800, name: "两对" }],
    ["p3", { score: 800, name: "两对" }],
  ]);
  const res = resolveSidePots(players, evalMap, 7, 101);
  assert.strictEqual(res.distributed, 101);
  assert.strictEqual(res.payouts.get("p1"), 51);
  assert.strictEqual(res.payouts.get("p3"), 50);
}

function testHeadsUpRules() {
  const engine = new HoldemEngine({
    smallBlind: 10,
    bigBlind: 20,
    startingChips: 1000,
    turnTimeoutSec: 30,
    players: [
      { playerId: "p0", seatIndex: 0, nickname: "亚瑟", chips: 1000 },
      { playerId: "p1", seatIndex: 1, nickname: "约翰", chips: 1000 },
    ],
  });

  engine.startHand();
  assert.strictEqual(engine.state.dealerSeat, 0);
  assert.strictEqual(engine.state.sbSeat, 0);
  assert.strictEqual(engine.state.bbSeat, 1);
  assert.strictEqual(engine.state.turnSeat, 0);
  assert.strictEqual(engine.getPlayerById("p0").bet, 10);
  assert.strictEqual(engine.getPlayerById("p1").bet, 20);

  // 脱敏检查 + v2 视图字段检查
  const v0 = engine.getViewForPlayer("p0");
  const v1 = engine.getViewForPlayer("p1");
  assert.strictEqual(v0.gameType, "holdem");
  assert.strictEqual(v0.runout, false);
  assert.strictEqual(v0.turnDeadlineTs, null);
  assert.strictEqual(v0.turnTimeoutSec, 30);
  assert.strictEqual(v0.seats[0].cards[0].hidden, undefined);
  assert.strictEqual(v0.seats[1].cards[0].hidden, true);
  assert.strictEqual(v1.seats[0].cards[0].hidden, true);
  assert.strictEqual(v1.seats[1].cards[0].hidden, undefined);

  engine.applyAction("p0", "call");
  assert.strictEqual(engine.state.turnSeat, 1);
  engine.applyAction("p1", "check");

  assert.strictEqual(engine.state.phase, "flop");
  assert.strictEqual(engine.state.board.length, 3);
  assert.strictEqual(engine.state.turnSeat, 1);

  for (let street = 0; street < 3; street++) {
    engine.applyAction("p1", "check");
    engine.applyAction("p0", "check");
  }
  assert.strictEqual(engine.state.phase, "ended");
  const totalChips = engine.state.players.reduce((s, p) => s + p.chips, 0);
  assert.strictEqual(totalChips, 2000);
}

function testShortBigBlindCurrentBet() {
  // 3 人局：p0(UTG/BTN)=1000, p1(SB)=1000, p2(BB)=5（不足大盲 20）
  // 翻牌前 currentBet 必须保持 20（bigBlind），UTG 跟注需补足 20，摊牌时无人跟注超额部分由 sidepot 退还
  const engine = new HoldemEngine({
    smallBlind: 10,
    bigBlind: 20,
    startingChips: 1000,
    players: [
      { playerId: "p0", seatIndex: 0, nickname: "A", chips: 1000 },
      { playerId: "p1", seatIndex: 1, nickname: "B", chips: 1000 },
      { playerId: "p2", seatIndex: 2, nickname: "ShortBB", chips: 5 },
    ],
  });

  engine.startHand();
  assert.strictEqual(engine.state.bbSeat, 2);
  assert.strictEqual(engine.getPlayerById("p2").allIn, true);
  assert.strictEqual(engine.getPlayerById("p2").bet, 5);
  assert.strictEqual(engine.state.currentBet, 20);
  assert.strictEqual(engine.getLegalActions("p0").callAmount, 20);

  // p0 跟注 20，p1 弃牌 -> 只剩 p0(有筹码) 与 p2(全下 5) -> 触发跑马
  engine.applyAction("p0", "call");
  engine.applyAction("p1", "fold");
  assert.strictEqual(engine.state.runout, true);

  engine.runOutToShowdown();
  assert.strictEqual(engine.state.phase, "ended");
  assert.strictEqual(engine.state.pot, 0);
  const sum = engine.state.players.reduce((s, p) => s + p.chips, 0);
  assert.strictEqual(sum, 2005);
}

function testShortAllInRaiseLock() {
  const engine = new HoldemEngine({
    smallBlind: 10,
    bigBlind: 20,
    startingChips: 1000,
    players: [
      { playerId: "p0", seatIndex: 0, nickname: "A", chips: 1000 },
      { playerId: "p1", seatIndex: 1, nickname: "B", chips: 1000 },
      { playerId: "p2", seatIndex: 2, nickname: "C", chips: 70 },
    ],
  });

  engine.startHand();
  assert.strictEqual(engine.state.turnSeat, 0);
  engine.applyAction("p0", "raise", 60);
  engine.applyAction("p1", "call");
  engine.applyAction("p2", "allin"); // 70

  assert.strictEqual(engine.state.turnSeat, 0);
  const legalP0 = engine.getLegalActions("p0");
  assert.strictEqual(legalP0.canCall, true);
  assert.strictEqual(legalP0.callAmount, 10);
  assert.strictEqual(legalP0.canRaise, false);
  assert.strictEqual(legalP0.canAllIn, false);

  assert.throws(() => engine.applyAction("p0", "raise", 120), EngineError);
  engine.applyAction("p0", "call");
  assert.strictEqual(engine.state.turnSeat, 1);
  assert.strictEqual(engine.getLegalActions("p1").canRaise, false);
}

function testAllInStepRunout() {
  const engine = new HoldemEngine({
    smallBlind: 10,
    bigBlind: 20,
    startingChips: 1000,
    players: [
      { playerId: "p0", seatIndex: 0, nickname: "亚瑟", chips: 500 },
      { playerId: "p1", seatIndex: 1, nickname: "约翰", chips: 500 },
    ],
  });

  engine.startHand();
  engine.applyAction("p0", "allin");
  engine.applyAction("p1", "call");

  // 翻前双方全下 -> 不一步跳完，而是进入逐街跑马态
  assert.strictEqual(engine.state.runout, true);
  assert.strictEqual(engine.state.revealAll, true);
  assert.strictEqual(engine.state.turnSeat, -1);
  assert.strictEqual(engine.state.phase, "preflop");
  assert.strictEqual(engine.state.board.length, 0);

  const viewDuringRunout = engine.getViewForPlayer("p0");
  assert.strictEqual(viewDuringRunout.runout, true);
  assert.strictEqual(viewDuringRunout.seats[1].cards[0].hidden, undefined, "跑马亮牌应展示对手底牌");

  // Step 1: Flop
  engine.stepRunout();
  assert.strictEqual(engine.state.phase, "flop");
  assert.strictEqual(engine.state.board.length, 3);
  assert.strictEqual(engine.state.runout, true);

  // Step 2: Turn
  engine.stepRunout();
  assert.strictEqual(engine.state.phase, "turn");
  assert.strictEqual(engine.state.board.length, 4);
  assert.strictEqual(engine.state.runout, true);

  // Step 3: River
  engine.stepRunout();
  assert.strictEqual(engine.state.phase, "river");
  assert.strictEqual(engine.state.board.length, 5);
  assert.strictEqual(engine.state.runout, true);

  // Step 4: Showdown
  engine.stepRunout();
  assert.strictEqual(engine.state.phase, "ended");
  assert.strictEqual(engine.state.runout, false);
  assert.strictEqual(engine.state.pot, 0);
  const totalChips = engine.state.players.reduce((s, p) => s + p.chips, 0);
  assert.strictEqual(totalChips, 1000);
}

function testMarkPlayerLeftNoDeadlock() {
  // 场景 A：2 人单挑，轮到 p0 行动时 p0 离场 -> p1 立刻获胜结算
  const hu = new HoldemEngine({
    smallBlind: 10,
    bigBlind: 20,
    startingChips: 1000,
    players: [
      { playerId: "p0", seatIndex: 0, nickname: "A", chips: 1000 },
      { playerId: "p1", seatIndex: 1, nickname: "B", chips: 1000 },
    ],
  });
  hu.startHand();
  assert.strictEqual(hu.state.turnSeat, 0);
  hu.markPlayerLeft("p0");
  assert.strictEqual(hu.state.phase, "ended");
  assert.strictEqual(hu.getPlayerById("p0").folded, true);
  assert.strictEqual(hu.getPlayerById("p0").sittingOut, true);
  assert.strictEqual(hu.getPlayerById("p1").winner, true);
  assert.strictEqual(hu.getPlayerById("p1").chips, 1010);

  // 场景 B：3 人局，p0 加注后离场 -> 轮次不卡死，摊牌时 p0 投入的死钱资金守恒，且下一手 p0 不再参与发牌
  const three = new HoldemEngine({
    smallBlind: 10,
    bigBlind: 20,
    startingChips: 1000,
    players: [
      { playerId: "p0", seatIndex: 0, nickname: "A", chips: 1000 },
      { playerId: "p1", seatIndex: 1, nickname: "B", chips: 1000 },
      { playerId: "p2", seatIndex: 2, nickname: "C", chips: 1000 },
    ],
  });
  three.startHand();
  three.applyAction("p0", "raise", 60);
  three.applyAction("p1", "call");
  assert.strictEqual(three.state.turnSeat, 2);
  // 当前轮到 p2，但 p0 先投入 60 后离场；然后 p2 跟注 60 并过牌至摊牌
  three.markPlayerLeft("p0");
  assert.strictEqual(three.state.turnSeat, 2);
  three.applyAction("p2", "call");
  assert.strictEqual(three.state.phase, "flop");
  for (let street = 0; street < 3; street++) {
    const first = three.getPlayerBySeat(three.state.turnSeat);
    three.applyAction(first.playerId, "check");
    const second = three.getPlayerBySeat(three.state.turnSeat);
    three.applyAction(second.playerId, "check");
  }
  assert.strictEqual(three.state.phase, "ended");
  assert.strictEqual(three.state.pot, 0);
  const total3 = three.state.players.reduce((s, p) => s + p.chips, 0);
  assert.strictEqual(total3, 3000, "局中玩家下注后离桌，摊牌总筹码仍须守恒");

  // 开启下一手，已离桌的 p0 应继续 sittingOut
  three.startHand();
  assert.strictEqual(three.getPlayerById("p0").sittingOut, true);
  assert.strictEqual(three.getPlayerById("p0").cards.length, 0);
}

function testRebuyAccumulatesWithoutSwallowingChange() {
  const engine = new HoldemEngine({
    smallBlind: 10,
    bigBlind: 20,
    startingChips: 1000,
    players: [
      { playerId: "p0", seatIndex: 0, nickname: "A", chips: 15 },
      { playerId: "p1", seatIndex: 1, nickname: "B", chips: 1000 },
    ],
  });

  // 玩家剩 15（< BB 20），补码 1000 应累加得到 1015，而不是吞掉 15 变成 1000
  engine.rebuyPlayer("p0", 1000);
  assert.strictEqual(engine.getPlayerById("p0").chips, 1015);
  assert.throws(() => engine.rebuyPlayer("p0", 1000), EngineError);
}

function testEightPlayerAISimulation() {
  const players = Array.from({ length: 8 }, (_, idx) => ({
    playerId: `ai_${idx}`,
    seatIndex: idx,
    nickname: AI_PROFILES[idx].name,
    avatar: AI_PROFILES[idx].avatar,
    isAI: true,
    chips: 1000,
    aiProfile: AI_PROFILES[idx],
  }));

  const engine = new HoldemEngine({
    smallBlind: 10,
    bigBlind: 20,
    startingChips: 1000,
    players,
  });

  for (let hand = 1; hand <= 10; hand++) {
    engine.startHand();
    const initialSum =
      engine.state.pot + engine.state.players.reduce((s, p) => s + p.chips, 0);

    let guard = 0;
    while (engine.state.phase !== "ended") {
      guard += 1;
      assert.ok(guard < 400, "单手牌行动次数异常，疑似死循环");
      if (engine.state.runout) {
        engine.stepRunout();
        continue;
      }
      const actor = engine.getPlayerBySeat(engine.state.turnSeat);
      assert.ok(actor, "轮次座位必须存在");
      const legal = engine.getLegalActions(actor.playerId);
      const dec = decideAIAction(engine.state, actor, legal);
      engine.applyAction(actor.playerId, dec.action, dec.raiseTo || 0, dec.speech);
    }

    const finalSum = engine.state.players.reduce((s, p) => s + p.chips, 0);
    assert.strictEqual(engine.state.pot, 0);
    assert.strictEqual(finalSum, initialSum, `第 ${hand} 手筹码不守恒`);
  }
}

function testAntiShoveAIStrategy() {
  // 验证 1：面对玩家首手直接全下，AI 拿 JJ/AQ 等强起手牌应果断跟注而不是全员秒弃
  const engine = new HoldemEngine({
    smallBlind: 10,
    bigBlind: 20,
    startingChips: 1000,
    players: [
      { playerId: "human", seatIndex: 0, nickname: "亚瑟", chips: 1000 },
      { playerId: "ai1", seatIndex: 1, nickname: "独眼杰克", isAI: true, chips: 1000, aiProfile: AI_PROFILES[0] },
      { playerId: "ai2", seatIndex: 2, nickname: "警长怀亚特", isAI: true, chips: 1000, aiProfile: AI_PROFILES[5] },
    ],
  });
  engine.startHand();
  const ai1 = engine.getPlayerById("ai1");
  const ai2 = engine.getPlayerById("ai2");
  ai1.cards = [card("J", "♠"), card("J", "♥")];
  ai2.cards = [card("A", "♠"), card("Q", "♠")];
  engine.applyAction("human", "allin");
  const legal1 = engine.getLegalActions("ai1");
  const dec1 = decideAIAction(engine.state, ai1, legal1);
  assert.ok(dec1.action === "call" || dec1.action === "allin", `拿 JJ 面对直接全下应果断跟注，实际: ${dec1.action}`);

  // 验证 2：对手连续 3 手狂推全下后，AI 应触发抓全下狂魔模式，用 66 / A9s 等中等牌型抓鸡反杀
  engine.state.opponentStats.human = { hands: 3, allIns: 3, preflopAllIns: 3, overbets: 3 };
  ai1.cards = [card("6", "♣"), card("6", "♦")];
  const decManiac = decideAIAction(engine.state, ai1, legal1);
  assert.ok(
    decManiac.action === "call" || decManiac.action === "allin",
    `对手连推 3 把全下时，独眼杰克拿 66 应抓鸡跟注，实际: ${decManiac.action}`
  );
}

function ddzCard(rankLabel, suit = "♠") {
  if (rankLabel === "SJ") return { id: "SJ", suit: "🃏", color: "black", label: "小王", value: 16 };
  if (rankLabel === "BJ") return { id: "BJ", suit: "👑", color: "red", label: "大王", value: 17 };
  const map = { J: 11, Q: 12, K: 13, A: 14, "2": 15 };
  const value = map[rankLabel] || Number(rankLabel);
  const color = suit === "♥" || suit === "♦" ? "red" : "black";
  return { id: `${suit}${rankLabel}`, suit, color, label: String(rankLabel), value };
}

function nnCard(rankLabel, suit = "♠") {
  const map = { A: 1, J: 11, Q: 12, K: 13 };
  const value = map[rankLabel] || Number(rankLabel);
  const color = suit === "♥" || suit === "♦" ? "red" : "black";
  return { id: `${suit}${rankLabel}`, suit, color, label: String(rankLabel), value };
}

function testDoudizhuClassifyAndCompare() {
  assert.strictEqual(DDZ_TYPE_NAMES.rocket, "王炸");
  assert.strictEqual(DDZ_TYPE_NAMES.airplane_pair, "飞机带对");

  const single3 = classifyDdzPlay([ddzCard("3", "♠")]);
  assert.strictEqual(single3.type, "single");
  assert.strictEqual(single3.mainRank, 3);

  const single2 = classifyDdzPlay([ddzCard("2", "♥")]);
  assert.strictEqual(single2.type, "single");
  assert.strictEqual(single2.mainRank, 15);
  assert.strictEqual(canBeatDdzPlay(single2, single3), true);
  assert.strictEqual(canBeatDdzPlay(single3, single2), false);

  const pairK = classifyDdzPlay([ddzCard("K", "♠"), ddzCard("K", "♥")]);
  assert.strictEqual(pairK.type, "pair");
  assert.strictEqual(pairK.mainRank, 13);

  const triple7 = classifyDdzPlay([ddzCard("7", "♠"), ddzCard("7", "♥"), ddzCard("7", "♣")]);
  assert.strictEqual(triple7.type, "triple");

  const tripleOne = classifyDdzPlay([
    ddzCard("8", "♠"),
    ddzCard("8", "♥"),
    ddzCard("8", "♣"),
    ddzCard("3", "♦"),
  ]);
  assert.strictEqual(tripleOne.type, "triple_one");
  assert.strictEqual(tripleOne.mainRank, 8);

  const tripleTwo = classifyDdzPlay([
    ddzCard("9", "♠"),
    ddzCard("9", "♥"),
    ddzCard("9", "♣"),
    ddzCard("4", "♦"),
    ddzCard("4", "♠"),
  ]);
  assert.strictEqual(tripleTwo.type, "triple_two");
  assert.strictEqual(tripleTwo.mainRank, 9);

  // 顺子（合法 & 含2非法）
  const straight5 = classifyDdzPlay([
    ddzCard("10", "♠"),
    ddzCard("J", "♥"),
    ddzCard("Q", "♣"),
    ddzCard("K", "♦"),
    ddzCard("A", "♠"),
  ]);
  assert.strictEqual(straight5.type, "straight");
  assert.strictEqual(straight5.length, 5);
  assert.strictEqual(straight5.mainRank, 14);

  const badStraightWith2 = classifyDdzPlay([
    ddzCard("J", "♠"),
    ddzCard("Q", "♥"),
    ddzCard("K", "♣"),
    ddzCard("A", "♦"),
    ddzCard("2", "♠"),
  ]);
  assert.strictEqual(badStraightWith2, null, "顺子不可含 2");

  // 连对
  const pairStraight = classifyDdzPlay([
    ddzCard("5", "♠"),
    ddzCard("5", "♥"),
    ddzCard("6", "♠"),
    ddzCard("6", "♥"),
    ddzCard("7", "♠"),
    ddzCard("7", "♥"),
  ]);
  assert.strictEqual(pairStraight.type, "pair_straight");
  assert.strictEqual(pairStraight.length, 3);
  assert.strictEqual(pairStraight.mainRank, 7);

  // 纯飞机
  const airplane = classifyDdzPlay([
    ddzCard("6", "♠"),
    ddzCard("6", "♥"),
    ddzCard("6", "♣"),
    ddzCard("7", "♠"),
    ddzCard("7", "♥"),
    ddzCard("7", "♣"),
  ]);
  assert.strictEqual(airplane.type, "airplane");
  assert.strictEqual(airplane.length, 2);

  // 飞机带单（含四张拆三+单）
  const airplaneSingle = classifyDdzPlay([
    ddzCard("4", "♠"),
    ddzCard("4", "♥"),
    ddzCard("4", "♣"),
    ddzCard("4", "♦"),
    ddzCard("5", "♠"),
    ddzCard("5", "♥"),
    ddzCard("5", "♣"),
    ddzCard("9", "♦"),
  ]);
  assert.strictEqual(airplaneSingle.type, "airplane_single");
  assert.strictEqual(airplaneSingle.length, 2);
  assert.strictEqual(airplaneSingle.mainRank, 5);

  // 飞机带对
  const airplanePair = classifyDdzPlay([
    ddzCard("8", "♠"),
    ddzCard("8", "♥"),
    ddzCard("8", "♣"),
    ddzCard("9", "♠"),
    ddzCard("9", "♥"),
    ddzCard("9", "♣"),
    ddzCard("3", "♠"),
    ddzCard("3", "♥"),
    ddzCard("J", "♠"),
    ddzCard("J", "♥"),
  ]);
  assert.strictEqual(airplanePair.type, "airplane_pair");
  assert.strictEqual(airplanePair.length, 2);
  assert.strictEqual(airplanePair.mainRank, 9);

  // 四带二单 & 四带二对
  const fourTwoSingle = classifyDdzPlay([
    ddzCard("10", "♠"),
    ddzCard("10", "♥"),
    ddzCard("10", "♣"),
    ddzCard("10", "♦"),
    ddzCard("3", "♠"),
    ddzCard("7", "♥"),
  ]);
  assert.strictEqual(fourTwoSingle.type, "four_two_single");
  assert.strictEqual(fourTwoSingle.mainRank, 10);

  const fourTwoPair = classifyDdzPlay([
    ddzCard("Q", "♠"),
    ddzCard("Q", "♥"),
    ddzCard("Q", "♣"),
    ddzCard("Q", "♦"),
    ddzCard("5", "♠"),
    ddzCard("5", "♥"),
    ddzCard("9", "♠"),
    ddzCard("9", "♥"),
  ]);
  assert.strictEqual(fourTwoPair.type, "four_two_pair");
  assert.strictEqual(fourTwoPair.mainRank, 12);

  // 炸弹 & 王炸压制
  const bomb5 = classifyDdzPlay([
    ddzCard("5", "♠"),
    ddzCard("5", "♥"),
    ddzCard("5", "♣"),
    ddzCard("5", "♦"),
  ]);
  const bomb9 = classifyDdzPlay([
    ddzCard("9", "♠"),
    ddzCard("9", "♥"),
    ddzCard("9", "♣"),
    ddzCard("9", "♦"),
  ]);
  const rocket = classifyDdzPlay([ddzCard("SJ"), ddzCard("BJ")]);
  assert.strictEqual(bomb5.type, "bomb");
  assert.strictEqual(rocket.type, "rocket");
  assert.strictEqual(canBeatDdzPlay(bomb5, straight5), true);
  assert.strictEqual(canBeatDdzPlay(bomb9, bomb5), true);
  assert.strictEqual(canBeatDdzPlay(bomb5, bomb9), false);
  assert.strictEqual(canBeatDdzPlay(rocket, bomb9), true);
  assert.strictEqual(canBeatDdzPlay(bomb9, rocket), false);

  // findDdzHint 压制测试
  const hand = [
    ddzCard("3", "♠"),
    ddzCard("6", "♠"),
    ddzCard("6", "♥"),
    ddzCard("6", "♣"),
    ddzCard("6", "♦"),
    ddzCard("SJ"),
    ddzCard("BJ"),
  ];
  const hintBeatBomb5 = findDdzHint(hand, bomb5);
  assert.strictEqual(hintBeatBomb5.length, 4);
  assert.strictEqual(classifyDdzPlay(hintBeatBomb5.map((id) => hand.find((c) => c.id === id))).type, "bomb");
  const hintBeatBomb9 = findDdzHint(hand, bomb9);
  assert.deepStrictEqual(new Set(hintBeatBomb9), new Set(["SJ", "BJ"]));
  assert.strictEqual(findDdzHint(hand, rocket), null);
}

function testDoudizhuRocketBombDoublingSpringAndRedeal() {
  const engine = new DoudizhuEngine({
    baseBet: 10,
    startingChips: 1000,
    players: [
      { playerId: "p0", seatIndex: 0, nickname: "地主甲", chips: 1000 },
      { playerId: "p1", seatIndex: 1, nickname: "农民乙", chips: 1000 },
      { playerId: "p2", seatIndex: 2, nickname: "农民丙", chips: 1000 },
    ],
  });

  engine.startHand();
  assert.strictEqual(engine.state.phase, "bidding");
  // 叫分阶段底牌脱敏
  const bidView = engine.getViewForPlayer("p0");
  assert.strictEqual(bidView.gameType, "doudizhu");
  assert.strictEqual(bidView.kittyCards.length, 3);
  assert.strictEqual(bidView.kittyCards[0].hidden, true);
  assert.strictEqual(bidView.seats[0].cards.length, 17);
  assert.strictEqual(bidView.seats[1].cards[0].hidden, true);

  // 连续 3 次全员不叫 -> 触发自动重发 -> 第 4 轮仍全不叫强制先叫位 1 分地主
  for (let round = 0; round < 4; round++) {
    for (let t = 0; t < 3; t++) {
      const actor = engine.getPlayerBySeat(engine.state.turnSeat);
      engine.applyAction(actor.playerId, "bid", { bid: 0 });
    }
  }
  assert.strictEqual(engine.state.phase, "playing");
  assert.strictEqual(engine.state.landlordSeat, engine.state.firstBidSeat);
  assert.strictEqual(engine.state.bidScore, 1);

  // 构造地主炸弹 + 王炸 + 春天测试：地主连续打 炸弹 -> 王炸 -> 单张 直接走完，农民全程未出牌
  const landlord = engine.getPlayerBySeat(engine.state.landlordSeat);
  const peasants = engine.state.players.filter((p) => p.seatIndex !== engine.state.landlordSeat);
  landlord.cards = [
    ddzCard("BJ"),
    ddzCard("SJ"),
    ddzCard("8", "♠"),
    ddzCard("8", "♥"),
    ddzCard("8", "♣"),
    ddzCard("8", "♦"),
    ddzCard("A", "♠"),
  ];
  peasants[0].cards = [ddzCard("3", "♠"), ddzCard("4", "♠")];
  peasants[1].cards = [ddzCard("3", "♥"), ddzCard("4", "♥")];

  const playingView = engine.getViewForPlayer(landlord.playerId);
  assert.strictEqual(playingView.kittyCards[0].hidden, undefined, "定地主后底牌必须亮明");

  engine.applyAction(landlord.playerId, "play", { cardIds: ["♠8", "♥8", "♣8", "♦8"] });
  assert.strictEqual(engine.state.bombCount, 1);
  assert.strictEqual(engine.state.multiplier, 2);

  engine.applyAction(engine.getPlayerBySeat(engine.state.turnSeat).playerId, "pass");
  engine.applyAction(engine.getPlayerBySeat(engine.state.turnSeat).playerId, "pass");
  assert.strictEqual(engine.state.turnSeat, landlord.seatIndex);

  engine.applyAction(landlord.playerId, "play", { cardIds: ["BJ", "SJ"] });
  assert.strictEqual(engine.state.bombCount, 2);
  assert.strictEqual(engine.state.multiplier, 4);

  engine.applyAction(engine.getPlayerBySeat(engine.state.turnSeat).playerId, "pass");
  engine.applyAction(engine.getPlayerBySeat(engine.state.turnSeat).playerId, "pass");

  // 最后一张走完 -> 触发春天（multiplier 4 * 2 = 8），unitDelta = 10 * 1 * 8 = 80
  engine.applyAction(landlord.playerId, "play", { cardIds: ["♠A"] });
  assert.strictEqual(engine.state.phase, "ended");
  assert.strictEqual(engine.state.winnerSide, "landlord");
  assert.strictEqual(engine.state.isSpring, true);
  assert.strictEqual(engine.state.multiplier, 8);
  assert.strictEqual(landlord.chips, 1160);
  assert.strictEqual(peasants[0].chips, 920);
  assert.strictEqual(peasants[1].chips, 920);
  assert.strictEqual(
    engine.state.players.reduce((s, p) => s + p.chips, 0),
    3000,
    "斗地主结算必须严格筹码守恒"
  );

  // 反春天 + 局中真人离场转为 AI 托管无缝完赛
  const engine2 = new DoudizhuEngine({
    baseBet: 10,
    startingChips: 1000,
    players: [
      { playerId: "h0", seatIndex: 0, nickname: "地主", chips: 1000 },
      { playerId: "h1", seatIndex: 1, nickname: "农民1", chips: 1000 },
      { playerId: "h2", seatIndex: 2, nickname: "农民2", chips: 1000 },
    ],
  });
  engine2.startHand();
  engine2.applyAction("h0", "bid", { bid: 3 });
  assert.strictEqual(engine2.state.landlordSeat, 0);
  engine2.getPlayerById("h0").cards = [ddzCard("3", "♠"), ddzCard("4", "♠")];
  engine2.getPlayerById("h1").cards = [ddzCard("A", "♠")];
  engine2.getPlayerById("h2").cards = [ddzCard("5", "♠"), ddzCard("6", "♠")];
  // 地主只出 1 手，农民1 立即压过走完 -> 触发反春天 x2
  engine2.applyAction("h0", "play", { cardIds: ["♠3"] });
  engine2.applyAction("h1", "play", { cardIds: ["♠A"] });
  assert.strictEqual(engine2.state.phase, "ended");
  assert.strictEqual(engine2.state.winnerSide, "peasant");
  assert.strictEqual(engine2.state.isSpring, true);
  assert.strictEqual(engine2.state.multiplier, 2);
  assert.strictEqual(
    engine2.state.players.reduce((s, p) => s + p.chips, 0),
    3000
  );

  // 下一手测试真人离桌转 AI 托管
  engine2.startHand();
  const departed = engine2.getPlayerById("h1");
  engine2.markPlayerLeft("h1");
  assert.strictEqual(departed.left, true);
  assert.strictEqual(departed.autoManaged, true);
  assert.strictEqual(departed.isAI, true);
  // 全员用 AI 决策跑完，验证绝不死锁
  let guard = 0;
  while (engine2.state.phase !== "ended" && guard < 400) {
    guard += 1;
    const actor = engine2.getPlayerBySeat(engine2.state.turnSeat);
    const legal = engine2.getLegalActions(actor.playerId);
    const dec = decideDdzAI(engine2.state, actor, legal);
    engine2.applyAction(actor.playerId, dec.action, dec, dec.speech);
  }
  assert.strictEqual(engine2.state.phase, "ended", "真人离桌转AI托管后斗地主应顺利完赛");
}

function testDoudizhuThreeAISimulation() {
  const engine = new DoudizhuEngine({
    baseBet: 10,
    startingChips: 1000,
    players: [0, 1, 2].map((i) => ({
      playerId: `ddz_ai_${i}`,
      seatIndex: i,
      nickname: AI_PROFILES[i].name,
      avatar: AI_PROFILES[i].avatar,
      isAI: true,
      chips: 1000,
      aiProfile: AI_PROFILES[i],
    })),
  });

  for (let hand = 1; hand <= 15; hand++) {
    engine.startHand();
    const initialSum = engine.state.players.reduce((s, p) => s + p.chips, 0);
    let guard = 0;

    while (engine.state.phase !== "ended") {
      guard += 1;
      assert.ok(guard < 500, `斗地主第 ${hand} 局步数过多，疑似死循环`);
      const actor = engine.getPlayerBySeat(engine.state.turnSeat);
      assert.ok(actor, "斗地主轮次玩家必须存在");
      const legal = engine.getLegalActions(actor.playerId);
      const dec = decideDdzAI(engine.state, actor, legal);
      engine.applyAction(actor.playerId, dec.action, dec, dec.speech);
    }

    const finalSum = engine.state.players.reduce((s, p) => s + p.chips, 0);
    assert.strictEqual(finalSum, initialSum, `斗地主第 ${hand} 局总筹码必须守恒`);
    for (const p of engine.state.players) {
      assert.ok(p.chips >= 0, "筹码不可为负");
    }
  }
}

function testNiuNiuEvaluatorAndCompare() {
  // 五小牛 (rank 13, mult 5) 且优先于炸弹牛
  const wuXiao = evaluateNiuNiu([
    nnCard("A", "♠"),
    nnCard("2", "♥"),
    nnCard("2", "♣"),
    nnCard("2", "♦"),
    nnCard("3", "♠"),
  ]);
  assert.strictEqual(wuXiao.rank, 13);
  assert.strictEqual(wuXiao.mult, 5);
  assert.strictEqual(wuXiao.name, "五小牛");

  const aaaa2 = evaluateNiuNiu([
    nnCard("A", "♠"),
    nnCard("A", "♥"),
    nnCard("A", "♣"),
    nnCard("A", "♦"),
    nnCard("2", "♠"),
  ]);
  assert.strictEqual(aaaa2.rank, 13, "AAAA2 总点数=6<=10且全<5，优先判定五小牛");

  // 炸弹牛 (rank 12, mult 4) 且优先于五花牛
  const zhaDan = evaluateNiuNiu([
    nnCard("J", "♠"),
    nnCard("J", "♥"),
    nnCard("J", "♣"),
    nnCard("J", "♦"),
    nnCard("Q", "♠"),
  ]);
  assert.strictEqual(zhaDan.rank, 12);
  assert.strictEqual(zhaDan.mult, 4);
  assert.strictEqual(zhaDan.name, "炸弹牛");

  // 五花牛 (rank 11, mult 5)
  const wuHua = evaluateNiuNiu([
    nnCard("J", "♠"),
    nnCard("J", "♥"),
    nnCard("Q", "♣"),
    nnCard("K", "♦"),
    nnCard("K", "♠"),
  ]);
  assert.strictEqual(wuHua.rank, 11);
  assert.strictEqual(wuHua.mult, 5);
  assert.strictEqual(wuHua.name, "五花牛");

  // 牛牛 (rank 10, mult 3) — 10 J Q K K 不是五花牛，应是牛牛
  const niuNiu = evaluateNiuNiu([
    nnCard("10", "♠"),
    nnCard("J", "♥"),
    nnCard("Q", "♣"),
    nnCard("K", "♦"),
    nnCard("K", "♠"),
  ]);
  assert.strictEqual(niuNiu.rank, 10);
  assert.strictEqual(niuNiu.mult, 3);
  assert.strictEqual(niuNiu.name, "牛牛");
  assert.deepStrictEqual(niuNiu.bullGroup, [0, 1, 2]);

  // 牛七 (rank 7, mult 2)
  const niu7 = evaluateNiuNiu([
    nnCard("3", "♠"),
    nnCard("7", "♥"),
    nnCard("10", "♣"),
    nnCard("2", "♦"),
    nnCard("5", "♠"),
  ]);
  assert.strictEqual(niu7.rank, 7);
  assert.strictEqual(niu7.mult, 2);
  assert.strictEqual(niu7.name, "牛七");
  assert.deepStrictEqual(niu7.bullGroup, [0, 1, 2]);
  const first3Sum = niu7.orderedCards.slice(0, 3).reduce((s, c) => s + Math.min(10, c.value), 0);
  assert.strictEqual(first3Sum % 10, 0, "orderedCards 前 3 张必须凑满 10 的倍数");

  // 无牛 (rank 0, mult 1) + 同 rank 比最大牌点数与花色
  const noBullSpadeK = evaluateNiuNiu([
    nnCard("A", "♠"),
    nnCard("2", "♥"),
    nnCard("5", "♣"),
    nnCard("6", "♦"),
    nnCard("K", "♠"),
  ]);
  const noBullHeartK = evaluateNiuNiu([
    nnCard("A", "♥"),
    nnCard("2", "♣"),
    nnCard("5", "♦"),
    nnCard("6", "♠"),
    nnCard("K", "♥"),
  ]);
  assert.strictEqual(noBullSpadeK.rank, 0);
  assert.strictEqual(noBullSpadeK.name, "无牛");
  assert.deepStrictEqual(noBullSpadeK.bullGroup, []);
  assert.ok(compareNiuNiu(noBullSpadeK, noBullHeartK) > 0, "同无牛且最大牌同 K 时 ♠ 应大于 ♥");
  assert.ok(compareNiuNiu(wuXiao, zhaDan) > 0);
  assert.ok(compareNiuNiu(zhaDan, wuHua) > 0);
  assert.ok(compareNiuNiu(wuHua, niuNiu) > 0);
  assert.ok(compareNiuNiu(niuNiu, niu7) > 0);
  assert.ok(compareNiuNiu(niu7, noBullSpadeK) > 0);
}

function testNiuNiuMaskingBankerCapAndSimulation() {
  // 1. 验证明牌遮罩（自己看 4 明 + 1 暗，对手全 5 暗）与庄家破产按比例赔付守恒
  const capEngine = new NiuNiuEngine({
    baseBet: 100,
    startingChips: 500,
    players: [
      { playerId: "p0", seatIndex: 0, nickname: "庄家", chips: 100 },
      { playerId: "p1", seatIndex: 1, nickname: "闲甲", chips: 500 },
      { playerId: "p2", seatIndex: 2, nickname: "闲乙", chips: 500 },
    ],
  });
  capEngine.startHand();
  const v0 = capEngine.getViewForPlayer("p0");
  assert.strictEqual(v0.gameType, "niuniu");
  assert.strictEqual(v0.phase, "robbing");
  assert.strictEqual(v0.seats[0].cards.length, 5);
  assert.strictEqual(v0.seats[0].cards[3].hidden, undefined);
  assert.strictEqual(v0.seats[0].cards[4].hidden, true);
  assert.strictEqual(v0.seats[1].cards.every((c) => c.hidden === true), true);

  // 指定手牌：p0 无牛抢 3 倍当庄，p1 / p2 均为牛牛各押 5 倍，庄家筹码仅 100 不够赔付
  capEngine.getPlayerById("p0").cards = [
    nnCard("A", "♦"),
    nnCard("2", "♦"),
    nnCard("4", "♦"),
    nnCard("8", "♦"),
    nnCard("9", "♦"),
  ];
  capEngine.getPlayerById("p1").cards = [
    nnCard("10", "♠"),
    nnCard("J", "♠"),
    nnCard("Q", "♠"),
    nnCard("K", "♠"),
    nnCard("10", "♥"),
  ];
  capEngine.getPlayerById("p2").cards = [
    nnCard("10", "♣"),
    nnCard("J", "♣"),
    nnCard("Q", "♣"),
    nnCard("K", "♣"),
    nnCard("10", "♦"),
  ];

  capEngine.applyAction("p0", "rob", { mult: 3 });
  capEngine.applyAction("p1", "rob", { mult: 0 });
  capEngine.applyAction("p2", "rob", { mult: 0 });
  assert.strictEqual(capEngine.state.phase, "betting");
  assert.strictEqual(capEngine.state.bankerSeat, 0);
  assert.strictEqual(capEngine.state.bankerMult, 3);

  capEngine.applyAction("p1", "bet", { mult: 5 });
  capEngine.applyAction("p2", "bet", { mult: 5 });
  assert.strictEqual(capEngine.state.phase, "ended");
  assert.strictEqual(capEngine.getPlayerById("p0").chips, 0, "庄家筹码不可跌破 0");
  assert.strictEqual(capEngine.getPlayerById("p1").chips, 550);
  assert.strictEqual(capEngine.getPlayerById("p2").chips, 550);
  assert.strictEqual(
    capEngine.state.players.reduce((s, p) => s + p.chips, 0),
    1100,
    "庄家筹码不足封顶赔付时总筹码仍须 100% 守恒"
  );

  // 1b. 验证斗牛局中离场 + autoActPendingHumans 防卡顿
  const leaveNn = new NiuNiuEngine({
    baseBet: 10,
    startingChips: 500,
    players: [
      { playerId: "n0", seatIndex: 0, nickname: "玩家0", chips: 500 },
      { playerId: "n1", seatIndex: 1, nickname: "玩家1", chips: 500 },
    ],
  });
  leaveNn.startHand();
  leaveNn.markPlayerLeft("n0");
  assert.strictEqual(leaveNn.getPlayerById("n0").left, true);
  assert.strictEqual(leaveNn.getPlayerById("n0").sittingOut, true);
  // 剩余玩家超时托管 -> 抢庄/下注自动推进到 ended 且筹码守恒
  leaveNn.autoActPendingHumans("timeout");
  if (leaveNn.state.phase === "betting") {
    leaveNn.autoActPendingHumans("timeout");
  }
  assert.strictEqual(leaveNn.state.phase, "ended");
  assert.strictEqual(
    leaveNn.state.players.reduce((s, p) => s + p.chips, 0),
    1000
  );

  // 2. 6 AI 连续 15 局完整模拟 + 筹码守恒
  const simPlayers = Array.from({ length: 6 }, (_, i) => ({
    playerId: `nn_ai_${i}`,
    seatIndex: i,
    nickname: AI_PROFILES[i].name,
    avatar: AI_PROFILES[i].avatar,
    isAI: true,
    chips: 1000,
    aiProfile: AI_PROFILES[i],
  }));
  const sim = new NiuNiuEngine({ baseBet: 10, startingChips: 1000, players: simPlayers });

  for (let hand = 1; hand <= 15; hand++) {
    sim.startHand();
    const initialSum = sim.state.players.reduce((s, p) => s + p.chips, 0);

    let guard = 0;
    while (sim.state.phase !== "ended") {
      guard += 1;
      assert.ok(guard < 50, `斗牛第 ${hand} 局步数异常`);
      const pendingAIs = sim.getPendingAIPlayers();
      assert.ok(pendingAIs.length > 0, "未结束时必有待行动 AI");
      for (const ai of pendingAIs) {
        if (sim.state.phase === "ended") break;
        const dec = decideNiuNiuAI(sim.state, ai);
        sim.applyAction(ai.playerId, dec.action, dec, dec.speech);
      }
    }

    const finalSum = sim.state.players.reduce((s, p) => s + p.chips, 0);
    assert.strictEqual(finalSum, initialSum, `斗牛第 ${hand} 局总筹码必须守恒`);
    for (const p of sim.state.players) {
      assert.ok(p.chips >= 0, "斗牛玩家筹码不可为负");
    }
  }
}

function zjhCard(rankLabel, suit = "♠") {
  const map = { J: 11, Q: 12, K: 13, A: 14 };
  const value = map[rankLabel] || Number(rankLabel);
  const color = suit === "♥" || suit === "♦" ? "red" : "black";
  return { id: `${suit}${rankLabel}`, suit, color, label: String(rankLabel), value };
}

function trCard(deckNo, rankLabel, suit = "♠") {
  if (rankLabel === "SJ") {
    return { id: `d${deckNo}_SJ`, deck: deckNo, suit: "🃏", color: "black", label: "小王", value: 16 };
  }
  if (rankLabel === "BJ") {
    return { id: `d${deckNo}_BJ`, deck: deckNo, suit: "👑", color: "red", label: "大王", value: 17 };
  }
  const map = { J: 11, Q: 12, K: 13, A: 14 };
  const value = map[rankLabel] || Number(rankLabel);
  const color = suit === "♥" || suit === "♦" ? "red" : "black";
  return { id: `d${deckNo}_${suit}${rankLabel}`, deck: deckNo, suit, color, label: String(rankLabel), value };
}

function testDoudizhuRobMode() {
  // 默认与非法参数回退为 score
  const defaultEng = new DoudizhuEngine({
    baseBet: 10,
    ddzBidMode: "invalid_mode",
    players: [0, 1, 2].map((i) => ({ playerId: `d${i}`, seatIndex: i, nickname: `P${i}`, chips: 1000 })),
  });
  assert.strictEqual(defaultEng.ddzBidMode, "score");

  // 场景 A：叫地主 -> 抢 -> 抢 -> 叫地主者反抢 -> x4
  const eng = new DoudizhuEngine({
    baseBet: 10,
    ddzBidMode: "rob",
    startingChips: 1000,
    players: [0, 1, 2].map((i) => ({ playerId: `r${i}`, seatIndex: i, nickname: `R${i}`, chips: 1000 })),
  });
  eng.startHand();
  assert.strictEqual(eng.state.ddzBidMode, "rob");
  assert.strictEqual(eng.state.bidSubPhase, "call");
  const legal0 = eng.getLegalActions("r0");
  assert.strictEqual(legal0.ddzBidMode, "rob");
  assert.strictEqual(legal0.bidSubPhase, "call");
  assert.strictEqual(legal0.canCallLandlord, true);
  assert.strictEqual(legal0.canRobLandlord, false);
  assert.strictEqual(legal0.canPassBid, true);
  assert.deepStrictEqual(legal0.validBids, [0, 1]);

  // r0 叫地主（别名 call）
  eng.applyAction("r0", "call");
  assert.strictEqual(eng.state.bidSubPhase, "rob");
  assert.strictEqual(eng.state.callerSeat, 0);
  assert.strictEqual(eng.state.turnSeat, 1);
  assert.strictEqual(eng.getLegalActions("r1").canRobLandlord, true);

  // r1 抢地主（别名 rob）-> x2
  eng.applyAction("r1", "rob");
  assert.strictEqual(eng.state.robCount, 1);
  assert.strictEqual(eng.state.multiplier, 2);
  assert.strictEqual(eng.state.turnSeat, 2);

  // r2 不抢（别名 pass_bid）-> 回到 r0 决定是否反抢
  eng.applyAction("r2", "pass_bid");
  assert.strictEqual(eng.state.phase, "bidding");
  assert.strictEqual(eng.state.turnSeat, 0);

  // r0 反抢 -> x4 并立刻成为地主
  eng.applyAction("r0", "bid", { bid: 1 });
  assert.strictEqual(eng.state.phase, "playing");
  assert.strictEqual(eng.state.landlordSeat, 0);
  assert.strictEqual(eng.state.bidScore, 1);
  assert.strictEqual(eng.state.multiplier, 4);
  assert.strictEqual(eng.getPlayerById("r0").cards.length, 20);

  // 场景 B：r0 不叫 -> r1 不叫 -> r2 叫地主 -> 立刻成为地主 x1
  const engB = new DoudizhuEngine({
    baseBet: 10,
    ddzBidMode: "rob",
    players: [0, 1, 2].map((i) => ({ playerId: `b${i}`, seatIndex: i, nickname: `B${i}`, chips: 1000 })),
  });
  engB.startHand();
  engB.applyAction("b0", "bid", { bid: 0 });
  engB.applyAction("b1", "bid", { bid: 0 });
  engB.applyAction("b2", "bid", { bid: 1 });
  assert.strictEqual(engB.state.phase, "playing");
  assert.strictEqual(engB.state.landlordSeat, 2);
  assert.strictEqual(engB.state.multiplier, 1);

  // 场景 C：4 轮全员不叫 -> 重发 3 次后强制先叫位坐庄
  const engC = new DoudizhuEngine({
    baseBet: 10,
    ddzBidMode: "rob",
    players: [0, 1, 2].map((i) => ({ playerId: `c${i}`, seatIndex: i, nickname: `C${i}`, chips: 1000 })),
  });
  engC.startHand();
  for (let round = 0; round < 4; round++) {
    for (let t = 0; t < 3; t++) {
      const actor = engC.getPlayerBySeat(engC.state.turnSeat);
      engC.applyAction(actor.playerId, "bid", { bid: 0 });
    }
  }
  assert.strictEqual(engC.state.phase, "playing");
  assert.strictEqual(engC.state.landlordSeat, engC.state.firstBidSeat);
  assert.strictEqual(engC.state.bidScore, 1);

  // 场景 D：3 AI 抢地主模式 15 局模拟 + 筹码守恒
  const sim = new DoudizhuEngine({
    baseBet: 10,
    ddzBidMode: "rob",
    startingChips: 1000,
    players: [0, 1, 2].map((i) => ({
      playerId: `rob_ai_${i}`,
      seatIndex: i,
      nickname: AI_PROFILES[i].name,
      isAI: true,
      chips: 1000,
      aiProfile: AI_PROFILES[i],
    })),
  });
  for (let hand = 1; hand <= 15; hand++) {
    sim.startHand();
    const initialSum = sim.state.players.reduce((s, p) => s + p.chips, 0);
    let guard = 0;
    while (sim.state.phase !== "ended") {
      guard += 1;
      assert.ok(guard < 500, `斗地主抢地主模式第 ${hand} 局步数异常`);
      const actor = sim.getPlayerBySeat(sim.state.turnSeat);
      const legal = sim.getLegalActions(actor.playerId);
      const dec = decideDdzAI(sim.state, actor, legal);
      sim.applyAction(actor.playerId, dec.action, dec, dec.speech);
    }
    assert.strictEqual(sim.state.players.reduce((s, p) => s + p.chips, 0), initialSum);
  }
}

function testZhajinhuaRulesAndSimulation() {
  const leopardA = evaluateZjhHand([zjhCard("A", "♠"), zjhCard("A", "♥"), zjhCard("A", "♣")]);
  const sfAKQ = evaluateZjhHand([zjhCard("A", "♠"), zjhCard("K", "♠"), zjhCard("Q", "♠")]);
  const sfA23 = evaluateZjhHand([zjhCard("A", "♥"), zjhCard("2", "♥"), zjhCard("3", "♥")]);
  const sf234 = evaluateZjhHand([zjhCard("2", "♦"), zjhCard("3", "♦"), zjhCard("4", "♦")]);
  const flush = evaluateZjhHand([zjhCard("K", "♣"), zjhCard("9", "♣"), zjhCard("4", "♣")]);
  const straight = evaluateZjhHand([zjhCard("Q", "♠"), zjhCard("J", "♥"), zjhCard("10", "♣")]);
  const pair = evaluateZjhHand([zjhCard("8", "♠"), zjhCard("8", "♦"), zjhCard("3", "♣")]);
  const high = evaluateZjhHand([zjhCard("A", "♠"), zjhCard("9", "♥"), zjhCard("4", "♦")]);
  const special235 = evaluateZjhHand([zjhCard("2", "♠"), zjhCard("3", "♥"), zjhCard("5", "♣")]);
  const flush235 = evaluateZjhHand([zjhCard("2", "♠"), zjhCard("3", "♠"), zjhCard("5", "♠")]);

  assert.strictEqual(leopardA.rank, 5);
  assert.strictEqual(sfAKQ.rank, 4);
  assert.strictEqual(sfA23.rank, 4);
  assert.deepStrictEqual(sfA23.tiebreakers.slice(0, 3), [3, 2, 1]);
  assert.strictEqual(flush.rank, 3);
  assert.strictEqual(straight.rank, 2);
  assert.strictEqual(pair.rank, 1);
  assert.strictEqual(high.rank, 0);
  assert.strictEqual(special235.is235, true);
  assert.strictEqual(flush235.rank, 3);
  assert.strictEqual(flush235.is235, false);

  assert.ok(compareZjhHands(sf234, sfA23) > 0, "234 同花顺应大于 A23 同花顺");
  assert.ok(compareZjhHands(sfAKQ, sf234) > 0);
  assert.ok(compareZjhHands(special235, leopardA) > 0, "不同花色 235 反杀豹子");
  assert.ok(compareZjhHands(leopardA, special235) < 0);
  assert.ok(compareZjhHands(pair, special235) > 0, "235 对非豹子按普通散牌算");

  // 花色决胜
  const hiSpade = evaluateZjhHand([zjhCard("A", "♠"), zjhCard("K", "♥"), zjhCard("9", "♣")]);
  const hiHeart = evaluateZjhHand([zjhCard("A", "♥"), zjhCard("K", "♠"), zjhCard("9", "♦")]);
  assert.ok(compareZjhHands(hiSpade, hiHeart) > 0, "同点散牌最大牌花色 ♠ > ♥");

  // 手牌遮罩（未看牌本人也不可见）+ 第 1 轮不可比牌（3人局）+ look 不消耗回合 + 比牌淘汰
  const eng = new ZhajinhuaEngine({
    baseBet: 10,
    startingChips: 500,
    players: [
      { playerId: "z0", seatIndex: 0, nickname: "甲", chips: 500 },
      { playerId: "z1", seatIndex: 1, nickname: "乙", chips: 500 },
      { playerId: "z2", seatIndex: 2, nickname: "丙", chips: 500 },
    ],
  });
  eng.startHand();
  const firstSeat = eng.state.turnSeat;
  const firstId = eng.getPlayerBySeat(firstSeat).playerId;
  const offTurnId = eng.state.players.find((p) => p.seatIndex !== firstSeat).playerId;
  const vBefore = eng.getViewForPlayer(firstId);
  assert.strictEqual(vBefore.gameType, "zhajinhua");
  assert.strictEqual(vBefore.seats[firstSeat].cards.every((c) => c.hidden === true), true, "未看牌本人也须隐藏手牌");
  assert.strictEqual(vBefore.legalActions.canLook, true);
  assert.strictEqual(vBefore.legalActions.canCompare, false, "3 人第 1 轮禁止比牌");

  // 非本人回合允许提前看牌，且不影响当前 turnSeat
  const vOffBefore = eng.getViewForPlayer(offTurnId);
  assert.strictEqual(vOffBefore.legalActions.isMyTurn, false);
  assert.strictEqual(vOffBefore.legalActions.canLook, true, "非本人回合应允许看牌");
  eng.applyAction(offTurnId, "look");
  assert.strictEqual(eng.state.turnSeat, firstSeat, "非本人回合 look 不得改变 turnSeat");
  assert.strictEqual(eng.getPlayerById(offTurnId).hasLooked, true);

  eng.applyAction(firstId, "look");
  assert.strictEqual(eng.state.turnSeat, firstSeat, "look 不得消耗行动回合");
  const vAfter = eng.getViewForPlayer(firstId);
  assert.strictEqual(vAfter.seats[firstSeat].cards.every((c) => !c.hidden), true);
  assert.strictEqual(vAfter.legalActions.callCost, 20, "看牌后跟注翻倍");

  // 本轮 3 人全跟进入第 2 轮
  eng.applyAction(firstId, "call");
  eng.applyAction(eng.getPlayerBySeat(eng.state.turnSeat).playerId, "call");
  eng.applyAction(eng.getPlayerBySeat(eng.state.turnSeat).playerId, "call");
  assert.strictEqual(eng.state.roundNo, 2);

  // 指定手牌让 z1 胜 z0
  const p0 = eng.getPlayerById("z0");
  const p1 = eng.getPlayerById("z1");
  const p2 = eng.getPlayerById("z2");
  p0.cards = [zjhCard("2", "♠"), zjhCard("4", "♥"), zjhCard("7", "♣")];
  p0.handEval = evaluateZjhHand(p0.cards);
  p1.cards = [zjhCard("A", "♠"), zjhCard("A", "♥"), zjhCard("A", "♣")];
  p1.handEval = evaluateZjhHand(p1.cards);
  p2.cards = [zjhCard("9", "♦"), zjhCard("10", "♦"), zjhCard("J", "♦")];
  p2.handEval = evaluateZjhHand(p2.cards);

  const cur = eng.getPlayerBySeat(eng.state.turnSeat);
  const target = eng.state.players.find((p) => p.playerId === "z0" && p.seatIndex !== cur.seatIndex) || p1;
  eng.applyAction(cur.playerId, "compare", { targetSeat: target.seatIndex });
  assert.ok(eng.state.lastCompare !== null);
  const loser = eng.getPlayerBySeat(eng.state.lastCompare.loserSeat);
  assert.strictEqual(loser.eliminated, true);

  // 离场弃牌防死锁
  const survivorBeforeLeave = eng.state.players.filter((p) => !p.folded && !p.eliminated);
  eng.markPlayerLeft(survivorBeforeLeave[0].playerId);
  assert.strictEqual(eng.state.phase, "ended");
  assert.strictEqual(eng.state.players.reduce((s, p) => s + p.chips, 0), 1500);

  // 短码全下边池守恒
  const shortEng = new ZhajinhuaEngine({
    baseBet: 10,
    startingChips: 500,
    players: [
      { playerId: "s0", seatIndex: 0, nickname: "短码", chips: 30 },
      { playerId: "s1", seatIndex: 1, nickname: "富豪1", chips: 500 },
      { playerId: "s2", seatIndex: 2, nickname: "富豪2", chips: 500 },
    ],
  });
  shortEng.startHand();
  let guardShort = 0;
  while (shortEng.state.phase !== "ended" && guardShort < 100) {
    guardShort += 1;
    const actor = shortEng.getPlayerBySeat(shortEng.state.turnSeat);
    const legal = shortEng.getLegalActions(actor.playerId);
    const dec = decideZjhAI(shortEng.state, actor, legal);
    shortEng.applyAction(actor.playerId, dec.action, dec, dec.speech);
  }
  assert.strictEqual(shortEng.state.phase, "ended");
  assert.strictEqual(shortEng.state.players.reduce((s, p) => s + p.chips, 0), 1030);
  assert.ok(shortEng.state.players.every((p) => p.chips >= 0));

  // 6 AI 连续 15 局完整模拟
  const sim = new ZhajinhuaEngine({
    baseBet: 10,
    startingChips: 1000,
    players: Array.from({ length: 6 }, (_, i) => ({
      playerId: `zjh_ai_${i}`,
      seatIndex: i,
      nickname: AI_PROFILES[i].name,
      isAI: true,
      chips: 1000,
      aiProfile: AI_PROFILES[i],
    })),
  });
  for (let hand = 1; hand <= 15; hand++) {
    sim.startHand();
    const initialSum = sim.state.pot + sim.state.players.reduce((s, p) => s + p.chips, 0);
    let guard = 0;
    while (sim.state.phase !== "ended") {
      guard += 1;
      assert.ok(guard < 500, `炸金花第 ${hand} 局步数过多，疑似死循环`);
      const actor = sim.getPlayerBySeat(sim.state.turnSeat);
      const legal = sim.getLegalActions(actor.playerId);
      const dec = decideZjhAI(sim.state, actor, legal);
      sim.applyAction(actor.playerId, dec.action, dec, dec.speech);
    }
    assert.strictEqual(sim.state.pot, 0);
    assert.strictEqual(sim.state.players.reduce((s, p) => s + p.chips, 0), initialSum);
    assert.ok(sim.state.players.every((p) => p.chips >= 0));
  }
}

function testTractorRulesAndSimulation() {
  const deck = createTractorDeck();
  assert.strictEqual(deck.length, 108);
  assert.strictEqual(new Set(deck.map((c) => c.id)).size, 108);

  // 级牌=5、主花色=♠ 下的主副判定与连续牌力测试
  assert.strictEqual(isTractorTrump(trCard(1, "5", "♥"), 5, "♠"), true);
  assert.strictEqual(isTractorTrump(trCard(1, "SJ"), 5, "♠"), true);
  assert.strictEqual(isTractorTrump(trCard(1, "6", "♥"), 5, "♠"), false);

  // 副牌跳过 levelRank=5：♥4 与 ♥6 相邻构成拖拉机
  const p4 = getTractorCardPower(trCard(1, "4", "♥"), 5, "♠");
  const p6 = getTractorCardPower(trCard(1, "6", "♥"), 5, "♠");
  assert.strictEqual(p6 - p4, 1);
  const sideTractor = classifyTractorPlay(
    [trCard(1, "4", "♥"), trCard(2, "4", "♥"), trCard(1, "6", "♥"), trCard(2, "6", "♥")],
    5,
    "♠"
  );
  assert.ok(sideTractor && sideTractor.type === "tractor" && sideTractor.pairCount === 2);

  // 副级牌对 + 主级牌对 -> 拖拉机
  const levelTractor = classifyTractorPlay(
    [trCard(1, "5", "♥"), trCard(2, "5", "♥"), trCard(1, "5", "♠"), trCard(2, "5", "♠")],
    5,
    "♠"
  );
  assert.ok(levelTractor && levelTractor.type === "tractor" && levelTractor.group === "trump");

  // 主级牌对 + 小王对 -> 拖拉机
  const trumpSjTractor = classifyTractorPlay(
    [trCard(1, "5", "♠"), trCard(2, "5", "♠"), trCard(1, "SJ"), trCard(2, "SJ")],
    5,
    "♠"
  );
  assert.ok(trumpSjTractor && trumpSjTractor.type === "tractor" && trumpSjTractor.group === "trump");

  // 无主（NT）下任意级牌对 + 小王对 -> 拖拉机
  const ntLevelSjTractor = classifyTractorPlay(
    [trCard(1, "5", "♦"), trCard(2, "5", "♦"), trCard(1, "SJ"), trCard(2, "SJ")],
    5,
    "NT"
  );
  assert.ok(ntLevelSjTractor && ntLevelSjTractor.type === "tractor" && ntLevelSjTractor.group === "trump");

  // 不同花色副级牌对组合不构成拖拉机
  const badOffSuitTractor = classifyTractorPlay(
    [trCard(1, "5", "♥"), trCard(2, "5", "♥"), trCard(1, "5", "♣"), trCard(2, "5", "♣")],
    5,
    "♠"
  );
  assert.strictEqual(badOffSuitTractor, null);

  // 不同花色两张牌不构成对子
  assert.strictEqual(classifyTractorPlay([trCard(1, "K", "♠"), trCard(1, "K", "♥")], 5, "♠"), null);

  // 跟牌校验：有对子必须跟对子
  const handWithPair = [trCard(1, "7", "♥"), trCard(2, "7", "♥"), trCard(1, "9", "♥"), trCard(1, "A", "♣")];
  const leadPair = classifyTractorPlay([trCard(1, "8", "♥"), trCard(2, "8", "♥")], 5, "♠");
  assert.strictEqual(
    validateTractorFollow([trCard(1, "7", "♥"), trCard(1, "9", "♥")], handWithPair, leadPair, 5, "♠").ok,
    false
  );
  assert.strictEqual(
    validateTractorFollow([trCard(1, "7", "♥"), trCard(2, "7", "♥")], handWithPair, leadPair, 5, "♠").ok,
    true
  );

  // 4 AI 连续 6 局完整模拟（校验 25 墩、亮主/埋底/跟牌、筹码守恒、等级范围与离场托管）
  const sim = new TractorEngine({
    baseBet: 10,
    startingChips: 1000,
    players: [0, 1, 2, 3].map((i) => ({
      playerId: `tr_ai_${i}`,
      seatIndex: i,
      nickname: AI_PROFILES[i].name,
      isAI: true,
      chips: 1000,
      aiProfile: AI_PROFILES[i],
    })),
  });
  for (let hand = 1; hand <= 6; hand++) {
    sim.startHand();
    const initialSum = sim.state.players.reduce((s, p) => s + p.chips, 0);
    assert.strictEqual(sim.state.phase, "calling");
    let guard = 0;
    while (sim.state.phase !== "ended") {
      guard += 1;
      assert.ok(guard < 300, `升级第 ${hand} 局步数异常`);
      const actor = sim.getPlayerBySeat(sim.state.turnSeat);
      const legal = sim.getLegalActions(actor.playerId);
      const dec = decideTractorAI(sim.state, actor, legal);
      sim.applyAction(actor.playerId, dec.action, dec, dec.speech);
    }
    assert.ok(sim.state.trickNo >= 1 && sim.state.trickNo <= 25, "升级墩数应在 1..25 之间");
    assert.ok(sim.state.players.every((p) => p.cards.length === 0), "升级结束时所有玩家手牌应恰好出空");
    assert.strictEqual(sim.state.players.reduce((s, p) => s + p.chips, 0), initialSum);
    assert.ok(sim.state.teamLevels[0] >= 2 && sim.state.teamLevels[0] <= 14);
    assert.ok(sim.state.teamLevels[1] >= 2 && sim.state.teamLevels[1] <= 14);
    // 验证 hintBuryIds 与 findTractorHint 可直接用于托管
    const v = sim.getViewForPlayer("tr_ai_0");
    assert.strictEqual(v.gameType, "tractor");
    assert.strictEqual(v.kittyCards.length, 8);
    assert.strictEqual(v.revealAll, true);
  }

  // 真人离场转 AI 托管不死锁
  const leaveTr = new TractorEngine({
    baseBet: 10,
    startingChips: 1000,
    players: [0, 1, 2, 3].map((i) => ({
      playerId: `tl_${i}`,
      seatIndex: i,
      nickname: `P${i}`,
      isAI: i > 0,
      chips: 1000,
    })),
  });
  leaveTr.startHand();
  leaveTr.markPlayerLeft("tl_0");
  assert.strictEqual(leaveTr.getPlayerById("tl_0").isAI, true);
  assert.strictEqual(leaveTr.getPlayerById("tl_0").autoManaged, true);
  let guardLeave = 0;
  while (leaveTr.state.phase !== "ended" && guardLeave < 300) {
    guardLeave += 1;
    const actor = leaveTr.getPlayerBySeat(leaveTr.state.turnSeat);
    const legal = leaveTr.getLegalActions(actor.playerId);
    if (leaveTr.state.phase === "calling") {
      leaveTr.applyAction(actor.playerId, "pass_call");
    } else if (leaveTr.state.phase === "burying") {
      leaveTr.applyAction(actor.playerId, "bury", { cardIds: chooseTractorBury(actor.cards, leaveTr.state.levelRank, leaveTr.state.trumpSuit) });
    } else {
      leaveTr.applyAction(actor.playerId, "play", { cardIds: findTractorHint(actor.cards, leaveTr.state.trickLeadPlay, leaveTr.state.levelRank, leaveTr.state.trumpSuit) });
    }
  }
  assert.strictEqual(leaveTr.state.phase, "ended");
  assert.strictEqual(leaveTr.state.players.reduce((s, p) => s + p.chips, 0), 4000);
}

function testTuolajiClassicAndDream() {
  const tlCard = (rankLabel, suit) => {
    const map = { J: 11, Q: 12, K: 13, A: 14 };
    const value = map[rankLabel] || Number(rankLabel);
    const color = suit === "♥" || suit === "♦" ? "red" : "black";
    return { id: `${suit}${rankLabel}`, suit, color, label: String(rankLabel), value };
  };

  // ==================== 1) 标准拖拉机 classic 牌型 ====================
  const baozi = evaluateTuolajiHand([tlCard("K", "♠"), tlCard("K", "♥"), tlCard("K", "♣")]);
  const straightFlush = evaluateTuolajiHand([tlCard("9", "♥"), tlCard("10", "♥"), tlCard("J", "♥")]);
  const straight = evaluateTuolajiHand([tlCard("9", "♠"), tlCard("10", "♥"), tlCard("J", "♣")]);
  const flush = evaluateTuolajiHand([tlCard("2", "♠"), tlCard("9", "♠"), tlCard("K", "♠")]);
  const pair = evaluateTuolajiHand([tlCard("8", "♠"), tlCard("8", "♥"), tlCard("A", "♣")]);
  const high = evaluateTuolajiHand([tlCard("A", "♠"), tlCard("K", "♥"), tlCard("9", "♣")]);

  assert.strictEqual(baozi.rank, 5);
  assert.strictEqual(straightFlush.rank, 4);
  assert.strictEqual(straight.rank, 3, "标准拖拉机：顺子 rank 必须为 3");
  assert.strictEqual(flush.rank, 2, "标准拖拉机：同花 rank 必须为 2");
  assert.strictEqual(pair.rank, 1);
  assert.strictEqual(high.rank, 0);
  assert.ok(compareTuolajiHands(straight, flush) > 0, "拖拉机：顺子必须大于同花！");
  assert.ok(compareTuolajiHands(straightFlush, straight) > 0);
  assert.ok(compareTuolajiHands(baozi, straightFlush) > 0);

  // A23 最小顺子 / AKQ 最大顺子
  const wheel = evaluateTuolajiHand([tlCard("A", "♠"), tlCard("2", "♥"), tlCard("3", "♣")]);
  const s234 = evaluateTuolajiHand([tlCard("2", "♠"), tlCard("3", "♥"), tlCard("4", "♣")]);
  const akq = evaluateTuolajiHand([tlCard("A", "♠"), tlCard("K", "♥"), tlCard("Q", "♣")]);
  assert.strictEqual(wheel.rank, 3);
  assert.deepStrictEqual(wheel.tiebreakers.slice(0, 3), [3, 2, 1]);
  assert.ok(compareTuolajiHands(s234, wheel) > 0, "234 应大于 A23");
  assert.ok(compareTuolajiHands(akq, s234) > 0, "AKQ 应大于 234");

  // 235 规则：非同花 AND 同花 235 均 is235=true 且反杀豹子
  const offSuit235 = evaluateTuolajiHand([tlCard("2", "♠"), tlCard("3", "♥"), tlCard("5", "♣")]);
  const twoSuit235 = evaluateTuolajiHand([tlCard("2", "♠"), tlCard("3", "♠"), tlCard("5", "♣")]);
  const suited235 = evaluateTuolajiHand([tlCard("2", "♦"), tlCard("3", "♦"), tlCard("5", "♦")]);
  assert.strictEqual(offSuit235.is235, true);
  assert.strictEqual(offSuit235.rank, 0);
  assert.strictEqual(twoSuit235.is235, true);
  assert.strictEqual(suited235.is235, true, "同花 235 也必须标记 is235=true");
  assert.strictEqual(suited235.rank, 2, "同花 235 常规牌型为同花 rank=2");
  assert.ok(compareTuolajiHands(offSuit235, baozi) > 0, "非同花 235 反杀豹子");
  assert.ok(compareTuolajiHands(twoSuit235, baozi) > 0, "两同花 235 反杀豹子");
  assert.ok(compareTuolajiHands(suited235, baozi) > 0, "同花 235 也必须反杀豹子");
  assert.ok(compareTuolajiHands(suited235, pair) > 0, "同花 235 对非豹子按同花算 > 对子");
  assert.ok(compareTuolajiHands(straight, suited235) > 0, "顺子 > 同花 235");
  assert.ok(compareTuolajiHands(pair, offSuit235) > 0, "对子 > 非同花 235");

  // 标准拖拉机引擎：look 不耗回合 + 脱敏 + 第1轮禁止比牌 + 离桌弃牌 + 6AI 模拟
  const classicEng = new TuolajiEngine({
    tuolajiMode: "classic",
    baseBet: 10,
    startingChips: 500,
    players: [
      { playerId: "tc0", seatIndex: 0, nickname: "甲", chips: 500 },
      { playerId: "tc1", seatIndex: 1, nickname: "乙", chips: 500 },
      { playerId: "tc2", seatIndex: 2, nickname: "丙", chips: 500 },
    ],
  });
  assert.strictEqual(classicEng.isSimultaneousPhase(), false);
  classicEng.startHand();
  const cFirst = classicEng.state.turnSeat;
  const cFirstId = classicEng.getPlayerBySeat(cFirst).playerId;
  const cOffId = classicEng.state.players.find((p) => p.seatIndex !== cFirst).playerId;
  const cv0 = classicEng.getViewForPlayer(cFirstId);
  assert.strictEqual(cv0.gameType, "tuolaji");
  assert.strictEqual(cv0.tuolajiMode, "classic");
  assert.strictEqual(cv0.legalActions.tuolajiMode, "classic");
  assert.strictEqual(cv0.legalActions.canCompare, false);
  assert.strictEqual(cv0.seats[cFirst].cards.every((c) => c.hidden === true), true);
  assert.strictEqual(classicEng.getLegalActions(cOffId).canLook, true, "classic 非本人回合允许看牌");
  classicEng.applyAction(cOffId, "look");
  assert.strictEqual(classicEng.state.turnSeat, cFirst, "classic 非本人回合 look 不改变 turnSeat");
  classicEng.applyAction(cFirstId, "look");
  assert.strictEqual(classicEng.state.turnSeat, cFirst, "classic look 不消耗回合");
  assert.strictEqual(classicEng.getLegalActions(cFirstId).callCost, 20);
  classicEng.markPlayerLeft(cFirstId);
  assert.strictEqual(classicEng.getPlayerById(cFirstId).folded, true);
  assert.notStrictEqual(classicEng.state.turnSeat, cFirst);

  const classicSim = new TuolajiEngine({
    tuolajiMode: "classic",
    baseBet: 10,
    startingChips: 1000,
    players: Array.from({ length: 6 }, (_, i) => ({
      playerId: `tlc_ai_${i}`,
      seatIndex: i,
      nickname: AI_PROFILES[i].name,
      isAI: true,
      chips: 1000,
      aiProfile: AI_PROFILES[i],
    })),
  });
  for (let hand = 1; hand <= 15; hand++) {
    classicSim.startHand();
    const initialSum = classicSim.state.pot + classicSim.state.players.reduce((s, p) => s + p.chips, 0);
    let guard = 0;
    while (classicSim.state.phase !== "ended") {
      guard += 1;
      assert.ok(guard < 500, `classic 拖拉机第 ${hand} 局步数异常`);
      const actor = classicSim.getPlayerBySeat(classicSim.state.turnSeat);
      const legal = classicSim.getLegalActions(actor.playerId);
      const dec = decideTuolajiAI(classicSim.state, actor, legal);
      classicSim.applyAction(actor.playerId, dec.action, dec, dec.speech);
    }
    assert.strictEqual(classicSim.state.pot, 0);
    assert.strictEqual(classicSim.state.players.reduce((s, p) => s + p.chips, 0), initialSum);
    assert.ok(classicSim.state.players.every((p) => p.chips >= 0));
  }

  // ==================== 2) 梦幻拖拉机 dream 牌型与严格 235 规则 ====================
  const dOff25 = evaluateDreamHand([tlCard("2", "♥"), tlCard("5", "♠")]);
  const dSuited25 = evaluateDreamHand([tlCard("2", "♠"), tlCard("5", "♠")]);
  const dOff23 = evaluateDreamHand([tlCard("2", "♥"), tlCard("3", "♠")]);
  const dSuited23 = evaluateDreamHand([tlCard("2", "♠"), tlCard("3", "♠")]);
  const dOff35 = evaluateDreamHand([tlCard("3", "♥"), tlCard("5", "♠")]);
  const dSuited35 = evaluateDreamHand([tlCard("3", "♠"), tlCard("5", "♠")]);
  const dPairK = evaluateDreamHand([tlCard("K", "♠"), tlCard("K", "♥")]);

  assert.strictEqual(dOff25.is235, true, "梦幻模式：非同花 2+5 必须 is235=true");
  assert.strictEqual(dSuited25.is235, true, "梦幻模式：同花 2+5 必须 is235=true");
  assert.strictEqual(dOff25.wildCard.isWild, true);
  assert.strictEqual(dSuited25.rank, 2, "同花 2+5 最佳万能牌应构成同花(rank=2)");
  assert.strictEqual(dOff25.rank, 1, "非同花 2+5 最佳万能牌应构成对5(rank=1)");
  assert.ok(compareTuolajiHands(dOff25, dPairK) > 0, "梦幻模式：2+5 反杀豹子 KKK");
  assert.ok(compareTuolajiHands(dSuited25, dPairK) > 0, "梦幻模式：同花 2+5 反杀豹子 KKK");

  assert.strictEqual(dOff23.is235, false, "梦幻模式：2+3 严禁触发 is235");
  assert.strictEqual(dOff23.rank, 3, "梦幻模式：非同花 2+3 补 4 成顺子 432");
  assert.strictEqual(dSuited23.is235, false, "梦幻模式：同花 2+3 严禁触发 is235");
  assert.strictEqual(dSuited23.rank, 4, "梦幻模式：同花 2+3 补 4 成同花顺 432");
  assert.strictEqual(dOff35.is235, false, "梦幻模式：3+5 严禁触发 is235");
  assert.strictEqual(dOff35.rank, 3, "梦幻模式：非同花 3+5 补 4 成顺子 543");
  assert.strictEqual(dSuited35.is235, false, "梦幻模式：同花 3+5 严禁触发 is235");
  assert.strictEqual(dSuited35.rank, 4, "梦幻模式：同花 3+5 补 4 成同花顺 543");
  assert.strictEqual(dPairK.rank, 5, "梦幻模式：对K 补 K 成豹子");

  // 真牌花色决胜（避免未决平局）
  const dSuitSpade = evaluateDreamHand([tlCard("A", "♠"), tlCard("9", "♥")]);
  const dSuitClub = evaluateDreamHand([tlCard("A", "♣"), tlCard("9", "♦")]);
  assert.ok(compareTuolajiHands(dSuitSpade, dSuitClub) > 0, "梦幻模式真牌花色必须能决出胜负");

  // 梦幻模式 55 张牌堆 & 大小王/白牌 3 张原生赖子
  const dDeck55 = createDreamTuolajiDeck();
  assert.strictEqual(dDeck55.length, 55, "梦幻模式牌堆应为 55 张");
  assert.strictEqual(new Set(dDeck55.map((c) => c.id)).size, 55);
  assert.strictEqual(dDeck55.filter((c) => c.isNativeWild).length, 3);
  const bigJoker = DREAM_NATIVE_WILDS.find((c) => c.id === "BIG_JOKER");
  const smallJoker = DREAM_NATIVE_WILDS.find((c) => c.id === "SMALL_JOKER");
  const whiteCard = DREAM_NATIVE_WILDS.find((c) => c.id === "WHITE_CARD");

  const d8SmallJoker = evaluateDreamHand([tlCard("8", "♠"), smallJoker]);
  const d8HeartBigJoker = evaluateDreamHand([tlCard("8", "♥"), bigJoker]);
  const d2White = evaluateDreamHand([tlCard("2", "♦"), whiteCard]);
  const dDoubleJoker = evaluateDreamHand([bigJoker, smallJoker]);
  const dSmallWhite = evaluateDreamHand([smallJoker, whiteCard]);
  const dRealPair8 = evaluateDreamHand([tlCard("8", "♠"), tlCard("8", "♥")]);

  assert.strictEqual(d8SmallJoker.rank, 5, "8 + 小王 应直接成豹子");
  assert.strictEqual(d8SmallJoker.tiebreakers[0], 8);
  assert.strictEqual(d8SmallJoker.is235, false);
  assert.strictEqual(d2White.rank, 5, "2 + 白牌 应直接成 222 豹子");
  assert.strictEqual(d2White.tiebreakers[0], 2);
  assert.strictEqual(d2White.is235, false);
  assert.strictEqual(dDoubleJoker.rank, 5, "大王 + 小王 应直接成 AAA 豹子");
  assert.strictEqual(dDoubleJoker.tiebreakers[0], 14);
  assert.strictEqual(dSmallWhite.rank, 5, "小王 + 白牌 应直接成 AAA 豹子");
  assert.strictEqual(dSmallWhite.tiebreakers[0], 14);
  assert.ok(compareTuolajiHands(dOff25, d8SmallJoker) > 0, "2+5 仍反杀 8+小王 凑成的豹子");
  assert.ok(compareTuolajiHands(d8SmallJoker, d8HeartBigJoker) > 0, "♠8+小王 > ♥8+大王");
  assert.ok(compareTuolajiHands(dRealPair8, d8SmallJoker) > 0, "实对 ♠8♥8 > ♣/♠8+小王");
  assert.ok(compareTuolajiHands(dDoubleJoker, d8SmallJoker) > 0, "双王 AAA > 8+小王 888");

  // 梦幻模式：同步下注、遮罩、25反杀豹子、补牌、牌堆耗尽、庄家破产、通杀、离桌
  const buildRiggedDeck = (bottomToTop) => [...bottomToTop];
  // 弹出顺序为数组末尾 -> 先发 3 人各 2 张（2 轮）
  // Seat0(庄家): K♠ K♥ (豹子), Seat1: 2♦ 5♣ (25杀豹), Seat2: 4♣ 8♦ (对8)
  const deck1 = buildRiggedDeck([
    // 补牌预留 4 张（反杀后庄家与 Seat1 各补 2 张）
    tlCard("7", "♣"), tlCard("3", "♦"), tlCard("6", "♠"), tlCard("9", "♣"),
    // round 2: s2, s1, s0
    tlCard("8", "♦"), tlCard("5", "♣"), tlCard("K", "♥"),
    // round 1: s2, s1, s0
    tlCard("4", "♣"), tlCard("2", "♦"), tlCard("K", "♠"),
  ]);
  const dreamEng = new TuolajiEngine({
    tuolajiMode: "dream",
    baseBet: 20,
    startingChips: 500,
    deckFactory: () => [...deck1],
    players: [
      { playerId: "td0", seatIndex: 0, nickname: "庄家", chips: 500 },
      { playerId: "td1", seatIndex: 1, nickname: "闲1", chips: 500 },
      { playerId: "td2", seatIndex: 2, nickname: "闲2", isAI: true, chips: 500 },
    ],
  });
  dreamEng.startHand();
  assert.strictEqual(dreamEng.isSimultaneousPhase(), true);
  assert.strictEqual(dreamEng.state.phase, "betting");
  assert.strictEqual(dreamEng.state.bankerSeat, 0);
  assert.strictEqual(dreamEng.getPendingAIPlayers().length, 1);
  assert.strictEqual(dreamEng.getPendingHumanPlayers().length, 1);

  // 遮罩验证：闲1 看到自己 2 张牌和万能牌，看不到庄家与闲2的牌与万能牌
  const dv1 = dreamEng.getViewForPlayer("td1");
  assert.strictEqual(dv1.seats[1].cards.every((c) => !c.hidden), true);
  assert.strictEqual(dv1.seats[1].wildCard.isWild, true);
  assert.strictEqual(dv1.seats[1].is235, true);
  assert.strictEqual(dv1.seats[0].cards.every((c) => c.hidden === true), true);
  assert.strictEqual(dv1.seats[0].wildCard, null);
  assert.strictEqual(dv1.seats[0].handName, "");

  // 闲2 AI 下注 x2，闲1 真人下注 x5 -> 进入 opening 阶段
  dreamEng.applyAction("td2", "bet", { mult: 2 });
  assert.strictEqual(dreamEng.state.phase, "betting");
  dreamEng.applyAction("td1", "bet", { mult: 5 });
  assert.strictEqual(dreamEng.state.phase, "opening");
  assert.strictEqual(dreamEng.isSimultaneousPhase(), false);
  assert.strictEqual(dreamEng.state.turnSeat, 0);

  // 庄家(豹子)开闲1(25) -> triggered235=true, 闲1 反杀 +100，双方补牌 redealt=true，deck 剩余 0
  dreamEng.applyAction("td0", "open", { targetSeat: 1 });
  assert.strictEqual(dreamEng.state.lastDuel.bankerWon, false);
  assert.strictEqual(dreamEng.state.lastDuel.triggered235, true);
  assert.strictEqual(dreamEng.state.lastDuel.amount, 100);
  assert.strictEqual(dreamEng.state.lastDuel.redealt, true);
  assert.strictEqual(dreamEng.getPlayerById("td0").chips, 400);
  assert.strictEqual(dreamEng.getPlayerById("td1").chips, 600);
  assert.strictEqual(dreamEng.getPlayerById("td1").defeated, false);
  assert.strictEqual(dreamEng.state.deck.length, 0);

  // 强行让闲1 新牌再次胜庄家 -> 牌堆不足 4 张 -> deck_exhausted
  const p0 = dreamEng.getPlayerById("td0");
  const p1 = dreamEng.getPlayerById("td1");
  p0.cards = [tlCard("2", "♣"), tlCard("7", "♦")];
  p0.handEval = evaluateDreamHand(p0.cards);
  p1.cards = [tlCard("A", "♠"), tlCard("A", "♦")];
  p1.handEval = evaluateDreamHand(p1.cards);
  dreamEng.applyAction("td0", "open", { targetSeat: 1 });
  assert.strictEqual(dreamEng.state.phase, "ended");
  assert.strictEqual(dreamEng.state.endReason, "deck_exhausted");
  assert.strictEqual(dreamEng.state.nextBankerSeat, 1);
  assert.strictEqual(dreamEng.state.revealAll, true);
  assert.strictEqual(dreamEng.state.turnSeat, -1);
  assert.strictEqual(dreamEng.state.players.reduce((s, p) => s + p.chips, 0), 1500);

  // 验证 all_cleared 与下一手轮庄到 nextBankerSeat=1
  dreamEng.startHand();
  assert.strictEqual(dreamEng.state.bankerSeat, 1);
  dreamEng.autoActPendingHumans("timeout");
  dreamEng.applyAction("td2", "bet", { mult: 1 });
  assert.strictEqual(dreamEng.state.phase, "opening");
  // 给新庄家 td1 发豹子 AAA，通杀 td0 与 td2
  dreamEng.getPlayerById("td1").cards = [tlCard("A", "♠"), tlCard("A", "♥")];
  dreamEng.getPlayerById("td1").handEval = evaluateDreamHand(dreamEng.getPlayerById("td1").cards);
  dreamEng.getPlayerById("td0").cards = [tlCard("3", "♣"), tlCard("8", "♦")];
  dreamEng.getPlayerById("td0").handEval = evaluateDreamHand(dreamEng.getPlayerById("td0").cards);
  dreamEng.getPlayerById("td2").cards = [tlCard("4", "♣"), tlCard("9", "♦")];
  dreamEng.getPlayerById("td2").handEval = evaluateDreamHand(dreamEng.getPlayerById("td2").cards);
  dreamEng.applyAction("td1", "open", { targetSeat: 0 });
  assert.strictEqual(dreamEng.getPlayerById("td0").defeated, true);
  assert.strictEqual(dreamEng.state.phase, "opening");
  dreamEng.applyAction("td1", "open", { targetSeat: 2 });
  assert.strictEqual(dreamEng.state.phase, "ended");
  assert.strictEqual(dreamEng.state.endReason, "all_cleared");
  assert.strictEqual(dreamEng.getPlayerById("td1").winsCount, 2);

  // 验证 banker_busted
  const bustEng = new TuolajiEngine({
    tuolajiMode: "dream",
    baseBet: 50,
    startingChips: 250,
    players: [
      { playerId: "b0", seatIndex: 0, nickname: "脆庄", chips: 100 },
      { playerId: "b1", seatIndex: 1, nickname: "重炮", chips: 500 },
    ],
  });
  bustEng.startHand();
  bustEng.applyAction("b1", "bet", { mult: 5 }); // stake 250 > banker 100
  bustEng.getPlayerById("b0").cards = [tlCard("2", "♣"), tlCard("7", "♦")];
  bustEng.getPlayerById("b0").handEval = evaluateDreamHand(bustEng.getPlayerById("b0").cards);
  bustEng.getPlayerById("b1").cards = [tlCard("A", "♠"), tlCard("A", "♦")];
  bustEng.getPlayerById("b1").handEval = evaluateDreamHand(bustEng.getPlayerById("b1").cards);
  bustEng.applyAction("b0", "open", { targetSeat: 1 });
  assert.strictEqual(bustEng.state.phase, "ended");
  assert.strictEqual(bustEng.state.endReason, "banker_busted");
  assert.strictEqual(bustEng.getPlayerById("b0").chips, 0);
  assert.strictEqual(bustEng.getPlayerById("b1").chips, 600);

  // 验证离桌：闲家离桌出局 / 庄家离桌 AI 接管
  const leaveEng = new TuolajiEngine({
    tuolajiMode: "dream",
    baseBet: 10,
    startingChips: 500,
    players: [
      { playerId: "l0", seatIndex: 0, nickname: "庄", chips: 500 },
      { playerId: "l1", seatIndex: 1, nickname: "闲1", chips: 500 },
      { playerId: "l2", seatIndex: 2, nickname: "闲2", chips: 500 },
    ],
  });
  leaveEng.startHand();
  leaveEng.markPlayerLeft("l1");
  assert.strictEqual(leaveEng.getPlayerById("l1").defeated, true);
  leaveEng.markPlayerLeft("l0");
  assert.strictEqual(leaveEng.getPlayerById("l0").isAI, true);
  assert.strictEqual(leaveEng.getPlayerById("l0").autoManaged, true);
  leaveEng.applyAction("l2", "bet", { mult: 1 });
  assert.strictEqual(leaveEng.state.phase, "opening");

  // 梦幻模式 6 AI 连续 15 局模拟，严格零和守恒
  const dreamSim = new TuolajiEngine({
    tuolajiMode: "dream",
    baseBet: 10,
    startingChips: 1000,
    players: Array.from({ length: 6 }, (_, i) => ({
      playerId: `tld_ai_${i}`,
      seatIndex: i,
      nickname: AI_PROFILES[i].name,
      isAI: true,
      chips: 1000,
      aiProfile: AI_PROFILES[i],
    })),
  });
  for (let hand = 1; hand <= 15; hand++) {
    dreamSim.startHand();
    const initialSum = dreamSim.state.players.reduce((s, p) => s + p.chips, 0);
    let guard = 0;
    while (dreamSim.state.phase !== "ended") {
      guard += 1;
      assert.ok(guard < 200, `dream 拖拉机第 ${hand} 局步数异常`);
      if (dreamSim.isSimultaneousPhase()) {
        const ai = dreamSim.getPendingAIPlayers()[0];
        const dec = decideTuolajiAI(dreamSim.state, ai, dreamSim.getLegalActions(ai.playerId));
        dreamSim.applyAction(ai.playerId, dec.action, dec, dec.speech);
      } else {
        const actor = dreamSim.getPlayerBySeat(dreamSim.state.turnSeat);
        const dec = decideTuolajiAI(dreamSim.state, actor, dreamSim.getLegalActions(actor.playerId));
        dreamSim.applyAction(actor.playerId, dec.action, dec, dec.speech);
      }
    }
    assert.ok(["all_cleared", "banker_busted", "deck_exhausted"].includes(dreamSim.state.endReason));
    assert.strictEqual(dreamSim.state.players.reduce((s, p) => s + p.chips, 0), initialSum);
    assert.ok(dreamSim.state.players.every((p) => p.chips >= 0));
  }

  // ==================== 3) 梦幻拖拉机通开全场（open_all）测试 ====================
  // 3a. 庄家豹子全胜 2 家 -> 一次通开直接 all_cleared
  const oaWinEng = new TuolajiEngine({
    tuolajiMode: "dream",
    baseBet: 20,
    startingChips: 500,
    players: [
      { playerId: "oa0", seatIndex: 0, nickname: "通开庄", chips: 500 },
      { playerId: "oa1", seatIndex: 1, nickname: "闲A", chips: 500 },
      { playerId: "oa2", seatIndex: 2, nickname: "闲B", chips: 500 },
    ],
  });
  oaWinEng.startHand();
  oaWinEng.getPlayerById("oa0").cards = [tlCard("A", "♠"), tlCard("A", "♥")];
  oaWinEng.getPlayerById("oa0").handEval = evaluateDreamHand(oaWinEng.getPlayerById("oa0").cards);
  oaWinEng.getPlayerById("oa1").cards = [tlCard("4", "♣"), tlCard("7", "♦")];
  oaWinEng.getPlayerById("oa1").handEval = evaluateDreamHand(oaWinEng.getPlayerById("oa1").cards);
  oaWinEng.getPlayerById("oa2").cards = [tlCard("6", "♣"), tlCard("9", "♦")];
  oaWinEng.getPlayerById("oa2").handEval = evaluateDreamHand(oaWinEng.getPlayerById("oa2").cards);
  oaWinEng.applyAction("oa1", "bet", { mult: 2 });
  oaWinEng.applyAction("oa2", "bet", { mult: 3 });
  assert.strictEqual(oaWinEng.getLegalActions("oa0").canOpenAll, true);
  oaWinEng.applyAction("oa0", "open_all");
  assert.strictEqual(oaWinEng.state.phase, "ended");
  assert.strictEqual(oaWinEng.state.endReason, "all_cleared");
  assert.strictEqual(oaWinEng.state.lastDuel.isOpenAll, true);
  assert.strictEqual(oaWinEng.state.lastDuel.wonCount, 2);
  assert.strictEqual(oaWinEng.state.lastDuel.lostCount, 0);
  assert.strictEqual(oaWinEng.state.lastDuel.netDelta, 100);
  assert.strictEqual(oaWinEng.getPlayerById("oa0").chips, 600);
  assert.strictEqual(oaWinEng.state.players.reduce((s, p) => s + p.chips, 0), 1500);

  // 3b. 混合胜负（1家被通杀 + 1家持 2+5 反杀豹子）-> 存活方与庄家各补 2 张（共 4 张）
  const oaMixEng = new TuolajiEngine({
    tuolajiMode: "dream",
    baseBet: 20,
    startingChips: 500,
    players: [
      { playerId: "om0", seatIndex: 0, nickname: "混庄", chips: 500 },
      { playerId: "om1", seatIndex: 1, nickname: "反杀闲", chips: 500 },
      { playerId: "om2", seatIndex: 2, nickname: "输家闲", chips: 500 },
    ],
  });
  oaMixEng.startHand();
  const deckBeforeMix = oaMixEng.state.deck.length;
  oaMixEng.getPlayerById("om0").cards = [tlCard("K", "♠"), tlCard("K", "♥")];
  oaMixEng.getPlayerById("om0").handEval = evaluateDreamHand(oaMixEng.getPlayerById("om0").cards);
  oaMixEng.getPlayerById("om1").cards = [tlCard("2", "♦"), tlCard("5", "♣")];
  oaMixEng.getPlayerById("om1").handEval = evaluateDreamHand(oaMixEng.getPlayerById("om1").cards);
  oaMixEng.getPlayerById("om2").cards = [tlCard("3", "♣"), tlCard("8", "♦")];
  oaMixEng.getPlayerById("om2").handEval = evaluateDreamHand(oaMixEng.getPlayerById("om2").cards);
  oaMixEng.applyAction("om1", "bet", { mult: 5 });
  oaMixEng.applyAction("om2", "bet", { mult: 2 });
  oaMixEng.applyAction("om0", "open_all");
  assert.strictEqual(oaMixEng.state.phase, "opening");
  assert.strictEqual(oaMixEng.getPlayerById("om2").defeated, true);
  assert.strictEqual(oaMixEng.getPlayerById("om1").defeated, false);
  assert.strictEqual(oaMixEng.state.lastDuel.isOpenAll, true);
  assert.strictEqual(oaMixEng.state.lastDuel.triggered235, true);
  assert.strictEqual(oaMixEng.state.lastDuel.redealt, true);
  assert.strictEqual(oaMixEng.state.lastDuel.netDelta, -60);
  assert.strictEqual(oaMixEng.state.deck.length, deckBeforeMix - 4);
  assert.strictEqual(oaMixEng.state.players.reduce((s, p) => s + p.chips, 0), 1500);
  assert.strictEqual(oaMixEng.getLegalActions("om0").canOpenAll, false, "仅剩 1 名存活闲家时 canOpenAll 为 false");

  // 3c. 余牌不足 2 * (1 + survivors) 触发 deck_exhausted
  oaMixEng.state.deck = oaMixEng.state.deck.slice(0, 3);
  oaMixEng.getPlayerById("om0").cards = [tlCard("2", "♣"), tlCard("7", "♦")];
  oaMixEng.getPlayerById("om0").handEval = evaluateDreamHand(oaMixEng.getPlayerById("om0").cards);
  oaMixEng.getPlayerById("om1").cards = [tlCard("A", "♠"), tlCard("A", "♦")];
  oaMixEng.getPlayerById("om1").handEval = evaluateDreamHand(oaMixEng.getPlayerById("om1").cards);
  oaMixEng.applyAction("om0", "open_all");
  assert.strictEqual(oaMixEng.state.phase, "ended");
  assert.strictEqual(oaMixEng.state.endReason, "deck_exhausted");
  assert.strictEqual(oaMixEng.state.players.reduce((s, p) => s + p.chips, 0), 1500);

  // 3d. 庄家破产 banker_busted 零和守恒
  const oaBustEng = new TuolajiEngine({
    tuolajiMode: "dream",
    baseBet: 50,
    startingChips: 500,
    players: [
      { playerId: "ob0", seatIndex: 0, nickname: "脆庄", chips: 100 },
      { playerId: "ob1", seatIndex: 1, nickname: "赢A", chips: 500 },
      { playerId: "ob2", seatIndex: 2, nickname: "赢B", chips: 500 },
    ],
  });
  oaBustEng.startHand();
  oaBustEng.getPlayerById("ob0").cards = [tlCard("2", "♣"), tlCard("7", "♦")];
  oaBustEng.getPlayerById("ob0").handEval = evaluateDreamHand(oaBustEng.getPlayerById("ob0").cards);
  oaBustEng.getPlayerById("ob1").cards = [tlCard("A", "♠"), tlCard("A", "♦")];
  oaBustEng.getPlayerById("ob1").handEval = evaluateDreamHand(oaBustEng.getPlayerById("ob1").cards);
  oaBustEng.getPlayerById("ob2").cards = [tlCard("K", "♠"), tlCard("K", "♦")];
  oaBustEng.getPlayerById("ob2").handEval = evaluateDreamHand(oaBustEng.getPlayerById("ob2").cards);
  oaBustEng.applyAction("ob1", "bet", { mult: 3 });
  oaBustEng.applyAction("ob2", "bet", { mult: 3 });
  oaBustEng.applyAction("ob0", "open_all");
  assert.strictEqual(oaBustEng.state.phase, "ended");
  assert.strictEqual(oaBustEng.state.endReason, "banker_busted");
  assert.strictEqual(oaBustEng.getPlayerById("ob0").chips, 0);
  assert.strictEqual(oaBustEng.state.players.reduce((s, p) => s + p.chips, 0), 1100);
}

testGoldenFixtures();
testEvaluator();
testNonContiguousOddChipDealerAbsent();
testHeadsUpRules();
testShortBigBlindCurrentBet();
testShortAllInRaiseLock();
testAllInStepRunout();
testMarkPlayerLeftNoDeadlock();
testRebuyAccumulatesWithoutSwallowingChange();
testEightPlayerAISimulation();
testAntiShoveAIStrategy();
testDoudizhuClassifyAndCompare();
testDoudizhuRocketBombDoublingSpringAndRedeal();
testDoudizhuThreeAISimulation();
testDoudizhuRobMode();
testNiuNiuEvaluatorAndCompare();
testNiuNiuMaskingBankerCapAndSimulation();
testZhajinhuaRulesAndSimulation();
testTuolajiClassicAndDream();
testTractorRulesAndSimulation();
console.log(
  "PASS: 德州扑克 + 斗地主(叫分&叫抢) + 斗牛 + 炸金花(235杀豹子/边池/6AI) + 拖拉机(标准&梦幻/25杀豹/6AI) + 升级80分(拖拉机/叫主/埋底/4AI) 全部通过！"
);
