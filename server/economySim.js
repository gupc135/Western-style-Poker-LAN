"use strict";

/**
 * 荒野小镖客 — 周期 B 经济模拟与校准工具
 * 用固定随机种子模拟 5 类玩家 180 天走势：
 * - normal: 普通活跃玩家（每周 5 天，每天约 8 手金币局，长期净盈亏 0，无管理员赠款）
 * - welfare_only: 只领每日福利不开牌局
 * - casual: 轻度玩家（每周 3 天，每天 4 手）
 * - hardcore: 重度玩家（每周 7 天，每天 18 手）
 * - unlucky: 持续亏损玩家（每周 5 天，每天 8 手，每手平均 -120，验证破产救济不卡死）
 */

const assert = require("assert");
const {
  INITIAL_CASH,
  FREE_BAILOUT_AMOUNT,
  BAILOUT_THRESHOLD,
  ROB_TARGETS,
  UPGRADES,
  TAVERN_LEVELS,
  TAVERN_DECOR,
  COSMETICS,
  TAVERN_VISIT_HOST_REWARD,
  TAVERN_VISIT_GUEST_REWARD,
  getRobGearSpec,
  getStreakBountySpec,
  getStreakBountyAmount,
  getBailoutAmount,
} = require("./economyCatalog");

function makeRng(seed = 20261226) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

// 购买路线：先首日装修 -> 经济升级与酒馆主体（主要养成） -> 半年期稀有收藏
function buildPurchasePlan() {
  const plan = [
    // 首日就能买到的可见装修
    { key: "decor:signboard:brass_lamp", label: "黄铜油灯牌", cost: 800, category: "starter" },
    { key: "decor:wall:wanted_poster", label: "旧通缉令墙", cost: 1200, category: "starter" },
    { key: "decor:felt:royal_crimson", label: "皇家酒红桌布", cost: 1800, category: "starter" },
    // 主要养成（目标：普通活跃 30~60 天完成）
    { key: "upgrade:rob_gear:1", label: "劫道装备 Lv.1", cost: UPGRADES.rob_gear.levels[0].cost, category: "main", id: "rob_gear", lv: 1 },
    { key: "upgrade:streak_bounty:1", label: "连胜赏金 Lv.1", cost: UPGRADES.streak_bounty.levels[0].cost, category: "main", id: "streak_bounty", lv: 1 },
    { key: "upgrade:bailout_insurance:1", label: "破产救济险 Lv.1", cost: UPGRADES.bailout_insurance.levels[0].cost, category: "main", id: "bailout_insurance", lv: 1 },
    { key: "tavern:2", label: "路边酒馆 Lv.2", cost: TAVERN_LEVELS[1].cost, minPop: TAVERN_LEVELS[1].minPopularity, category: "main", lv: 2 },
    { key: "upgrade:rob_gear:2", label: "劫道装备 Lv.2", cost: UPGRADES.rob_gear.levels[1].cost, category: "main", id: "rob_gear", lv: 2 },
    { key: "upgrade:streak_bounty:2", label: "连胜赏金 Lv.2", cost: UPGRADES.streak_bounty.levels[1].cost, category: "main", id: "streak_bounty", lv: 2 },
    { key: "upgrade:bailout_insurance:2", label: "破产救济险 Lv.2", cost: UPGRADES.bailout_insurance.levels[1].cost, category: "main", id: "bailout_insurance", lv: 2 },
    { key: "tavern:3", label: "西部酒馆 Lv.3", cost: TAVERN_LEVELS[2].cost, minPop: TAVERN_LEVELS[2].minPopularity, category: "main", lv: 3 },
    { key: "tavern:4", label: "豪华沙龙 Lv.4", cost: TAVERN_LEVELS[3].cost, minPop: TAVERN_LEVELS[3].minPopularity, category: "main", lv: 4 },
    // 进阶满级 + 稀有收藏（半年目标）
    { key: "upgrade:rob_gear:3", label: "劫道装备 Lv.3", cost: UPGRADES.rob_gear.levels[2].cost, category: "endgame", id: "rob_gear", lv: 3 },
    { key: "upgrade:streak_bounty:3", label: "连胜赏金 Lv.3", cost: UPGRADES.streak_bounty.levels[2].cost, category: "endgame", id: "streak_bounty", lv: 3 },
    { key: "tavern:5", label: "传奇酒馆 Lv.5", cost: TAVERN_LEVELS[4].cost, minPop: TAVERN_LEVELS[4].minPopularity, category: "endgame", lv: 5 },
    { key: "decor:signboard:legend_crest", label: "传奇金鹰牌(稀有)", cost: 48000, category: "rare" },
    { key: "cosmetic:cardBack:outlaw_obsidian", label: "黑曜王牌(稀有)", cost: 52000, category: "rare" },
    { key: "decor:wall:golden_map", label: "黄金矿脉舆图(稀有)", cost: 55000, category: "rare" },
    { key: "cosmetic:avatarFrame:starlight_crown", label: "星芒传奇框(稀有)", cost: 60000, category: "rare" },
    { key: "decor:felt:gilded_dynasty", label: "鎏金盛世桌布(稀有)", cost: 68000, category: "rare" },
  ];
  return plan;
}

const PROFILES = {
  normal: { label: "普通活跃", daysPerWeek: 5, handsPerDay: 8, avgHandDelta: 0, hostVisitsPerDay: 1, guestVisitsPerDay: 1 },
  welfare_only: { label: "只领福利", daysPerWeek: 7, handsPerDay: 0, avgHandDelta: 0, hostVisitsPerDay: 0, guestVisitsPerDay: 0 },
  casual: { label: "轻度玩家", daysPerWeek: 3, handsPerDay: 4, avgHandDelta: 0, hostVisitsPerDay: 0.5, guestVisitsPerDay: 0.5 },
  hardcore: { label: "重度玩家", daysPerWeek: 7, handsPerDay: 18, avgHandDelta: 0, hostVisitsPerDay: 2, guestVisitsPerDay: 2 },
  unlucky: { label: "持续亏损", daysPerWeek: 5, handsPerDay: 8, avgHandDelta: -300, hostVisitsPerDay: 0.5, guestVisitsPerDay: 0.5 },
};

function simulatePlayer(profileKey, seed = 20261226) {
  const cfg = PROFILES[profileKey];
  const rng = makeRng(seed);
  const plan = buildPurchasePlan();
  const bought = new Set();

  let cash = INITIAL_CASH;
  let totalIncome = INITIAL_CASH;
  let totalSpent = 0;
  let robIncome = 0;
  let dividendIncome = 0;
  let bountyIncome = 0;
  let tavernIncome = 0;
  let bailoutIncome = 0;
  let gameNet = 0;

  let tavernLevel = 1;
  let popularity = 0;
  const upgrades = { rob_gear: 0, streak_bounty: 0, bailout_insurance: 0 };
  let streak = 0;
  let missedDivDays = 0;
  let firstDecorDay = null;
  let mainDoneDay = null;
  let rareOwnedCount = 0;

  const checkpoints = {};
  const checkDays = new Set([1, 7, 30, 60, 90, 180]);

  for (let day = 1; day <= 180; day++) {
    const activeToday = ((day - 1) % 7) < cfg.daysPerWeek;
    if (!activeToday) {
      missedDivDays = Math.min(3, missedDivDays + 1);
    } else {
      // 1. 每日抢劫（稳健杂货铺）
      const gear = getRobGearSpec(upgrades.rob_gear);
      const target = ROB_TARGETS.general_store;
      const roll = rng();
      const baseAmt = roll <= target.tiers[0].chance ? target.tiers[0].amount : target.tiers[1].amount;
      const isCrit = gear.critChance > 0 && rng() < gear.critChance;
      const robGain = Math.round((baseAmt + gear.bonus) * (isCrit ? gear.critMult : 1));
      cash += robGain;
      robIncome += robGain;
      totalIncome += robGain;

      // 2. 酒馆累计分红（最多 3 天）
      const divDays = Math.min(3, missedDivDays + 1);
      missedDivDays = 0;
      const divGain = divDays * TAVERN_LEVELS[tavernLevel - 1].dailyDividend;
      cash += divGain;
      dividendIncome += divGain;
      totalIncome += divGain;

      // 3. 牌局（模拟连胜赏金日封顶 + 人气）
      let bountyToday = 0;
      const bountySpec = getStreakBountySpec(upgrades.streak_bounty);
      for (let h = 0; h < cfg.handsPerDay; h++) {
        const won = rng() < 0.5;
        const delta = cfg.avgHandDelta;
        cash = Math.max(0, cash + delta);
        gameNet += delta;
        if (won) {
          streak += 1;
          if (bountySpec.level > 0 && streak >= 2) {
            const raw = getStreakBountyAmount(bountySpec.level, streak);
            const add = Math.min(raw, Math.max(0, bountySpec.dailyCap - bountyToday));
            bountyToday += add;
            cash += add;
            bountyIncome += add;
            totalIncome += add;
          }
        } else {
          streak = 0;
        }
        popularity += 2;
      }

      // 4. 酒馆到访奖励
      if (cfg.hostVisitsPerDay > 0) {
        const hCnt = Math.floor(cfg.hostVisitsPerDay + (rng() < (cfg.hostVisitsPerDay % 1) ? 1 : 0));
        if (hCnt > 0) {
          const gain = Math.min(5, hCnt) * TAVERN_VISIT_HOST_REWARD;
          cash += gain;
          tavernIncome += gain;
          totalIncome += gain;
          popularity += hCnt * 10;
        }
      }
      if (cfg.guestVisitsPerDay > 0) {
        const gCnt = Math.floor(cfg.guestVisitsPerDay + (rng() < (cfg.guestVisitsPerDay % 1) ? 1 : 0));
        if (gCnt > 0) {
          const gain = Math.min(3, gCnt) * TAVERN_VISIT_GUEST_REWARD;
          cash += gain;
          tavernIncome += gain;
          totalIncome += gain;
        }
      }

      // 5. 破产救济（持续亏损保护）
      if (cash < BAILOUT_THRESHOLD) {
        const bail = getBailoutAmount(upgrades.bailout_insurance);
        cash += bail;
        bailoutIncome += bail;
        totalIncome += bail;
      }

      // 6. 按顺序购买
      for (const item of plan) {
        if (bought.has(item.key)) continue;
        if (item.minPop && popularity < item.minPop) continue;
        if (cash >= item.cost) {
          cash -= item.cost;
          totalSpent += item.cost;
          bought.add(item.key);
          if (item.category === "starter" && firstDecorDay === null) firstDecorDay = day;
          if (item.key.startsWith("upgrade:")) upgrades[item.id] = item.lv;
          if (item.key.startsWith("tavern:")) tavernLevel = item.lv;
          if (item.category === "rare") rareOwnedCount += 1;
        } else {
          break;
        }
      }

      const allMainDone = plan.filter((x) => x.category === "main" || x.category === "starter").every((x) => bought.has(x.key));
      if (allMainDone && mainDoneDay === null) mainDoneDay = day;
    }

    if (checkDays.has(day)) {
      const nextItem = plan.find((x) => !bought.has(x.key));
      checkpoints[day] = {
        day,
        cash: Math.round(cash),
        totalIncome: Math.round(totalIncome),
        totalSpent: Math.round(totalSpent),
        robIncome,
        dividendIncome,
        bountyIncome,
        tavernIncome,
        bailoutIncome,
        gameNet,
        tavernLevel,
        popularity,
        rareOwnedCount,
        nextTarget: nextItem ? `${nextItem.label}($${nextItem.cost})` : "全部收集完成",
      };
    }
  }

  return {
    profileKey,
    label: cfg.label,
    firstDecorDay,
    mainDoneDay,
    rareOwnedCount,
    checkpoints,
  };
}

function run() {
  const isCheck = process.argv.includes("--check");
  const results = Object.keys(PROFILES).map((k, idx) => simulatePlayer(k, 20261226 + idx * 17));

  for (const r of results) {
    console.log(`\n=== ${r.label} (${r.profileKey}) ===`);
    console.log(`首件装修达成: 第 ${r.firstDecorDay ?? "-"} 天 | 主要养成完成: 第 ${r.mainDoneDay ?? "未完成"} 天 | 180天稀有收藏: ${r.rareOwnedCount}/5`);
    console.log("Day | Cash | Rob | Div | Bounty | Tavern | Bailout | Spent | Lv | Pop | Next");
    for (const d of [1, 7, 30, 60, 90, 180]) {
      const c = r.checkpoints[d];
      console.log(
        `${String(d).padStart(3)} | ${String(c.cash).padStart(6)} | ${String(c.robIncome).padStart(6)} | ${String(c.dividendIncome).padStart(6)} | ${String(c.bountyIncome).padStart(6)} | ${String(c.tavernIncome).padStart(6)} | ${String(c.bailoutIncome).padStart(5)} | ${String(c.totalSpent).padStart(6)} | ${c.tavernLevel} | ${String(c.popularity).padStart(4)} | ${c.nextTarget}`
      );
    }
  }

  if (isCheck) {
    const normal = results.find((r) => r.profileKey === "normal");
    const unlucky = results.find((r) => r.profileKey === "unlucky");
    assert.strictEqual(normal.firstDecorDay, 1, "普通玩家第 1 天应买得起首件酒馆装修");
    assert.ok(
      normal.mainDoneDay >= 28 && normal.mainDoneDay <= 65,
      `普通活跃玩家主要养成应在约 30~60 天完成（当前第 ${normal.mainDoneDay} 天）`
    );
    assert.ok(
      normal.rareOwnedCount >= 1 && normal.rareOwnedCount < 5,
      `普通玩家第 180 天应已入手部分稀有且仍有未完成收藏目标（当前 ${normal.rareOwnedCount}/5）`
    );
    assert.ok(unlucky.checkpoints[180].bailoutIncome > 0, "持续亏损玩家应能触发免费破产救济");
    console.log("\nPASS: server/economySim.js --check 周期 B 模拟校验全部通过！");
  }
}

run();
