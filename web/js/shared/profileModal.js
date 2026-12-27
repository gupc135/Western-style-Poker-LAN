/* =========================================================
   荒野小镖客 — 云档案、三段式钱包、3选1抢劫、升级商店、23成就、4榜弹窗 (ESM)
   ========================================================= */

import { ProfileClient } from "./profileClient.js";

const AVATAR_CHOICES = ["🤠", "🎯", "🥃", "🎭", "⛏️", "⭐", "💃", "🐺", "🎰", "🐉", "🃏"];

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function money(n) {
  return "$" + Math.max(0, Math.round(Number(n) || 0)).toLocaleString("en-US");
}

function signedMoney(n) {
  const v = Math.round(Number(n) || 0);
  if (v > 0) return `+$${v.toLocaleString("en-US")}`;
  if (v < 0) return `-$${Math.abs(v).toLocaleString("en-US")}`;
  return "$0";
}

class ProfileModalImpl {
  constructor() {
    this.root = null;
    this.achBanner = null;
    this.isOpen = false;
    this.activeTab = "account";
    this.authMode = "login";
    this.selectedAvatar = AVATAR_CHOICES[0];
    this.leaderboardSort = "realProfit";
    this.leaderboardItems = [];
    this.leaderboardLoading = false;
    this.adminExpanded = false;
    this.message = "";
    this.messageType = "";
    this.achTimer = null;
  }

  init() {
    if (this.root) return;
    this.root = document.createElement("div");
    this.root.id = "profile-modal-overlay";
    this.root.className = "pf-overlay hidden";
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-label", "云档案与酒馆商店");
    this.root.addEventListener("click", (e) => {
      if (e.target === this.root) this.close();
    });
    document.body.appendChild(this.root);

    this.achBanner = document.createElement("div");
    this.achBanner.id = "achievement-banner";
    this.achBanner.className = "pf-ach-banner hidden";
    document.body.appendChild(this.achBanner);

    ProfileClient.onAchievementUnlocked = (list) => this.showAchievementBanner(list);
    ProfileClient.onChange(() => {
      if (this.isOpen) this.render();
    });
  }

  showAchievementBanner(list) {
    if (!this.achBanner || !Array.isArray(list) || list.length === 0) return;
    const item = list[0];
    const extra = list.length > 1 ? ` 等 ${list.length} 项` : "";
    const titleTip = item.unlockTitleText ? ` · 解锁称号「${item.unlockTitleText}」` : "";
    this.achBanner.innerHTML = `
      <div class="pf-ach-icon">${esc(item.icon || "🏆")}</div>
      <div class="pf-ach-text">
        <div class="pf-ach-kicker">${item.hidden ? "隐藏" : ""}成就解锁${extra}</div>
        <div class="pf-ach-title">${esc(item.name)} <span class="pf-ach-reward">+${money(item.rewardCoins)}</span></div>
        <div class="pf-ach-desc">${esc(item.desc)}${esc(titleTip)}</div>
      </div>
    `;
    this.achBanner.classList.remove("hidden");
    this.achBanner.classList.add("show");
    clearTimeout(this.achTimer);
    this.achTimer = setTimeout(() => {
      this.achBanner.classList.remove("show");
      setTimeout(() => this.achBanner.classList.add("hidden"), 300);
    }, 4200);
  }

  setMessage(msg, type = "ok") {
    this.message = msg;
    this.messageType = type;
    if (this.isOpen) this.render();
  }

  async open(tab = "account") {
    this.init();
    this.activeTab = tab || "account";
    this.message = "";
    this.isOpen = true;
    this.root.classList.remove("hidden");
    this.render();
    await ProfileClient.bootstrap();
    if (this.activeTab === "leaderboard") {
      await this.fetchLeaderboard();
    }
    if (this.isOpen) this.render();
  }

  close() {
    this.isOpen = false;
    if (this.root) {
      this.root.classList.add("hidden");
      this.root.replaceChildren();
    }
  }

  async fetchLeaderboard() {
    this.leaderboardLoading = true;
    if (this.isOpen) this.render();
    try {
      this.leaderboardItems = await ProfileClient.getLeaderboard(this.leaderboardSort);
    } catch (err) {
      this.setMessage(err.message || "获取排行榜失败", "err");
    } finally {
      this.leaderboardLoading = false;
      if (this.isOpen) this.render();
    }
  }

  render() {
    if (!this.root) return;
    const p = ProfileClient.getProfile();
    const cat = ProfileClient.getCatalog();
    const loggedIn = ProfileClient.isLoggedIn();
    // Keep a login form alive during background catalog and connection refreshes.
    const form = !loggedIn && this.activeTab === "account"
      ? this.root.querySelector("#pf-auth-form") : null;
    const keepForm = form && !!form.querySelector("#pf-nickname") === (this.authMode === "register");
    const focused = keepForm && form.contains(document.activeElement) ? document.activeElement : null;
    const pendingCount = ProfileClient.getPendingQueue().length;
    const syncText =
      pendingCount === 0
        ? "✓ 已同步"
        : ProfileClient.syncStatus === "failed"
          ? `⚠ ${pendingCount}条同步失败(点重试)`
          : `↻ ${pendingCount}条待同步`;

    const userBadge = loggedIn
      ? `<span class="pf-user-pill">${esc(p.avatar)} ${esc(p.nickname)}${p.cosmetics?.equippedTitleText ? ` · <em>${esc(p.cosmetics.equippedTitleText)}</em>` : ""}</span>`
      : `<span class="pf-user-pill guest">未登录 · 游客本地模式</span>`;

    const tabs = [
      { id: "account", label: "👤 金库档案" },
      { id: "upgrades", label: "📈 经济成长" },
      { id: "shop", label: "🎨 外观商店" },
      { id: "achievements", label: "🏆 成就殿堂" },
      { id: "leaderboard", label: "📊 排行榜" },
    ];

    const bodyHtml =
      this.activeTab === "account"
        ? this._renderAccountTab(loggedIn, p, cat, pendingCount, syncText)
        : this.activeTab === "upgrades"
          ? this._renderUpgradesTab(loggedIn, p, cat)
          : this.activeTab === "shop"
            ? this._renderShopTab(loggedIn, p, cat)
            : this.activeTab === "achievements"
              ? this._renderAchievementsTab(loggedIn, p, cat)
              : this._renderLeaderboardTab(loggedIn, p);

    this.root.innerHTML = `
      <div class="pf-dialog">
        <div class="pf-header">
          <div class="pf-header-left">
            <div class="pf-title">云档案与商店</div>
            <div class="pf-sub">
              ${userBadge}
              <span class="pf-coin-badge">现金 ${money(ProfileClient.getCash())}</span>
              ${loggedIn ? `<span class="pf-user-pill">银行 ${money(ProfileClient.getBank())}</span>` : ""}
              ${loggedIn && ProfileClient.getLockedChips() > 0 ? `<span class="pf-user-pill">在桌 ${money(ProfileClient.getLockedChips())}</span>` : ""}
            </div>
          </div>
          <button class="pf-close-btn" type="button" data-action="close">✕</button>
        </div>

        <div class="pf-tabs">
          ${tabs
            .map(
              (t) =>
                `<button type="button" class="pf-tab ${this.activeTab === t.id ? "active" : ""}" data-tab="${t.id}">${t.label}</button>`
            )
            .join("")}
        </div>

        ${this.message ? `<div class="pf-msg ${this.messageType}">${esc(this.message)}</div>` : ""}

        <div class="pf-body">${bodyHtml}</div>
      </div>
    `;

    this._bindEvents();
    if (keepForm) {
      this.root.querySelector("#pf-auth-form")?.replaceWith(form);
      focused?.focus({ preventScroll: true });
    }
  }

  _renderAccountTab(loggedIn, p, cat, pendingCount, syncText) {
    const prefs = ProfileClient.getPrefs();
    const accessCodeRow = ProfileClient.requiresAccessCode || ProfileClient.getAccessCode()
      ? `
        <div class="pf-card">
          <div class="pf-card-title">🔐 服务器进服口令</div>
          <div class="pf-row">
            <input class="pf-input" id="pf-access-code" type="password" placeholder="输入进服口令" value="${esc(ProfileClient.getAccessCode())}" />
            <button class="pf-btn secondary" type="button" data-action="save-access-code">保存口令</button>
          </div>
        </div>
      `
      : "";

    if (!loggedIn) {
      return `
        ${accessCodeRow}
        <div class="pf-card">
          <div class="pf-auth-switch">
            <button type="button" class="pf-seg ${this.authMode === "login" ? "active" : ""}" data-auth-mode="login">账号登录</button>
            <button type="button" class="pf-seg ${this.authMode === "register" ? "active" : ""}" data-auth-mode="register">新账号注册（送 $2,000 + 酒馆）</button>
          </div>
          <form class="pf-form" id="pf-auth-form">
            <label class="pf-field">
              <span>账号名（2~16 位中英文/数字）</span>
              <input class="pf-input" id="pf-username" required minlength="2" maxlength="16" placeholder="例如：arthur" />
            </label>
            <label class="pf-field">
              <span>密码（4~32 位，无需手机号邮箱）</span>
              <input class="pf-input" id="pf-password" type="password" required minlength="4" maxlength="32" placeholder="输入密码" />
            </label>
            ${
              this.authMode === "register"
                ? `
              <label class="pf-field">
                <span>游戏昵称（可选）</span>
                <input class="pf-input" id="pf-nickname" maxlength="16" placeholder="例如：亚瑟·摩根" />
              </label>
              <div class="pf-field">
                <span>选择初始头像</span>
                <div class="pf-avatar-row">
                  ${AVATAR_CHOICES.map((av) => `<button type="button" class="pf-avatar-opt ${av === this.selectedAvatar ? "active" : ""}" data-avatar="${av}">${av}</button>`).join("")}
                </div>
              </div>
            `
                : ""
            }
            <button class="pf-btn primary" type="submit">${this.authMode === "login" ? "登录并同步云存档" : "立即注册并获赠个人酒馆"}</button>
          </form>
          <p class="pf-hint">可信云服地址：<code>${esc(ProfileClient.getApiBase())}</code> · 游客本地筹码不会自动导入云端。</p>
        </div>
        <div class="pf-card">
          <div class="pf-card-title">🔫 每日抢劫（游客体验 · 每天限 1 次）</div>
          <p class="pf-hint">稳定获得 $1,000。登录云账号后解锁 3 选 1 抢劫目标、个人酒馆与跨设备云同步。</p>
          <button class="pf-btn gold" type="button" data-rob-target="general_store" ${ProfileClient.canGuestRobToday() ? "" : "disabled"}>
            ${ProfileClient.canGuestRobToday() ? "🏪 抢劫稳健杂货铺 +$1,000" : "今日已抢劫（明天再来）"}
          </button>
        </div>
      `;
    }

    const ds = p.dailyStatus || {};
    const robTargets = (cat && cat.robTargets) || {};
    const real = p.stats.real || {};
    const casual = p.stats.casual || {};
    const winRate = real.totalGames > 0 ? Math.round((real.wins / real.totalGames) * 100) : 0;

    return `
      ${accessCodeRow}
      <div class="pf-card">
        <div class="pf-row" style="justify-content: space-between; flex-wrap: wrap;">
          <span class="pf-card-title" style="margin:0;">☁️ 云同步状态：<button type="button" class="pf-link-btn" data-action="retry-sync">${esc(syncText)}</button></span>
          <button class="pf-btn secondary" type="button" data-action="open-tavern">🏚️ 前往我的酒馆</button>
        </div>
      </div>

      <div class="pf-card">
        <div class="pf-card-title">🔫 每日抢劫（三选一 · 共享每日 1 次机会）</div>
        <div class="pf-daily-grid">
          ${Object.values(robTargets)
            .map((t) => {
              const prev = ds.robPreviews && ds.robPreviews[t.id];
              const floor = prev ? prev.floor : t.baseFloor;
              const maxBase = prev ? prev.maxBase : t.tiers[t.tiers.length - 1].amount;
              return `
                <div class="pf-daily-box">
                  <div class="pf-daily-head">${esc(t.icon)} ${esc(t.name)}</div>
                  <div class="pf-daily-val">${money(floor)}~${money(maxBase)}<small>${esc(t.risk)}</small></div>
                  <button class="pf-btn gold" type="button" data-rob-target="${esc(t.id)}" ${ds.canRob ? "" : "disabled"}>
                    ${ds.canRob ? "就抢这里" : "今日已抢"}
                  </button>
                </div>
              `;
            })
            .join("")}
        </div>
      </div>

      <div class="pf-card pf-daily-grid">
        <div class="pf-daily-box">
          <div class="pf-daily-head">🍺 酒馆分红</div>
          <div class="pf-daily-val">${money(p.tavern.pendingDividendAmount)}<small>累计 ${p.tavern.pendingDividendDays} 天 (上限3天)</small></div>
          <button class="pf-btn emerald" type="button" data-action="dividend" ${ds.canDividend ? "" : "disabled"}>
            ${ds.canDividend ? "领取分红" : "今日已领"}
          </button>
        </div>
        <div class="pf-daily-box">
          <div class="pf-daily-head">🛡️ 破产救济</div>
          <div class="pf-daily-val">${money(ds.bailoutAmount)}<small>总资产 &lt; $${ds.bailoutThreshold} 可领</small></div>
          <button class="pf-btn secondary" type="button" data-action="bailout" ${ds.canBailout ? "" : "disabled"}>
            ${p.totalWealth >= ds.bailoutThreshold ? "资产充足" : ds.canBailout ? "申请救济" : "今日已领"}
          </button>
        </div>
        <div class="pf-daily-box">
          <div class="pf-daily-head">🎮 单机练习补助</div>
          <div class="pf-daily-val">${money(ds.offlineDailyUsed)} / ${money(ds.offlineDailyCap)}<small>今日已领取</small></div>
          <button class="pf-btn secondary" type="button" data-action="open-tavern-safe">去银行存取</button>
        </div>
      </div>

      <div class="pf-card">
        <div class="pf-card-title">📊 三类战绩分离统计（${esc(p.username)}）</div>
        <div class="pf-stats-grid">
          <div class="pf-stat"><span>金币房局数 / 胜率</span><strong>${real.totalGames || 0} / ${winRate}%</strong></div>
          <div class="pf-stat"><span>纯真人竞技净额</span><strong>${signedMoney(real.pureHumanNetProfit || 0)}</strong></div>
          <div class="pf-stat"><span>含 AI 金币局净额</span><strong>${signedMoney(real.aiNetProfit || 0)}</strong></div>
          <div class="pf-stat"><span>娱乐房对局 / 胜</span><strong>${casual.totalGames || 0} / ${casual.wins || 0}</strong></div>
          <div class="pf-stat"><span>当前/最高连胜</span><strong>${real.currentStreak || 0} / ${real.bestStreak || 0}</strong></div>
          <div class="pf-stat"><span>已解锁成就</span><strong>${p.achievements.length} / ${(cat && cat.achievements?.length) || 23}</strong></div>
        </div>
        <div class="pf-row pf-space-top" style="flex-wrap:wrap; gap:10px; font-size:0.75rem;">
          <label><input type="checkbox" id="pf-pref-override-felt" ${prefs.overrideTavernFelt ? "checked" : ""} /> 使用个人桌布覆盖酒馆公共桌布</label>
          <label><input type="checkbox" id="pf-pref-no-fx" ${prefs.disableInteractionFx ? "checked" : ""} /> 关闭互动道具视觉特效</label>
        </div>
        <div class="pf-row pf-space-top">
          <input class="pf-input" id="pf-edit-nick" maxlength="16" value="${esc(p.nickname)}" placeholder="修改昵称" />
          <button class="pf-btn secondary" type="button" data-action="save-nickname">更新昵称</button>
          <button class="pf-btn danger" type="button" data-action="logout">退出登录</button>
        </div>
      </div>

      <div class="pf-card">
        <button class="pf-fold-toggle" type="button" data-action="toggle-admin">
          <span>🔑 管理员口令发金币（单列赠款，不计竞技盈利）</span>
          <span>${this.adminExpanded ? "▲ 收起" : "▼ 展开"}</span>
        </button>
        ${
          this.adminExpanded
            ? `
          <form class="pf-form pf-space-top" id="pf-admin-form">
            <input class="pf-input" id="pf-admin-code" type="password" autocomplete="off" required placeholder="输入服务端配置的管理员口令" />
            <div class="pf-row">
              <input class="pf-input" id="pf-admin-amount" type="number" min="1" max="1000000" value="5000" required placeholder="金币数量" />
              <input class="pf-input" id="pf-admin-target" type="text" placeholder="目标账号（留空发给自己）" />
            </div>
            <button class="pf-btn gold" type="submit">校验口令并发放金币</button>
          </form>
        `
            : ""
        }
      </div>

      ${
        p.history && p.history.length > 0
          ? `
        <div class="pf-card">
          <div class="pf-card-title">🧾 最近资金流水</div>
          <div class="pf-history-list">
            ${p.history
              .slice(0, 10)
              .map(
                (h) => `
              <div class="pf-history-item">
                <span>${esc(h.label)}</span>
                <strong class="${h.delta >= 0 ? "pos" : "neg"}">${signedMoney(h.delta)}</strong>
              </div>
            `
              )
              .join("")}
          </div>
        </div>
      `
          : ""
      }
    `;
  }

  _renderUpgradesTab(loggedIn, p, cat) {
    if (!loggedIn) return `<div class="pf-empty">请先在「金库档案」登录云账号，即可购买经济成长升级。</div>`;
    if (!cat || !cat.upgrades) return `<div class="pf-empty">正在加载升级目录…</div>`;
    return `
      <div class="pf-card">
        <p class="pf-hint">原「酒馆股份」已合并到「🏚️ 我的酒馆」等级成长中，旧存档等级已自动无损迁移。</p>
      </div>
      <div class="pf-grid">
        ${Object.values(cat.upgrades)
          .map((u) => {
            const curLv = (p.upgrades && p.upgrades[u.id]) || 0;
            const maxLv = u.levels.length;
            const isMax = curLv >= maxLv;
            const next = isMax ? null : u.levels[curLv];
            const curSpec = curLv > 0 ? u.levels[curLv - 1] : null;
            return `
              <div class="pf-shop-card">
                <div class="pf-shop-head">
                  <span class="pf-shop-icon">${esc(u.icon)}</span>
                  <div>
                    <div class="pf-shop-name">${esc(u.name)} <span class="pf-lv">Lv.${curLv}/${maxLv}</span></div>
                    <div class="pf-shop-desc">${esc(u.desc)}</div>
                  </div>
                </div>
                <div class="pf-shop-cur">当前：${curSpec ? esc(curSpec.label) : "基础默认"}</div>
                ${
                  isMax
                    ? `<button class="pf-btn secondary" type="button" disabled>已达满级</button>`
                    : `
                  <div class="pf-shop-next">下一级：${esc(next.label)}</div>
                  <button class="pf-btn gold" type="button" data-upgrade="${esc(u.id)}" ${p.cash >= next.cost ? "" : "disabled"}>
                    升级 (${money(next.cost)})
                  </button>
                `
                }
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  _renderShopTab(loggedIn, p, cat) {
    if (!loggedIn) return `<div class="pf-empty">请先在「金库档案」登录云账号，即可购买并装备个人外观。</div>`;
    if (!cat || !cat.cosmetics) return `<div class="pf-empty">正在加载商店物品…</div>`;
    const groups = [
      { key: "cardBack", label: "🎴 个人牌背 · 永久拥有，仅自己可见" },
      { key: "tableTheme", label: "🃏 个人牌桌主题（可覆盖酒馆桌布）" },
      { key: "avatarFrame", label: "⭕ 联机头像框（全桌可见）" },
      { key: "title", label: "🏷️ 专属称号（全桌可见）" },
    ];
    return groups
      .map((g) => {
        const items = cat.cosmetics[g.key] || [];
        const owned = (p.cosmetics && p.cosmetics.owned && p.cosmetics.owned[g.key]) || [];
        const equipped = (p.cosmetics && p.cosmetics.equipped && p.cosmetics.equipped[g.key]) || "";
        return `
          <div class="pf-section">
            <div class="pf-section-title">${g.label}</div>
            <div class="pf-grid compact">
              ${items
                .map((it) => {
                  const isOwned = owned.includes(it.id);
                  const isEq = equipped === it.id;
                  const btn = isEq
                    ? `<button class="pf-btn emerald" type="button" disabled>✓ 使用中</button>`
                    : isOwned
                      ? `<button class="pf-btn secondary" type="button" data-equip-cat="${g.key}" data-equip-id="${esc(it.id)}">装备</button>`
                      : it.unlockOnly
                        ? `<button class="pf-btn secondary" type="button" disabled>成就解锁</button>`
                        : `<button class="pf-btn gold" type="button" data-buy-cat="${g.key}" data-buy-id="${esc(it.id)}" ${p.cash >= it.price ? "" : "disabled"}>购买 ${money(it.price)}</button>`;
                  return `
                    <div class="pf-item-card ${isEq ? "equipped" : ""}">
                      <div class="pf-item-top">
                        ${it.swatch ? `<span class="pf-swatch" data-sample="${esc(it.id)}" style="background:${esc(it.swatch)}"></span>` : `<span class="pf-swatch-tag">${esc(it.text || "无")}</span>`}
                        <div>
                          <div class="pf-shop-name">${esc(it.name)} ${it.id.startsWith("back_") ? '<span class="pf-tag-new">上新</span>' : ""} <span class="pf-rarity ${esc(it.rarity || "common")}">${esc(it.rarity || "common")}</span></div>
                          <div class="pf-shop-desc">${esc(it.desc)}</div>
                        </div>
                      </div>
                      ${btn}
                    </div>
                  `;
                })
                .join("")}
            </div>
          </div>
        `;
      })
      .join("");
  }

  _renderAchievementsTab(loggedIn, p, cat) {
    const list = (cat && cat.achievements) || [];
    const unlockedSet = new Set(loggedIn && p ? p.achievements || [] : []);
    return `
      <div class="pf-ach-summary">已解锁：<strong>${unlockedSet.size} / ${list.length}</strong>${loggedIn ? "（真实引擎事件判定 · 可挂入酒馆徽章墙）" : "（登录云账号后同步进度）"}</div>
      <div class="pf-grid compact">
        ${list
          .map((a) => {
            const done = unlockedSet.has(a.id);
            const hideDetail = a.hidden && !done;
            return `
              <div class="pf-ach-card ${done ? "done" : "locked"}">
                <div class="pf-ach-card-icon">${hideDetail ? "❓" : esc(a.icon)}</div>
                <div class="pf-ach-card-body">
                  <div class="pf-shop-name">${hideDetail ? "隐藏成就" : esc(a.name)} <span class="pf-rarity ${esc(a.rarity || "common")}">${esc(a.rarity || "common")}</span> ${done ? `<span class="pf-done-badge">✓ 已达成</span>` : ""}</div>
                  <div class="pf-shop-desc">${hideDetail ? "达成特殊条件后揭晓" : esc(a.desc)}</div>
                  <div class="pf-ach-meta">奖励 ${money(a.rewardCoins)}${a.unlockTitle ? " · 含专属称号" : ""}</div>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  _renderLeaderboardTab(loggedIn, p) {
    const myUser = loggedIn && p ? p.username : "";
    const metricLabel =
      this.leaderboardSort === "realProfit"
        ? "纯真人盈利"
        : this.leaderboardSort === "aiProfit"
          ? "含AI金币盈利"
          : this.leaderboardSort === "tavern"
            ? "酒馆人气"
            : "净赚资产";
    return `
      <div class="pf-auth-switch" style="flex-wrap: wrap;">
        <button type="button" class="pf-seg ${this.leaderboardSort === "realProfit" ? "active" : ""}" data-lb-sort="realProfit">⚔️ 纯真人竞技</button>
        <button type="button" class="pf-seg ${this.leaderboardSort === "aiProfit" ? "active" : ""}" data-lb-sort="aiProfit">🤖 含AI金币榜</button>
        <button type="button" class="pf-seg ${this.leaderboardSort === "coins" ? "active" : ""}" data-lb-sort="coins">💰 净财富榜</button>
        <button type="button" class="pf-seg ${this.leaderboardSort === "tavern" ? "active" : ""}" data-lb-sort="tavern">🏚️ 酒馆人气</button>
      </div>
      ${
        this.leaderboardLoading
          ? `<div class="pf-empty">正在加载排行榜…</div>`
          : this.leaderboardItems.length === 0
            ? `<div class="pf-empty">暂无上榜玩家，快来注册成为首位荒野传奇！</div>`
            : `
          <div class="pf-lb-list">
            ${this.leaderboardItems
              .map((it) => {
                const isMe = myUser && it.username === myUser;
                const valText =
                  this.leaderboardSort === "realProfit"
                    ? signedMoney(it.realProfit)
                    : this.leaderboardSort === "aiProfit"
                      ? signedMoney(it.aiProfit)
                      : this.leaderboardSort === "tavern"
                        ? `${it.tavernPopularity} 人气`
                        : money(it.netEarnedWealth);
                return `
                  <div class="pf-lb-row ${isMe ? "me" : ""}">
                    <span class="pf-lb-rank">#${it.rank}</span>
                    <span class="pf-lb-avatar frame-${esc(it.avatarFrame || "none")}">${esc(it.avatar)}</span>
                    <div class="pf-lb-info">
                      <div class="pf-lb-name">${esc(it.nickname)}${it.titleText ? ` <em class="pf-lb-title">${esc(it.titleText)}</em>` : ""}</div>
                      <div class="pf-lb-sub">${esc(it.tavernName)} (Lv.${it.tavernLevel}) · 成就 ${it.achievementCount}/23</div>
                    </div>
                    <div class="pf-lb-val"><small>${metricLabel}</small><strong>${valText}</strong></div>
                  </div>
                `;
              })
              .join("")}
          </div>
        `
      }
    `;
  }

  _bindEvents() {
    if (!this.root) return;
    this.root.querySelectorAll("[data-action='close']").forEach((btn) =>
      btn.addEventListener("click", () => this.close())
    );
    this.root.querySelectorAll("[data-tab]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        this.activeTab = btn.dataset.tab;
        this.message = "";
        this.render();
        if (this.activeTab === "leaderboard") await this.fetchLeaderboard();
      })
    );
    this.root.querySelectorAll("[data-auth-mode]").forEach((btn) =>
      btn.addEventListener("click", () => {
        this.authMode = btn.dataset.authMode;
        this.message = "";
        this.render();
      })
    );
    this.root.querySelectorAll("[data-avatar]").forEach((btn) =>
      btn.addEventListener("click", () => {
        this.selectedAvatar = btn.dataset.avatar;
        this.root.querySelectorAll("[data-avatar]").forEach((option) => {
          option.classList.toggle("active", option === btn);
          option.setAttribute("aria-pressed", String(option === btn));
        });
      })
    );

    const authForm = this.root.querySelector("#pf-auth-form");
    if (authForm) {
      authForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const username = this.root.querySelector("#pf-username")?.value?.trim() || "";
        const password = this.root.querySelector("#pf-password")?.value || "";
        const nickname = this.root.querySelector("#pf-nickname")?.value?.trim() || "";
        try {
          if (this.authMode === "register") {
            await ProfileClient.register({ username, password, nickname, avatar: this.selectedAvatar });
            this.setMessage("注册成功！已赠送 $2,000 启动金与一间个人破旧木棚酒馆", "ok");
          } else {
            await ProfileClient.login({ username, password });
            this.setMessage("登录成功！云存档、酒馆装修与成就已同步", "ok");
          }
        } catch (err) {
          this.setMessage(err.message || "操作失败", "err");
        }
      });
    }

    const adminForm = this.root.querySelector("#pf-admin-form");
    if (adminForm) {
      adminForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const adminCode = this.root.querySelector("#pf-admin-code")?.value || "";
        const amount = Number(this.root.querySelector("#pf-admin-amount")?.value || 0);
        const targetUsername = this.root.querySelector("#pf-admin-target")?.value?.trim() || "";
        const confirmLabel = targetUsername || "当前自己账号";
        if (typeof window.confirm === "function" && !window.confirm(`确认向「${confirmLabel}」发放 $${amount} 管理员赠款？`)) {
          return;
        }
        try {
          const res = await ProfileClient.adminGrant({ adminCode, amount, targetUsername });
          this.root.querySelector("#pf-admin-code").value = "";
          this.setMessage(`已向「${res.targetUsername}」单列发放 ${money(res.amount)}！`, "ok");
        } catch (err) {
          this.setMessage(err.message || "发放失败", "err");
        }
      });
    }

    this.root.querySelector("[data-action='save-access-code']")?.addEventListener("click", () => {
      const val = this.root.querySelector("#pf-access-code")?.value?.trim() || "";
      ProfileClient.setAccessCode(val);
      this.setMessage(val ? "已保存进服口令" : "已清除进服口令", "ok");
    });

    this.root.querySelector("[data-action='retry-sync']")?.addEventListener("click", async () => {
      await ProfileClient.flushOfflineQueue();
      this.render();
    });

    this.root.querySelector("[data-action='open-tavern']")?.addEventListener("click", () => {
      this.close();
      if (window.TavernModal) window.TavernModal.open("hall");
    });

    this.root.querySelector("[data-action='open-tavern-safe']")?.addEventListener("click", () => {
      this.close();
      if (window.TavernModal) window.TavernModal.open("safe");
    });

    this.root.querySelector("#pf-pref-override-felt")?.addEventListener("change", (e) => {
      ProfileClient.updatePrefs({ overrideTavernFelt: Boolean(e.target.checked) });
    });

    this.root.querySelector("#pf-pref-no-fx")?.addEventListener("change", (e) => {
      ProfileClient.updatePrefs({ disableInteractionFx: Boolean(e.target.checked) });
    });

    this.root.querySelector("[data-action='toggle-admin']")?.addEventListener("click", () => {
      this.adminExpanded = !this.adminExpanded;
      this.render();
    });

    this.root.querySelector("[data-action='save-nickname']")?.addEventListener("click", async () => {
      const nick = this.root.querySelector("#pf-edit-nick")?.value?.trim() || "";
      try {
        await ProfileClient.updateProfile({ nickname: nick });
        this.setMessage("昵称已更新并同步云端", "ok");
      } catch (err) {
        this.setMessage(err.message, "err");
      }
    });

    this.root.querySelector("[data-action='logout']")?.addEventListener("click", async () => {
      await ProfileClient.logout();
      this.setMessage("已退出云账号", "ok");
    });

    this.root.querySelectorAll("[data-rob-target]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        try {
          const res = await ProfileClient.claimDailyRob(btn.dataset.robTarget);
          const critText = res.isCrit ? "（暴击 ×1.5！）" : "";
          this.setMessage(`🔫 抢劫「${res.targetName}」${res.tierLabel}：+${money(res.amount)}${critText}`, "ok");
        } catch (err) {
          this.setMessage(err.message, "err");
        }
      })
    );

    this.root.querySelector("[data-action='dividend']")?.addEventListener("click", async () => {
      try {
        const res = await ProfileClient.claimDailyDividend();
        this.setMessage(`🍺 领取累计 ${res.days} 天酒馆分红 ${money(res.amount)}！`, "ok");
      } catch (err) {
        this.setMessage(err.message, "err");
      }
    });

    this.root.querySelector("[data-action='bailout']")?.addEventListener("click", async () => {
      try {
        const res = await ProfileClient.claimDailyBailout();
        this.setMessage(`🛡️ 已领取破产救济 ${money(res.amount)}！`, "ok");
      } catch (err) {
        this.setMessage(err.message, "err");
      }
    });

    this.root.querySelectorAll("[data-upgrade]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        try {
          const res = await ProfileClient.buyUpgrade(btn.dataset.upgrade);
          this.setMessage(`升级成功！已升至 Lv.${res.newLevel}`, "ok");
        } catch (err) {
          this.setMessage(err.message, "err");
        }
      })
    );

    this.root.querySelectorAll("[data-buy-cat]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        try {
          await ProfileClient.buyCosmetic(btn.dataset.buyCat, btn.dataset.buyId);
          this.setMessage("购买成功，已自动装备！", "ok");
        } catch (err) {
          this.setMessage(err.message, "err");
        }
      })
    );

    this.root.querySelectorAll("[data-equip-cat]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        try {
          await ProfileClient.equipCosmetic(btn.dataset.equipCat, btn.dataset.equipId);
          this.setMessage("外观已切换并即时生效！", "ok");
        } catch (err) {
          this.setMessage(err.message, "err");
        }
      })
    );

    this.root.querySelectorAll("[data-lb-sort]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        this.leaderboardSort = btn.dataset.lbSort;
        await this.fetchLeaderboard();
      })
    );
  }
}

export const ProfileModal = new ProfileModalImpl();
if (typeof window !== "undefined") {
  window.ProfileModal = ProfileModal;
}
