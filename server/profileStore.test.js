"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ProfileStore, ProfileError, ProfileStoreCorruptError, SCHEMA_VERSION } = require("./profileStore");

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "wsp-profile-v2-test-"));
}

function run() {
  const dir = makeTempDir();
  const filePath = path.join(dir, "profiles.json");
  try {
    // 1. 测试未配置 ADMIN_GRANT_CODE 时默认禁用
    const disabledStore = new ProfileStore({ filePath: path.join(dir, "no-admin.json"), adminGrantCode: "" });
    const regTmp = disabledStore.register({ username: "NoAdmin", password: "password123" });
    assert.throws(
      () => disabledStore.adminGrant(regTmp.token, { adminCode: "WSP-ADMIN-8888", amount: 100 }),
      (e) => e instanceof ProfileError && e.code === "ADMIN_GRANT_DISABLED"
    );

    // 2. 主测试 store
    const store = new ProfileStore({
      filePath,
      adminGrantCode: "SECRET-ADMIN-KEY",
      randomFn: () => 0.1, // 稳定低风险不暴击(暴击需 < 0.08)
    });

    const reg = store.register({ username: "Arthur", password: "password123", nickname: "亚瑟", avatar: "🤠" });
    const reg2 = store.register({ username: "John", password: "password123", nickname: "约翰", avatar: "🎯" });
    assert.strictEqual(reg.profile.schemaVersion, SCHEMA_VERSION);
    const { ResumeStore } = require("./resumeStore");
    const games = new ResumeStore(store);
    const slot = { v: 1, mode: "holdem", id: "abcdef123456", at: Date.now(), info: "第 2 局", state: { phase: "river", pot: 50 } };
    assert.throws(() => games.read("", "holdem"), e => e.code === "AUTH_REQUIRED");
    assert.throws(() => games.read(reg.token, "../"), e => e.code === "INVALID_SAVE");
    const first = games.save(reg.token, "holdem", { base: null, slot });
    assert.deepEqual(games.save(reg.token, "holdem", { base: null, slot }), first);
    assert.deepEqual(new ResumeStore(store).read(reg.token, "holdem"), first);
    assert.equal(games.read(reg.token, "domino"), null);
    assert.equal(games.read(reg2.token, "holdem"), null);
    const next = { ...slot, id: "abc123456789" };
    assert.throws(() => games.save(reg.token, "holdem", { base: null, slot: next }), e => e.code === "SAVE_CONFLICT");
    assert.throws(() => games.save(reg.token, "holdem", { base: slot.id, slot: { ...next, info: "<b>" } }), e => e.code === "INVALID_SAVE");
    assert.equal(games.save(reg.token, "holdem", { base: slot.id, slot: next }).id, next.id);
    assert.strictEqual(reg.profile.cash, 2000);
    assert.strictEqual(reg.profile.bank, 0);
    assert.strictEqual(reg.profile.lockedChips, 0);
    assert.strictEqual(reg.profile.tavern.level, 1);

    // 重名与错密拦截
    assert.throws(() => store.register({ username: "arthur", password: "password123" }), (e) => e.code === "USERNAME_EXISTS");
    assert.throws(() => store.login({ username: "Arthur", password: "wrong" }), (e) => e.code === "INVALID_CREDENTIALS");

    // 3. 银行存取与三段式资金隔离（示例：$10,000 存 $7,000、带 $1,000 上桌、输光离桌剩 $9,000）
    const grant8k = store.adminGrant(reg.token, { adminCode: "SECRET-ADMIN-KEY", amount: 8000, idempotencyKey: "idem-1" });
    assert.strictEqual(grant8k.duplicate, false);
    assert.strictEqual(store.getByToken(reg.token).cash, 10000);
    // 幂等防重复提交
    const grantDup = store.adminGrant(reg.token, { adminCode: "SECRET-ADMIN-KEY", amount: 8000, idempotencyKey: "idem-1" });
    assert.strictEqual(grantDup.duplicate, true);
    assert.strictEqual(store.getByToken(reg.token).cash, 10000);
    // 管理员赠款不计入净盈利榜也不解锁财富成就
    assert.strictEqual(store.getByToken(reg.token).achievements.includes("coins_5k"), false);
    assert.strictEqual(store.getByToken(reg.token).stats.adminGrantedTotal, 8000);

    // 存银行 $7,000 -> 随身现金 $3,000
    store.bankDeposit(reg.token, 7000);
    let ap = store.getByToken(reg.token);
    assert.strictEqual(ap.cash, 3000);
    assert.strictEqual(ap.bank, 7000);

    // 锁 $1,000 上桌 -> 现金剩 $2,000，锁定 $1,000
    store.lockTableChips("arthur", "ROOM1:p1", 1000, "ROOM1");
    ap = store.getByToken(reg.token);
    assert.strictEqual(ap.cash, 2000);
    assert.strictEqual(ap.lockedChips, 1000);

    // 防双花：现金只有 $2,000 不能存 $2,500
    assert.throws(() => store.bankDeposit(reg.token, 2500), (e) => e.code === "INSUFFICIENT_CASH");

    // 输光在桌 $1,000（纯真人对 John 赢 $1,000）
    store.lockTableChips("john", "ROOM1:p2", 1000, "ROOM1");
    const settle1 = store.settleMultiplayerHand({
      settlementId: "ROOM1:hand-uuid-1",
      roomCode: "ROOM1",
      gameType: "holdem",
      walletMode: "real",
      isPureHuman: true,
      tavernOwner: "arthur",
      players: [
        { playerId: "p1", accountUsername: "arthur", lockKey: "ROOM1:p1", beforeChips: 1000, afterChips: 0, delta: -1000, won: false, specialTags: [] },
        { playerId: "p2", accountUsername: "john", lockKey: "ROOM1:p2", beforeChips: 1000, afterChips: 2000, delta: 1000, won: true, specialTags: ["holdem_big_pot"] },
      ],
    });
    assert.strictEqual(settle1.duplicate, false);

    // 重复结算必须幂等跳过
    const settleDup = store.settleMultiplayerHand({
      settlementId: "ROOM1:hand-uuid-1",
      roomCode: "ROOM1",
      gameType: "holdem",
      walletMode: "real",
      isPureHuman: true,
      tavernOwner: "arthur",
      players: [
        { playerId: "p1", accountUsername: "arthur", lockKey: "ROOM1:p1", beforeChips: 1000, afterChips: 0, delta: -1000, won: false },
        { playerId: "p2", accountUsername: "john", lockKey: "ROOM1:p2", beforeChips: 1000, afterChips: 2000, delta: 1000, won: true },
      ],
    });
    assert.strictEqual(settleDup.duplicate, true);

    // 离桌退回（Arthur 输光锁 0 退 0；取出银行 $7,000 后应恰好剩 $9,000！）
    store.releaseTableChips("arthur", "ROOM1:p1");
    store.releaseTableChips("john", "ROOM1:p2");
    ap = store.getByToken(reg.token);
    assert.strictEqual(ap.lockedChips, 0);
    assert.strictEqual(ap.bank, 7000);
    // 含酒馆接待奖励 $120 + 0（扣除这笔系统奖励后本金 2000+7000 = 9000）
    assert.strictEqual(ap.cash - 120 + ap.bank, 9000);
    assert.strictEqual(ap.tavern.popularity, 12); // 10 有效到访 + 2 完赛
    assert.strictEqual(ap.tavern.uniqueVisitorCount, 1);

    // 同日再打一局不重复发访客接待奖
    const settle2 = store.settleMultiplayerHand({
      settlementId: "ROOM1:hand-uuid-2",
      roomCode: "ROOM1",
      gameType: "holdem",
      walletMode: "real",
      isPureHuman: true,
      tavernOwner: "arthur",
      players: [
        { playerId: "p1", accountUsername: "arthur", delta: 0, won: false },
        { playerId: "p2", accountUsername: "john", delta: 0, won: false },
      ],
    });
    assert.strictEqual(settle2.tavernOwnerUpdate.rewardCoins, 0);
    assert.strictEqual(settle2.tavernOwnerUpdate.popularityDelta, 2);

    // 纯真人不守恒拒绝落盘
    assert.throws(
      () =>
        store.settleMultiplayerHand({
          settlementId: "BAD-ZERO-SUM",
          walletMode: "real",
          isPureHuman: true,
          players: [
            { playerId: "p1", accountUsername: "arthur", delta: 100, won: true },
            { playerId: "p2", accountUsername: "john", delta: 0, won: false },
          ],
        }),
      (e) => e.code === "ZERO_SUM_VIOLATION"
    );

    // 4. 北京时间零点前后抢劫限制（23:59 -> 同日拒绝；00:01 -> 次日允许）
    const beforeMidnight = Date.UTC(2026, 11, 26, 15, 59, 0); // BJ 2026-12-26 23:59
    const afterMidnight = Date.UTC(2026, 11, 26, 16, 1, 0);   // BJ 2026-12-27 00:01
    const rDay1 = store.claimDailyRob(reg.token, "general_store", beforeMidnight);
    assert.strictEqual(rDay1.amount, 1000);
    assert.throws(
      () => store.claimDailyRob(reg.token, "system_bank", beforeMidnight + 30_000),
      (e) => e.code === "ROB_ALREADY_CLAIMED"
    );
    const rDay2 = store.claimDailyRob(reg.token, "general_store", afterMidnight);
    assert.strictEqual(rDay2.amount, 1000);

    // 5. 酒馆装修、改名、陈列、分红累计最多3天、公开脱敏
    store.renameTavern(reg.token, "老亚瑟的木棚");
    store.buyTavernDecor(reg.token, "signboard", "brass_lamp");
    store.setTavernShowcase(reg.token, ["first_rob"]);
    const pub = store.getPublicTavern("arthur");
    assert.strictEqual(pub.name, "老亚瑟的木棚");
    assert.strictEqual(pub.decor.signboard.id, "brass_lamp");
    assert.strictEqual(pub.showcase[0].id, "first_rob");
    assert.strictEqual(pub.cash, undefined);
    assert.strictEqual(pub.bank, undefined);
    assert.strictEqual(pub.passwordHash, undefined);

    // 6. 娱乐房严格隔离（不动钱、不记正式连胜、不触发竞技成就）
    const johnBeforeCasual = store.getByToken(reg2.token);
    store.settleMultiplayerHand({
      settlementId: "CASUAL-1",
      walletMode: "casual",
      isPureHuman: true,
      players: [
        { playerId: "p1", accountUsername: "john", delta: 500, won: true, specialTags: ["235_kill"] },
        { playerId: "p2", accountUsername: "arthur", delta: -500, won: false },
      ],
    });
    const johnAfterCasual = store.getByToken(reg2.token);
    assert.strictEqual(johnAfterCasual.cash, johnBeforeCasual.cash);
    assert.strictEqual(johnAfterCasual.stats.casual.totalGames, 1);
    assert.strictEqual(johnAfterCasual.stats.real.killLeopardCount, 0);
    assert.strictEqual(johnAfterCasual.achievements.includes("kill_leopard_235"), false);

    // 7. 管理员口令错误限流（10 分钟 5 次）
    for (let i = 0; i < 5; i++) {
      assert.throws(() => store.adminGrant(reg2.token, { adminCode: "WRONG", amount: 100 }), (e) => e.code === "INVALID_ADMIN_CODE");
    }
    assert.throws(() => store.adminGrant(reg2.token, { adminCode: "SECRET-ADMIN-KEY", amount: 100 }), (e) => e.code === "RATE_LIMITED");

    // 8. 单机离线批量同步：eventId 去重 + 每日上限 $300
    const offEvents = Array.from({ length: 15 }, (_, i) => ({ eventId: `off_${i}`, gameType: "blackjack", won: true, tags: ["blackjack_natural"] }));
    const sOff1 = store.syncOfflineEvents(reg2.token, offEvents);
    assert.strictEqual(sOff1.rewardTotal, 300); // 15 * 30 = 450，被日上限 $300 截断
    assert.ok(sOff1.newlyUnlocked.some((a) => a.id === "bj_natural"));
    const sOffDup = store.syncOfflineEvents(reg2.token, offEvents);
    assert.strictEqual(sOffDup.rewardTotal, 0);

    // 9. 重启自动恢复残留在桌锁筹码
    store.lockTableChips("arthur", "CRASH:p1", 500, "CRASH");
    const cashBeforeReboot = store.getByToken(reg.token).cash;
    const rebooted = new ProfileStore({ filePath, adminGrantCode: "SECRET-ADMIN-KEY" });
    const afterReboot = rebooted.getByToken(reg.token);
    assert.strictEqual(afterReboot.lockedChips, 0);
    assert.strictEqual(afterReboot.cash, cashBeforeReboot + 500);

    // Permanent cosmetics, free re-equips and one-shot reactions use the same wallet.
    const stock = new ProfileStore({ filePath: path.join(dir, "goods.json") });
    const { token } = stock.register({ username: "Collector", password: "sandboxonly" });
    const bought = stock.buyCosmetic(token, "cardBack", "back_pot");
    assert.strictEqual(bought.profile.cash, 2000 - 360 + 150); // first_shop
    assert.strictEqual(bought.profile.cosmetics.equipped.cardBack, "back_pot");
    assert.throws(() => stock.buyCosmetic(token, "cardBack", "back_pot"), e => e.code === "ALREADY_OWNED");
    stock.equipCosmetic(token, "cardBack", "classic_red");
    stock.equipCosmetic(token, "cardBack", "back_pot");
    const decorated = stock.buyTavernDecor(token, "wall", "wall_pot");
    assert.strictEqual(decorated.profile.cash, bought.profile.cash - 520);
    assert.strictEqual(decorated.publicTavern.decor.wall.id, "wall_pot");
    assert.throws(() => stock.buyTavernDecor(token, "wall", "wall_pot"), e => e.code === "ALREADY_OWNED");
    assert.throws(() => stock.buyTavernDecor(token, "wall", "wall_gram"), e => e.code === "INSUFFICIENT_COINS");
    let expected = decorated.profile.cash;
    for (const [id, price] of [["clink", 15], ["play_record", 35], ["pour_tea", 10], ["chime", 20]]) {
      expected -= price;
      assert.strictEqual(stock.spendInteraction(token, id).profile.cash, expected);
    }
    const saved = new ProfileStore({ filePath: path.join(dir, "goods.json") }).getByToken(token);
    assert.strictEqual(saved.cash, expected);
    assert.strictEqual(saved.cosmetics.equipped.cardBack, "back_pot");
    assert.strictEqual(saved.tavern.decorEquipped.wall, "wall_pot");
    const regular = stock.register({ username: "Regular", password: "sandboxonly", excludeFromLeaderboard: true });
    assert.strictEqual(regular.profile.excludeFromLeaderboard, undefined);
    stock.accounts.get("collector").excludeFromLeaderboard = true;
    stock._save();
    const scores = new ProfileStore({ filePath: path.join(dir, "goods.json") });
    for (const board of ["coins", "realProfit", "aiProfit", "wins", "tavern"]) {
      assert.deepStrictEqual(scores.getLeaderboard(board).map(p => p.username), ["Regular"]);
    }

    // 10. 向下兼容迁移 v1 存档
    const v1Path = path.join(dir, "v1.json");
    fs.writeFileSync(
      v1Path,
      JSON.stringify({
        version: 1,
        accounts: {
          oldguy: {
            username: "OldGuy",
            passwordHash: "a:b",
            nickname: "老家伙",
            coins: 4321,
            upgrades: { rob_gear: 2, saloon_dividend: 3 },
          },
        },
      }),
      "utf8"
    );
    const migrated = new ProfileStore({ filePath: v1Path });
    const oldPub = migrated.getPublicProfile("oldguy");
    assert.strictEqual(oldPub.cash, 4321);
    assert.strictEqual(oldPub.bank, 0);
    assert.strictEqual(oldPub.tavern.level, 4); // saloon_dividend Lv.3 -> tavern Lv.4

    // 11. 双坏档保护：主档与 .bak 都损坏时绝不静默覆盖为空档
    const corruptPath = path.join(dir, "corrupt.json");
    fs.writeFileSync(corruptPath, "{broken", "utf8");
    fs.writeFileSync(`${corruptPath}.bak`, "{broken-bak", "utf8");
    assert.throws(() => new ProfileStore({ filePath: corruptPath }), (e) => e instanceof ProfileStoreCorruptError);

    console.log("PASS: server/profileStore.test.js (Schema v2 / 三段式钱包 / 幂等 / 酒馆 / 迁移 / 坏档保护 全部通过)");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

run();
