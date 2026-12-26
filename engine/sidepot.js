"use strict";

/**
 * 精确多人边池切层 + 死钱归并 + 尾差分配 + 资金守恒校验
 * 规则：尾差按庄家左侧（顺时针首位合格赢家）顺序各补 1，保证总派彩 === pot
 *
 * @param {Array<{ playerId: string, seatIndex: number, totalBet: number, folded: boolean }>} players
 * @param {Map<string, { score: number, name: string }>} evalMap
 * @param {number} dealerSeatIndex
 * @param {number} expectedPot
 */
function resolveSidePots(players, evalMap, dealerSeatIndex, expectedPot) {
  const levels = [
    ...new Set(players.filter((p) => p.totalBet > 0).map((p) => p.totalBet)),
  ].sort((a, b) => a - b);

  let prev = 0;
  const tiers = [];
  let dead = 0;

  for (const lv of levels) {
    const slice = lv - prev;
    prev = lv;
    if (slice <= 0) continue;

    const contributors = players.filter((p) => p.totalBet >= lv);
    const amount = slice * contributors.length;
    const eligible = contributors.filter((p) => !p.folded);

    if (eligible.length === 0) {
      dead += amount;
      continue;
    }
    tiers.push({ level: lv, amount, eligible });
  }

  if (dead > 0) {
    if (tiers.length > 0) {
      tiers[tiers.length - 1].amount += dead;
    } else {
      tiers.push({
        level: prev,
        amount: dead,
        eligible: players.filter((p) => !p.folded),
      });
    }
  }

  // 计算每位玩家相对庄家左侧的顺时针距离，用于平分底池余数分配（标准德州规则）
  // 使用非负圆环偏移 ((diff % span) + span) % span，支持非连续座位与庄家离席场景
  const span = Math.max(
    1,
    Number.isFinite(dealerSeatIndex) ? dealerSeatIndex + 1 : 1,
    ...players.map((p) => p.seatIndex + 1)
  );
  const oddChipRank = (seatIndex) => {
    const raw = seatIndex - dealerSeatIndex;
    const diff = ((raw % span) + span) % span;
    return diff === 0 ? span : diff;
  };

  const payouts = new Map();
  const tierResults = [];

  for (const tier of tiers) {
    let bestScore = -1;
    for (const p of tier.eligible) {
      const ev = evalMap.get(p.playerId);
      if (ev && ev.score > bestScore) bestScore = ev.score;
    }

    const tierWinners = tier.eligible
      .filter((p) => {
        const ev = evalMap.get(p.playerId);
        return ev && ev.score === bestScore;
      })
      .sort((a, b) => oddChipRank(a.seatIndex) - oddChipRank(b.seatIndex));

    const share = Math.floor(tier.amount / tierWinners.length);
    let rem = tier.amount - share * tierWinners.length;

    const winnersSummary = [];
    for (const w of tierWinners) {
      const bonus = rem > 0 ? 1 : 0;
      if (rem > 0) rem -= 1;
      const gain = share + bonus;
      payouts.set(w.playerId, (payouts.get(w.playerId) || 0) + gain);
      winnersSummary.push({ playerId: w.playerId, amount: gain });
    }

    tierResults.push({
      amount: tier.amount,
      winners: winnersSummary,
    });
  }

  let distributed = 0;
  payouts.forEach((amount) => {
    distributed += amount;
  });

  if (expectedPot !== undefined && distributed !== expectedPot) {
    throw new Error(
      `[SidePot] 资金不守恒: distributed=${distributed}, expectedPot=${expectedPot}`
    );
  }

  return { payouts, tiers: tierResults, distributed };
}

module.exports = {
  resolveSidePots,
};
