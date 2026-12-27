"use strict";

/**
 * 荒野小镖客 — 经济与酒馆养成唯一配置源（周期 B 校准版）
 * - 主要养成目标（四项实用成长 + 酒馆主体满级 + 一套装修）：普通活跃玩家约 30~60 天达成
 * - 半年收藏目标（稀有桌布/限定牌背/传奇招牌/成就收藏）：约 150~210 天持续追求
 * - 全部为游戏内虚拟金币，无充值/提现/兑换；所有成长与外观均不影响牌序与公平性
 */

const INITIAL_CASH = 2000;
const BASE_ROB_AMOUNT = 1000;
const MAX_ADMIN_GRANT = 1000000;

const FREE_BAILOUT_AMOUNT = 300;
const BAILOUT_THRESHOLD = 250;

const OFFLINE_WIN_REWARD = 30;
const OFFLINE_DAILY_REWARD_CAP = 300;

const TAVERN_DIVIDEND_MAX_DAYS = 3;
const TAVERN_VISIT_HOST_REWARD = 120;
const TAVERN_VISIT_GUEST_REWARD = 60;
const TAVERN_VISIT_DAILY_HOST_CAP = 5;
const TAVERN_VISIT_DAILY_GUEST_CAP = 3;
const TAVERN_VISIT_POPULARITY = 10;
const TAVERN_HAND_POPULARITY = 2;

const MAX_SHOWCASE_SLOTS_BASE = 3;
const MAX_SHOWCASE_SLOTS_PLUS = 5;

function getBeijingDateKey(nowMs = Date.now()) {
  const bjMs = Number(nowMs) + 8 * 60 * 60 * 1000;
  const d = new Date(bjMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getNextBeijingDateKey(nowMs = Date.now()) {
  const bjMs = Number(nowMs) + 8 * 60 * 60 * 1000;
  const d = new Date(bjMs);
  d.setUTCDate(d.getUTCDate() + 1);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function diffBeijingDays(fromDateKey, toDateKey) {
  if (!fromDateKey || !toDateKey) return 1;
  const parse = (k) => {
    const [y, m, d] = String(k).split("-").map(Number);
    if (!y || !m || !d) return NaN;
    return Date.UTC(y, m - 1, d);
  };
  const a = parse(fromDateKey);
  const b = parse(toDateKey);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0;
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

/**
 * 每日抢劫 3 选 1 目标（共享每日 1 次机会）
 * - general_store: 稳健保底 $1,000（基础稳定选项）
 * - armored_train: 风险中等，期待值略高
 * - system_bank: 高波动，博高额大劫
 */
const ROB_TARGETS = {
  general_store: {
    id: "general_store",
    icon: "🏪",
    name: "稳健杂货铺",
    risk: "低风险 · 稳拿保底",
    desc: "镇口杂货铺账房，稳赚不亏，适合每日稳定进账",
    baseFloor: 1000,
    tiers: [
      { chance: 0.85, amount: 1000, label: "稳定得手" },
      { chance: 0.15, amount: 1300, label: "顺手牵羊" },
    ],
  },
  armored_train: {
    id: "armored_train",
    icon: "🚂",
    name: "运钞列车",
    risk: "中风险 · 波动收益",
    desc: "荒野夜行列车，保底较低但有机会抢到整箱银元",
    baseFloor: 700,
    tiers: [
      { chance: 0.25, amount: 700, label: "匆忙撤离" },
      { chance: 0.55, amount: 1200, label: "满载而归" },
      { chance: 0.20, amount: 1750, label: "黄金车厢" },
    ],
  },
  system_bank: {
    id: "system_bank",
    icon: "🏛️",
    name: "系统金库",
    risk: "高风险 · 搏大额头彩",
    desc: "戒备森严的联邦金库，保底 $400，得手最高暴赚",
    baseFloor: 400,
    tiers: [
      { chance: 0.40, amount: 400, label: "警笛大作" },
      { chance: 0.40, amount: 1400, label: "撬开保险门" },
      { chance: 0.20, amount: 2400, label: "惊天大劫" },
    ],
  },
};

/**
 * 经济成长升级（合并原酒馆股份到个人酒馆等级 TAVERN_LEVELS）
 * 价格与收益率按周期 B（普通活跃玩家 30~60 天完成主体养成）校准
 */
const UPGRADES = {
  rob_gear: {
    id: "rob_gear",
    icon: "🔫",
    name: "劫道装备",
    desc: "提升每日抢劫额外收益（适用全部三个目标）",
    levels: [
      { level: 1, cost: 2000, bonus: 120, critChance: 0.08, critMult: 1.5, label: "抢劫 +$120 · 8% 暴击(×1.5)" },
      { level: 2, cost: 5500, bonus: 250, critChance: 0.12, critMult: 1.5, label: "抢劫 +$250 · 12% 暴击(×1.5)" },
      { level: 3, cost: 12000, bonus: 400, critChance: 0.16, critMult: 1.5, label: "抢劫 +$400 · 16% 暴击(×1.5)" },
      { level: 4, cost: 24000, bonus: 600, critChance: 0.20, critMult: 1.5, label: "抢劫 +$600 · 20% 暴击(×1.5)" },
    ],
  },
  streak_bounty: {
    id: "streak_bounty",
    icon: "🔥",
    name: "连胜赏金",
    desc: "仅金币房有效：连胜 ≥2 局时系统额外发赏金（设每日封顶）",
    levels: [
      { level: 1, cost: 2200, baseBonus: 40, dailyCap: 240, label: "基础 +$40/胜 · 日封顶 $240" },
      { level: 2, cost: 6000, baseBonus: 80, dailyCap: 480, label: "基础 +$80/胜 · 日封顶 $480" },
      { level: 3, cost: 13000, baseBonus: 130, dailyCap: 780, label: "基础 +$130/胜 · 日封顶 $780" },
      { level: 4, cost: 26000, baseBonus: 200, dailyCap: 1200, label: "基础 +$200/胜 · 日封顶 $1,200" },
    ],
  },
  bailout_insurance: {
    id: "bailout_insurance",
    icon: "🛡️",
    name: "破产救济险",
    desc: "全资产（现金+银行+在桌）低于 $250 时每日可领（基础 $300 免费）",
    levels: [
      { level: 1, cost: 1200, amount: 450, label: "每日救济提升至 $450" },
      { level: 2, cost: 3500, amount: 650, label: "每日救济提升至 $650" },
      { level: 3, cost: 8000, amount: 900, label: "每日救济提升至 $900" },
      { level: 4, cost: 16000, amount: 1200, label: "每日救济提升至 $1,200" },
    ],
  },
};

/**
 * 个人酒馆成长路线（破旧木棚 → 路边酒馆 → 西部酒馆 → 豪华沙龙 → 传奇酒馆）
 * 合并原「酒馆股份」，分红最多累计 3 天，鼓励好友来访但不逼每天打卡
 */
const TAVERN_LEVELS = [
  { level: 1, name: "破旧木棚", icon: "🛖", cost: 0, minPopularity: 0, dailyDividend: 150, showcaseSlots: MAX_SHOWCASE_SLOTS_BASE, perk: "基础招牌 · 3 枚徽章位 · 日分红 $150" },
  { level: 2, name: "路边酒馆", icon: "🏚️", cost: 4500, minPopularity: 0, dailyDividend: 280, showcaseSlots: MAX_SHOWCASE_SLOTS_BASE, perk: "暖黄油灯招牌 · 日分红 $280" },
  { level: 3, name: "西部酒馆", icon: "🍺", cost: 12000, minPopularity: 30, dailyDividend: 440, showcaseSlots: MAX_SHOWCASE_SLOTS_PLUS, perk: "扩至 5 枚徽章位 · 日分红 $440" },
  { level: 4, name: "豪华沙龙", icon: "🏛️", cost: 26000, minPopularity: 80, dailyDividend: 650, showcaseSlots: MAX_SHOWCASE_SLOTS_PLUS, perk: "琥珀沙龙灯效 · 日分红 $650" },
  { level: 5, name: "传奇酒馆", icon: "👑", cost: 52000, minPopularity: 160, dailyDividend: 900, showcaseSlots: MAX_SHOWCASE_SLOTS_PLUS, perk: "鎏金冠冕大厅 · 日分红 $900" },
];

/**
 * 个人酒馆可替换装修（招牌 / 公共桌布 / 墙饰）
 * 兼顾首日即买得起的第一件装修与半年期的稀有收藏
 */
const TAVERN_DECOR = {
  signboard: [
    { id: "wood_basic", name: "原木招牌", desc: "朴素手写木牌", price: 0, rarity: "common", swatch: "#5e3d24" },
    { id: "brass_lamp", name: "黄铜油灯牌", desc: "首日即可入手的暖光招牌", price: 800, rarity: "common", swatch: "#b88735" },
    { id: "neon_saloon", name: "琥珀霓虹牌", desc: "黄昏峡谷最亮眼的酒馆门头", price: 6500, rarity: "rare", swatch: "#d97706" },
    { id: "legend_crest", name: "传奇金鹰牌", desc: "半年收藏级鎏金徽记招牌", price: 48000, rarity: "legendary", swatch: "#f6d668" },
  ],
  felt: [
    { id: "classic_green", name: "经典沙龙绿", desc: "酒馆原味呢绒桌布", price: 0, rarity: "common", swatch: "#145c38" },
    { id: "royal_crimson", name: "皇家酒红", desc: "复古天鹅绒深红桌布", price: 1800, rarity: "common", swatch: "#6e1b24" },
    { id: "bamboo_teahouse", name: "竹韵茶馆", desc: "青竹雅室东方质感", price: 4500, rarity: "rare", swatch: "#1b4d42" },
    { id: "midnight_gold", name: "午夜黑金", desc: "曜石鎏金高定桌面", price: 12000, rarity: "epic", swatch: "#1d222b" },
    { id: "sunset_canyon", name: "落日峡谷", desc: "赤岩琥珀典藏桌面", price: 22000, rarity: "epic", swatch: "#6b3318" },
    { id: "gilded_dynasty", name: "鎏金盛世", desc: "稀有赛季纪念限定桌布", price: 68000, rarity: "legendary", swatch: "#8a6214" },
  ],
  wall: [
    { id: "empty_plank", name: "素木墙板", desc: "简洁西部原木墙", price: 0, rarity: "common", swatch: "#3d291b" },
    { id: "wall_spur", name: "黄铜马蹄铁", desc: "星徽嵌进马蹄铁，挂在西部酒馆的木墙上", price: 650, rarity: "common", swatch: "#73371d" },
    { id: "wall_gram", name: "黄铜留声机", desc: "深蓝木箱配喇叭口，搭配老唱片", price: 1480, rarity: "rare", swatch: "#19375b" },
    { id: "wall_pot", name: "朱泥小壶", desc: "一把暖红小壶，壶口上方飘着三缕茶香", price: 520, rarity: "common", swatch: "#762527" },
    { id: "wall_cane", name: "竹影圆窗", desc: "小圆窗里透出竹叶与一轮淡金月亮", price: 960, rarity: "common", swatch: "#124e44" },
    { id: "wanted_poster", name: "旧通缉令墙", desc: "泛黄悬赏海报组（首日推荐）", price: 1200, rarity: "common", swatch: "#a0845c" },
    { id: "crossed_revolvers", name: "双枪挂架", desc: "抛光左轮与黄铜弹带饰墙", price: 5800, rarity: "rare", swatch: "#7c6142" },
    { id: "longhorn_trophy", name: "长角牛头盾", desc: "西部豪客厅堂标志性墙饰", price: 18000, rarity: "epic", swatch: "#6e4b2b" },
    { id: "golden_map", name: "黄金矿脉舆图", desc: "半年收藏级鎏金古董挂图", price: 55000, rarity: "legendary", swatch: "#c99a2e" },
  ],
};

/**
 * 个人外观商店（牌桌主题/牌背可本地覆盖；头像框/称号全桌可见）
 */
const COSMETICS = {
  tableTheme: [
    { id: "classic_green", name: "经典沙龙绿", desc: "荒野酒馆原味呢绒桌布", price: 0, rarity: "common", swatch: "#145c38" },
    { id: "royal_crimson", name: "皇家酒红", desc: "复古天鹅绒深红赌桌", price: 1800, rarity: "common", swatch: "#6e1b24" },
    { id: "bamboo_teahouse", name: "竹韵茶馆", desc: "中式青竹雅室质感", price: 4500, rarity: "rare", swatch: "#1b4d42" },
    { id: "midnight_gold", name: "午夜黑金", desc: "低调奢华曜石鎏金桌面", price: 12000, rarity: "epic", swatch: "#1d222b" },
    { id: "sunset_canyon", name: "落日峡谷", desc: "西部黄昏赤岩琥珀主题", price: 22000, rarity: "epic", swatch: "#6b3318" },
    { id: "gilded_dynasty", name: "鎏金盛世", desc: "半年收藏限定主题桌布", price: 68000, rarity: "legendary", swatch: "#8a6214" },
  ],
  cardBack: [
    { id: "classic_red", name: "经典酒红", desc: "菱格烫金复古牌背", price: 0, rarity: "common", swatch: "#8b1e24" },
    { id: "back_spur", name: "荒原星徽", desc: "焦糖棕皮革配黄铜星徽", price: 420, rarity: "common", swatch: "#73371d" },
    { id: "back_gram", name: "午夜金曲", desc: "藏蓝细纹衬出金色小喇叭", price: 780, rarity: "rare", swatch: "#19375b" },
    { id: "back_pot", name: "春茶初沏", desc: "朱红底色配细金茶纹", price: 360, rarity: "common", swatch: "#762527" },
    { id: "back_cane", name: "翠竹听雨", desc: "青绿竹节与一轮小月亮", price: 620, rarity: "common", swatch: "#124e44" },
    { id: "sheriff_gold", name: "警长徽章", desc: "鎏金星徽荣耀牌背", price: 1500, rarity: "common", swatch: "#b8861e" },
    { id: "blue_porcelain", name: "青花瓷韵", desc: "海蓝釉纹东方牌背", price: 6000, rarity: "rare", swatch: "#1b4978" },
    { id: "starry_night", name: "荒野星夜", desc: "靛紫星轨史诗牌背", price: 18000, rarity: "epic", swatch: "#2f1e5a" },
    { id: "outlaw_obsidian", name: "黑曜王牌", desc: "半年收藏级暗金限定牌背", price: 52000, rarity: "legendary", swatch: "#1e1b18" },
  ],
  avatarFrame: [
    { id: "none", name: "无边框", desc: "清爽默认头像", price: 0, rarity: "common", swatch: "#444" },
    { id: "brass", name: "黄铜左轮", desc: "西部复古黄铜镶边", price: 900, rarity: "common", swatch: "#c99738" },
    { id: "gold_laurel", name: "鎏金桂冠", desc: "璀璨金色双环高光", price: 4800, rarity: "rare", swatch: "#f6d668" },
    { id: "jade_ring", name: "翡翠玉环", desc: "温润翠玉东方光晕", price: 11000, rarity: "epic", swatch: "#2ecc8f" },
    { id: "crimson_flame", name: "赤焰王冠", desc: "暗红流火豪客边框", price: 24000, rarity: "epic", swatch: "#e8453c" },
    { id: "starlight_crown", name: "星芒传奇框", desc: "半年稀有荣耀边框", price: 60000, rarity: "legendary", swatch: "#ffe08a" },
  ],
  title: [
    { id: "none", name: "无称号", desc: "不展示称号徽章", text: "", price: 0, rarity: "common" },
    { id: "saloon_regular", name: "酒馆常客", desc: "商店购入永久佩戴", text: "酒馆常客", price: 600, rarity: "common" },
    { id: "high_roller", name: "豪客大亨", desc: "商店购入永久佩戴", text: "豪客大亨", price: 8500, rarity: "rare" },
    { id: "west_legend", name: "荒野传奇", desc: "商店购入永久佩戴", text: "荒野传奇", price: 28000, rarity: "epic" },
    // 成就专属解锁称号
    { id: "rob_rookie", name: "劫道新手", desc: "解锁成就「初试身手」获得", text: "劫道新手", price: 0, rarity: "common", unlockOnly: true },
    { id: "veteran_100", name: "百战老枪", desc: "解锁成就「百战老枪」获得", text: "百战老枪", price: 0, rarity: "rare", unlockOnly: true },
    { id: "win_streak_5", name: "常胜将军", desc: "解锁成就「五连胜」获得", text: "常胜将军", price: 0, rarity: "epic", unlockOnly: true },
    { id: "west_tycoon", name: "荒野首富", desc: "解锁成就「荒野首富」获得", text: "荒野首富", price: 0, rarity: "legendary", unlockOnly: true },
    { id: "leopard_slayer", name: "豹子克星", desc: "解锁成就「以小博大」获得", text: "豹子克星", price: 0, rarity: "epic", unlockOnly: true },
    { id: "open_all_king", name: "通开霸主", desc: "解锁成就「通开全场」获得", text: "通开霸主", price: 0, rarity: "rare", unlockOnly: true },
    { id: "teahouse_master", name: "茶馆雀圣", desc: "解锁成就「茶馆赢家」获得", text: "茶馆雀圣", price: 0, rarity: "rare", unlockOnly: true },
    { id: "river_king", name: "河牌之王", desc: "解锁成就「一局暴富」获得", text: "河牌之王", price: 0, rarity: "rare", unlockOnly: true },
    { id: "koudi_master", name: "抠底大师", desc: "解锁成就「抠底大师」获得", text: "抠底大师", price: 0, rarity: "rare", unlockOnly: true },
    { id: "royal_hero", name: "天选皇家", desc: "解锁隐藏成就「皇家同花顺」获得", text: "天选皇家", price: 0, rarity: "legendary", unlockOnly: true },
    { id: "all_rounder", name: "全能牌手", desc: "解锁隐藏成就「全能牌手」获得", text: "全能牌手", price: 0, rarity: "epic", unlockOnly: true },
  ],
};

/**
 * 纯视觉互动道具（不改变任何胜率与发牌，支持静音与关闭）
 */
const INTERACTIONS = [
  { id: "clink", icon: "🍻", name: "碰个杯", cost: 15, text: "好牌，干杯！", cooldownMs: 2000 },
  { id: "play_record", icon: "🎷", name: "奏一曲", cost: 35, text: "这手牌打出了节奏！", cooldownMs: 2000 },
  { id: "pour_tea", icon: "🍵", name: "添杯茶", cost: 10, text: "慢慢想，先喝口茶。", cooldownMs: 2000 },
  { id: "chime", icon: "🎐", name: "挂风铃", cost: 20, text: "风铃响，好运来！", cooldownMs: 2000 },
  { id: "buy_drink", icon: "🥃", name: "请喝酒", cost: 30, text: "敬你一杯烈酒！", cooldownMs: 2500 },
  { id: "throw_tomato", icon: "🍅", name: "扔番茄", cost: 20, text: "吃我一记番茄！", cooldownMs: 2000 },
  { id: "throw_boot", icon: "👢", name: "扔靴子", cost: 25, text: "旧皮靴飞来！", cooldownMs: 2000 },
  { id: "send_rose", icon: "🌹", name: "送玫瑰", cost: 50, text: "送你一朵红玫瑰", cooldownMs: 2500 },
  { id: "coin_rain", icon: "✨", name: "金币雨", cost: 200, text: "全场下起金币雨！", cooldownMs: 5000 },
];

/**
 * 23 项成就（含原 18 项 + 升级 80 分抠底 + 4 项隐藏稀有成就）
 * scope: system | real | any（娱乐房仅记趣味成就，不给正式竞技奖励）
 */
const ACHIEVEMENTS = [
  { id: "first_rob", icon: "🔫", name: "初试身手", desc: "完成第 1 次每日抢劫", rewardCoins: 200, unlockTitle: "rob_rookie", rarity: "common", hidden: false, scope: "system" },
  { id: "rob_5", icon: "💰", name: "惯犯劫匪", desc: "累计抢劫 5 次", rewardCoins: 500, unlockTitle: null, rarity: "common", hidden: false, scope: "system" },
  { id: "first_win", icon: "🎯", name: "旗开得胜", desc: "在金币房赢得第 1 局", rewardCoins: 200, unlockTitle: null, rarity: "common", hidden: false, scope: "real" },
  { id: "games_20", icon: "🃏", name: "酒馆熟面孔", desc: "金币房累计完成 20 局", rewardCoins: 400, unlockTitle: null, rarity: "common", hidden: false, scope: "real" },
  { id: "games_100", icon: "🎖️", name: "百战老枪", desc: "金币房累计完成 100 局", rewardCoins: 1500, unlockTitle: "veteran_100", rarity: "rare", hidden: false, scope: "real" },
  { id: "win_streak_3", icon: "🔥", name: "三连胜", desc: "金币房达成 3 局连胜", rewardCoins: 350, unlockTitle: null, rarity: "rare", hidden: false, scope: "real" },
  { id: "win_streak_5", icon: "👑", name: "五连胜", desc: "金币房达成 5 局连胜", rewardCoins: 1000, unlockTitle: "win_streak_5", rarity: "epic", hidden: false, scope: "real" },
  { id: "coins_5k", icon: "💵", name: "小有所成", desc: "不含管理员赠款的净资产达到 $5,000", rewardCoins: 300, unlockTitle: null, rarity: "common", hidden: false, scope: "real" },
  { id: "coins_20k", icon: "🏦", name: "一方富豪", desc: "不含管理员赠款的净资产达到 $20,000", rewardCoins: 1000, unlockTitle: null, rarity: "rare", hidden: false, scope: "real" },
  { id: "coins_100k", icon: "💎", name: "荒野首富", desc: "不含管理员赠款的净资产达到 $100,000", rewardCoins: 3000, unlockTitle: "west_tycoon", rarity: "legendary", hidden: false, scope: "real" },
  { id: "first_shop", icon: "🛍️", name: "消费升级", desc: "首次购买外观、装修或升级", rewardCoins: 150, unlockTitle: null, rarity: "common", hidden: false, scope: "system" },
  { id: "upgrade_max", icon: "⚡", name: "满级大佬", desc: "任意 1 项经济成长升至 Lv.4", rewardCoins: 1200, unlockTitle: null, rarity: "epic", hidden: false, scope: "system" },
  { id: "kill_leopard_235", icon: "🐍", name: "以小博大", desc: "在炸金花/拖拉机真实以 235 反杀豹子", rewardCoins: 800, unlockTitle: "leopard_slayer", rarity: "epic", hidden: false, scope: "real" },
  { id: "tlj_open_all", icon: "🚜", name: "通开全场", desc: "梦幻拖拉机发动通开全场并全胜", rewardCoins: 600, unlockTitle: "open_all_king", rarity: "rare", hidden: false, scope: "real" },
  { id: "ddz_3_wins", icon: "🏮", name: "茶馆赢家", desc: "金币房斗地主累计获胜 3 局", rewardCoins: 450, unlockTitle: "teahouse_master", rarity: "rare", hidden: false, scope: "real" },
  { id: "niuniu_high", icon: "🐂", name: "牛气冲天", desc: "明牌斗牛打出牛牛及以上并获胜", rewardCoins: 400, unlockTitle: null, rarity: "rare", hidden: false, scope: "real" },
  { id: "bj_natural", icon: "♠", name: "黑杰克之光", desc: "在 21 点打出天生 Blackjack", rewardCoins: 200, unlockTitle: null, rarity: "common", hidden: false, scope: "any" },
  { id: "holdem_big_pot", icon: "🤠", name: "一局暴富", desc: "金币房德州扑克单局净赢 ≥ $500", rewardCoins: 600, unlockTitle: "river_king", rarity: "rare", hidden: false, scope: "real" },
  { id: "tractor_kou_di", icon: "🏆", name: "抠底大师", desc: "升级 80 分作为闲家成功末墩抠底", rewardCoins: 500, unlockTitle: "koudi_master", rarity: "rare", hidden: false, scope: "real" },
  // 4 项隐藏稀有成就
  { id: "comeback_king", icon: "🌅", name: "东山再起", desc: "破产领救济后在金币房再赢下 3 局", rewardCoins: 800, unlockTitle: null, rarity: "epic", hidden: true, scope: "real" },
  { id: "royal_flush", icon: "🌠", name: "皇家同花顺", desc: "德州扑克打出传说中的皇家同花顺", rewardCoins: 2500, unlockTitle: "royal_hero", rarity: "legendary", hidden: true, scope: "real" },
  { id: "all_rounder", icon: "🎲", name: "全能牌手", desc: "在 6 种联机玩法中均至少赢过 1 局", rewardCoins: 1500, unlockTitle: "all_rounder", rarity: "epic", hidden: true, scope: "real" },
  { id: "full_house_tavern", icon: "🎉", name: "酒馆座无虚席", desc: "个人酒馆达到 3 级且累计收获 5 名独立访客", rewardCoins: 1200, unlockTitle: null, rarity: "epic", hidden: true, scope: "system" },
];

const COSMETIC_CATEGORIES = Object.keys(COSMETICS);
const TAVERN_DECOR_CATEGORIES = Object.keys(TAVERN_DECOR);

function getRobGearSpec(level = 0) {
  const lv = Math.max(0, Math.min(4, Math.trunc(Number(level) || 0)));
  if (lv === 0) return { level: 0, bonus: 0, critChance: 0, critMult: 1 };
  return { ...UPGRADES.rob_gear.levels[lv - 1] };
}

function getRobPreview(targetId = "general_store", gearLevel = 0) {
  const target = ROB_TARGETS[targetId] || ROB_TARGETS.general_store;
  const gear = getRobGearSpec(gearLevel);
  return {
    targetId: target.id,
    name: target.name,
    floor: target.baseFloor + gear.bonus,
    maxBase: target.tiers[target.tiers.length - 1].amount + gear.bonus,
    gearBonus: gear.bonus,
    critChance: gear.critChance,
    critMult: gear.critMult,
  };
}

function getStreakBountySpec(level = 0) {
  const lv = Math.max(0, Math.min(4, Math.trunc(Number(level) || 0)));
  if (lv === 0) return { level: 0, baseBonus: 0, dailyCap: 0 };
  return { ...UPGRADES.streak_bounty.levels[lv - 1] };
}

function getStreakBountyAmount(level = 0, winStreak = 0) {
  const spec = getStreakBountySpec(level);
  if (spec.level === 0 || winStreak < 2) return 0;
  return spec.baseBonus * Math.min(4, winStreak - 1);
}

function getBailoutAmount(level = 0) {
  const lv = Math.max(0, Math.min(4, Math.trunc(Number(level) || 0)));
  if (lv === 0) return FREE_BAILOUT_AMOUNT;
  return UPGRADES.bailout_insurance.levels[lv - 1].amount;
}

function getTavernLevelSpec(level = 1) {
  const lv = Math.max(1, Math.min(TAVERN_LEVELS.length, Math.trunc(Number(level) || 1)));
  return TAVERN_LEVELS[lv - 1];
}

function findCosmetic(category, itemId) {
  const list = COSMETICS[category];
  if (!Array.isArray(list)) return null;
  return list.find((item) => item.id === itemId) || null;
}

function findTavernDecor(category, itemId) {
  const list = TAVERN_DECOR[category];
  if (!Array.isArray(list)) return null;
  return list.find((item) => item.id === itemId) || null;
}

function findInteraction(id) {
  return INTERACTIONS.find((item) => item.id === id) || null;
}

function getTitleText(titleId) {
  const item = findCosmetic("title", titleId);
  return item ? item.text || "" : "";
}

function getAchievementMeta(id) {
  return ACHIEVEMENTS.find((a) => a.id === id) || null;
}

function getPublicCatalog() {
  return {
    initialCoins: INITIAL_CASH,
    baseRobAmount: BASE_ROB_AMOUNT,
    freeBailoutAmount: FREE_BAILOUT_AMOUNT,
    bailoutThreshold: BAILOUT_THRESHOLD,
    offlineWinReward: OFFLINE_WIN_REWARD,
    offlineDailyRewardCap: OFFLINE_DAILY_REWARD_CAP,
    maxAdminGrant: MAX_ADMIN_GRANT,
    tavernDividendMaxDays: TAVERN_DIVIDEND_MAX_DAYS,
    robTargets: ROB_TARGETS,
    upgrades: UPGRADES,
    tavernLevels: TAVERN_LEVELS,
    tavernDecor: TAVERN_DECOR,
    cosmetics: COSMETICS,
    interactions: INTERACTIONS,
    achievements: ACHIEVEMENTS,
  };
}

module.exports = {
  INITIAL_CASH,
  BASE_ROB_AMOUNT,
  MAX_ADMIN_GRANT,
  FREE_BAILOUT_AMOUNT,
  BAILOUT_THRESHOLD,
  OFFLINE_WIN_REWARD,
  OFFLINE_DAILY_REWARD_CAP,
  TAVERN_DIVIDEND_MAX_DAYS,
  TAVERN_VISIT_HOST_REWARD,
  TAVERN_VISIT_GUEST_REWARD,
  TAVERN_VISIT_DAILY_HOST_CAP,
  TAVERN_VISIT_DAILY_GUEST_CAP,
  TAVERN_VISIT_POPULARITY,
  TAVERN_HAND_POPULARITY,
  ROB_TARGETS,
  UPGRADES,
  TAVERN_LEVELS,
  TAVERN_DECOR,
  TAVERN_DECOR_CATEGORIES,
  COSMETICS,
  COSMETIC_CATEGORIES,
  INTERACTIONS,
  ACHIEVEMENTS,
  getBeijingDateKey,
  getNextBeijingDateKey,
  diffBeijingDays,
  getRobGearSpec,
  getRobPreview,
  getStreakBountySpec,
  getStreakBountyAmount,
  getBailoutAmount,
  getTavernLevelSpec,
  findCosmetic,
  findTavernDecor,
  findInteraction,
  getTitleText,
  getAchievementMeta,
  getPublicCatalog,
};
