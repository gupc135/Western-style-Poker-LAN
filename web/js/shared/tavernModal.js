/* =========================================================
   荒野小镖客 — 「我的酒馆」个人经营与装修场景弹窗 (ESM)
   支持：
   - 西部酒馆场景预览（招牌 / 墙饰 / 公共桌布 / 徽章陈列架）
   - 吧台一键领累计最多 3 天分红
   - 保险柜管理随身现金 / 银行存款 / 在桌锁定筹码
   - 一键在我的酒馆开房邀请朋友，朋友来打牌增加人气
   ========================================================= */

import { ProfileClient } from "./profileClient.js";
import { ROOM_MUSIC } from "./bgm.js";
import { salons } from "./salons.js";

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

// Keep credits accessible to guests, including offline Android installations.
function musicCredits() {
  const lists = salons.map(s => {
    const tracks = ROOM_MUSIC[s.id].map(t => {
      const author = t.isrc ? "Kevin MacLeod" : t.file ? "CC0" : "游戏原创";
      return `<li>${esc(t.title)} <small>· ${author}</small></li>`;
    });
    return `<strong>${s.name}</strong><ul>${tracks.join("")}</ul>`;
  });
  return `<details class="pf-card music-credits">
    <summary>唱片架 · 配乐与署名</summary>
    <p>进入不同牌桌会自动切换曲库。点击牌桌上方的 ⏭ 可以跳到下一首。</p>
    ${lists.join("")}
    <p>Kevin MacLeod（incompetech.com）的曲目按 CC BY 4.0 授权。游戏内版本调整了响度，转为单声道并压缩。</p>
    <p>https://creativecommons.org/licenses/by/4.0/</p>
    <p>其余三首录音由本地西部曲库提供，采用 CC0 1.0。另有四首由游戏实时合成。</p>
  </details>`;
}

class TavernModalImpl {
  constructor() {
    this.root = null;
    this.isOpen = false;
    this.activeTab = "hall"; // hall | decor | showcase | safe
    this.message = "";
    this.messageType = "ok";
    this.previewDecor = { signboard: null, felt: null, wall: null };
  }

  init() {
    if (this.root) return;
    this.root = document.createElement("div");
    this.root.id = "tavern-modal-overlay";
    this.root.className = "pf-overlay hidden";
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-label", "我的西部酒馆");
    this.root.addEventListener("click", (e) => {
      if (e.target === this.root) this.close();
    });
    document.body.appendChild(this.root);

    ProfileClient.onChange(() => {
      if (this.isOpen) this.render();
    });
  }

  setMessage(msg, type = "ok") {
    this.message = msg;
    this.messageType = type;
    if (this.isOpen) this.render();
  }

  async open(tab = "hall") {
    this.init();
    this.activeTab = tab || "hall";
    this.message = "";
    this.previewDecor = { signboard: null, felt: null, wall: null };
    this.isOpen = true;
    this.root.classList.remove("hidden");
    this.render();
    await ProfileClient.bootstrap();
    if (this.isOpen) this.render();
  }

  close() {
    this.isOpen = false;
    if (this.root) this.root.classList.add("hidden");
  }

  _findDecor(cat, category, id) {
    const list = cat && cat.tavernDecor && cat.tavernDecor[category];
    return Array.isArray(list) ? list.find((d) => d.id === id) : null;
  }

  render() {
    if (!this.root) return;
    const loggedIn = ProfileClient.isLoggedIn();
    const p = ProfileClient.getProfile();
    const cat = ProfileClient.getCatalog();

    if (!loggedIn || !p?.tavern) {
      this.root.innerHTML = `
        <div class="pf-dialog">
          <div class="pf-header">
            <div class="pf-header-left">
              <div class="pf-title">我的西部酒馆</div>
              <div class="pf-sub"><span class="pf-user-pill guest">登录后免费获赠一间破旧木棚</span></div>
            </div>
            <button class="pf-close-btn" type="button" data-tv="close">✕</button>
          </div>
          <div class="pf-body">
            <div class="tv-welcome"><strong>推开门，今晚你做东</strong></div>
            <div class="pf-card">
              <p class="pf-hint">登录后免费拥有一间酒馆。给店铺起个名，挂上徽章，邀请朋友入座。</p>
              <div class="pf-row pf-space-top">
                <button class="pf-btn gold" type="button" data-tv="go-login">前往登录 / 注册</button>
              </div>
            </div>
            ${musicCredits()}
          </div>
        </div>
      `;
      this.root.querySelector("[data-tv='close']")?.addEventListener("click", () => this.close());
      this.root.querySelector("[data-tv='go-login']")?.addEventListener("click", () => {
        this.close();
        if (window.ProfileModal) window.ProfileModal.open("account");
      });
      return;
    }

    const tv = p.tavern;
    const levels = (cat && cat.tavernLevels) || [];
    const nextLv = levels.find((l) => l.level === tv.level + 1) || null;
    const eqSign = this._findDecor(cat, "signboard", this.previewDecor.signboard || tv.decorEquipped.signboard);
    const eqFelt = this._findDecor(cat, "felt", this.previewDecor.felt || tv.decorEquipped.felt);
    const eqWall = this._findDecor(cat, "wall", this.previewDecor.wall || tv.decorEquipped.wall);
    const achList = (cat && cat.achievements) || [];
    const showcaseItems = (tv.showcase || [])
      .slice(0, tv.showcaseSlots)
      .map((id) => achList.find((a) => a.id === id))
      .filter(Boolean);

    const wallMark = {
      wanted_poster: "WANTED", crossed_revolvers: "⚔", longhorn_trophy: "♉", golden_map: "✥"
    }[eqWall?.id] || "✦";
    const previewing = Object.values(this.previewDecor).some(Boolean);
    const tabs = [
      { id: "hall", label: "酒馆大厅" },
      { id: "decor", label: "装修布置" },
      { id: "showcase", label: "徽章陈列" },
      { id: "safe", label: "保险柜" },
    ];

    let tabHtml = "";
    if (this.activeTab === "hall") {
      tabHtml = `
        <div class="tv-scene" data-sign="${esc(eqSign?.id)}" style="--tv-wall:${esc(eqWall?.swatch || "#3d291b")}; --tv-felt:${esc(eqFelt?.swatch || "#145c38")}; --tv-sign:${esc(eqSign?.swatch || "#5e3d24")};">
          <div class="tv-signboard">
            <div>
              <div class="tv-sign-name">${esc(tv.name)}</div>
              <div class="tv-sign-sub">Lv.${tv.level} ${esc(tv.levelName)} · 店主 ${esc(p.nickname)} · 人气 ${tv.popularity}</div>
            </div>
          </div>
          <div class="tv-wall-shelf">
            <button type="button" class="tv-wall-tag" data-sample="${esc(eqWall?.id)}" data-tv-tab="decor" title="更换墙饰"><b>${wallMark}</b>${esc(eqWall?.name || "素木墙板")}</button>
            <div class="tv-badge-row">
              ${Array.from({ length: tv.showcaseSlots })
                .map((_, idx) => {
                  const it = showcaseItems[idx];
                  return it
                    ? `<button type="button" class="tv-badge-slot filled" data-tv-tab="showcase">${esc(it.icon)} ${esc(it.name)}</button>`
                    : `<button type="button" class="tv-badge-slot empty" data-tv-tab="showcase">＋ 挂徽章</button>`;
                })
                .join("")}
            </div>
          </div>
          <div class="tv-felt-preview">
            <span>桌布 · <strong>${esc(eqFelt?.name || "经典沙龙绿")}</strong></span>
            ${previewing
              ? '<button class="pf-btn gold" type="button" data-tv-tab="decor">返回装修</button>'
              : '<button class="pf-btn gold" type="button" data-tv="host-here">在此开房　›</button>'}
          </div>
        </div>

        <div class="pf-card pf-daily-grid">
          <div class="pf-daily-box">
            <div class="pf-daily-head">吧台分红</div>
            <div class="pf-daily-val">${money(tv.pendingDividendAmount)}<small>累计 ${tv.pendingDividendDays} 天 (上限3天)</small></div>
            <button class="pf-btn emerald" type="button" data-tv="claim-dividend" ${tv.pendingDividendDays > 0 ? "" : "disabled"}>
              ${tv.pendingDividendDays > 0 ? "领取分红" : "今日已领"}
            </button>
          </div>
          <div class="pf-daily-box">
            <div class="pf-daily-head">人气与访客</div>
            <div class="pf-daily-val">${tv.popularity} 人气<small>${tv.uniqueVisitorCount} 位独立好友</small></div>
            <button class="pf-btn secondary" type="button" data-tv="goto-lb">看酒馆榜</button>
          </div>
          <div class="pf-daily-box">
            <div class="pf-daily-head">酒馆升级</div>
            <div class="pf-daily-val">${nextLv ? `${nextLv.icon} ${esc(nextLv.name)}` : "👑 已满级"}<small>${nextLv ? `${money(nextLv.cost)} · 需人气${nextLv.minPopularity}` : "传奇酒馆"}</small></div>
            <button class="pf-btn gold" type="button" data-tv="upgrade" ${nextLv && p.cash >= nextLv.cost && tv.popularity >= nextLv.minPopularity ? "" : "disabled"}>
              ${nextLv ? "立即升级" : "已满级"}
            </button>
          </div>
        </div>

        <div class="pf-card">
          <div class="pf-card-title">🪵 修改招牌名称</div>
          <div class="pf-row">
            <input class="pf-input" id="tv-name-input" maxlength="18" value="${esc(tv.name)}" placeholder="输入酒馆店名" />
            <button class="pf-btn secondary" type="button" data-tv="rename">保存店名</button>
          </div>
          <p class="pf-hint">朋友进入你的酒馆房间后能看到招牌、墙饰、公共桌布和徽章陈列（不会泄露你的余额和银行存款）。</p>
        </div>
        ${musicCredits()}
      `;
    } else if (this.activeTab === "decor") {
      const groups = [
        { key: "wall", label: "🖼️ 墙饰挂件 · 永久拥有，可免费预览" },
        { key: "signboard", label: "🪧 招牌装修" },
        { key: "felt", label: "🟩 公共桌布（进房全桌可见）" },
      ];
      tabHtml = groups
        .map((g) => {
          const items = (cat && cat.tavernDecor && cat.tavernDecor[g.key]) || [];
          const owned = tv.decorOwned[g.key] || [];
          const equipped = tv.decorEquipped[g.key];
          return `
            <div class="pf-section">
              <div class="pf-section-title">${g.label}</div>
              <div class="pf-grid compact">
                ${items
                  .map((it) => {
                    const isOwned = owned.includes(it.id);
                    const isEq = equipped === it.id;
                    const actionBtn = isEq
                      ? `<button class="pf-btn emerald" type="button" disabled>✓ 当前使用</button>`
                      : isOwned
                        ? `<button class="pf-btn secondary" type="button" data-tv-equip-cat="${g.key}" data-tv-equip-id="${esc(it.id)}">装备</button>`
                        : `<button class="pf-btn gold" type="button" data-tv-buy-cat="${g.key}" data-tv-buy-id="${esc(it.id)}" ${p.cash >= it.price ? "" : "disabled"}>购买 ${money(it.price)}</button>`;
                    return `
                      <div class="pf-item-card ${isEq ? "equipped" : ""}">
                        <div class="pf-item-top">
                          <span class="pf-swatch" data-sample="${esc(it.id)}" style="background:${esc(it.swatch)}"></span>
                          <div>
                            <div class="pf-shop-name">${esc(it.name)} ${it.id.startsWith("wall_") ? '<span class="pf-tag-new">上新</span>' : ""} <span class="pf-rarity ${esc(it.rarity)}">${esc(it.rarity)}</span></div>
                            <div class="pf-shop-desc">${esc(it.desc)}</div>
                          </div>
                        </div>
                        <div class="pf-row">
                          <button class="pf-btn secondary" type="button" data-tv-prev-cat="${g.key}" data-tv-prev-id="${esc(it.id)}">预览</button>
                          ${actionBtn}
                        </div>
                      </div>
                    `;
                  })
                  .join("")}
              </div>
            </div>
          `;
        })
        .join("");
    } else if (this.activeTab === "showcase") {
      const unlocked = achList.filter((a) => p.achievements.includes(a.id));
      const selected = new Set(tv.showcase || []);
      tabHtml = `
        <div class="pf-card">
          <div class="pf-card-title">🏅 选择要挂上酒馆墙的成就徽章（${selected.size} / ${tv.showcaseSlots}）</div>
          ${
            unlocked.length === 0
              ? `<p class="pf-hint">还没有已解锁成就，先去完成第 1 次每日抢劫吧！</p>`
              : `
            <div class="pf-grid compact">
              ${unlocked
                .map(
                  (a) => `
                <label class="pf-check-card ${selected.has(a.id) ? "active" : ""}">
                  <input type="checkbox" class="tv-showcase-chk" value="${esc(a.id)}" ${selected.has(a.id) ? "checked" : ""} />
                  <span>${esc(a.icon)} <strong>${esc(a.name)}</strong></span>
                </label>
              `
                )
                .join("")}
            </div>
            <div class="pf-row pf-space-top">
              <button class="pf-btn gold" type="button" data-tv="save-showcase">保存徽章陈列</button>
            </div>
          `
          }
        </div>
      `;
    } else {
      const lockEntries = Object.entries(p.tableLocks || {});
      tabHtml = `
        <div class="pf-card pf-daily-grid">
          <div class="pf-daily-box">
            <div class="pf-daily-head">💵 随身现金</div>
            <div class="pf-daily-val">${money(p.cash)}<small>可用于上桌 / 消费</small></div>
          </div>
          <div class="pf-daily-box">
            <div class="pf-daily-head">🏦 银行存款</div>
            <div class="pf-daily-val">${money(p.bank)}<small>安全隔离不随牌局亏损</small></div>
          </div>
          <div class="pf-daily-box">
            <div class="pf-daily-head">🪙 在桌锁定</div>
            <div class="pf-daily-val">${money(p.lockedChips)}<small>离桌自动退回现金</small></div>
          </div>
        </div>
        <div class="pf-card">
          <div class="pf-card-title">保险柜存取</div>
          <div class="pf-row">
            <input class="pf-input" id="tv-bank-amount" type="number" min="1" value="1000" placeholder="输入金额" />
            <button class="pf-btn emerald" type="button" data-tv="deposit">存入银行</button>
            <button class="pf-btn gold" type="button" data-tv="withdraw">取出到现金</button>
          </div>
          <p class="pf-hint">总资产 ${money(p.totalWealth)}。申请破产救济时会一并核算随身现金、银行存款与在桌锁定筹码。</p>
        </div>
        ${
          lockEntries.length > 0
            ? `<div class="pf-card"><div class="pf-card-title">当前在桌锁定明细</div>${lockEntries
                .map(([k, v]) => `<div class="pf-history-item"><span>房间 ${esc(v.roomCode || k)}</span><strong>${money(v.amount)}</strong></div>`)
                .join("")}</div>`
            : ""
        }
      `;
    }

    this.root.innerHTML = `
      <div class="pf-dialog">
        <div class="pf-header">
          <div class="pf-header-left">
            <div class="pf-title">我的酒馆</div>
            <div class="pf-sub">
              <span class="pf-user-pill">现金 ${money(p.cash)}</span>
              <span class="pf-user-pill">银行 ${money(p.bank)}</span>
              <span class="pf-coin-badge">人气 ${tv.popularity}</span>
            </div>
          </div>
          <button class="pf-close-btn" type="button" data-tv="close">✕</button>
        </div>
        <div class="pf-tabs">
          ${tabs.map((t) => `<button type="button" class="pf-tab ${this.activeTab === t.id ? "active" : ""}" data-tv-tab="${t.id}">${t.label}</button>`).join("")}
          <button type="button" class="pf-tab" data-tv="profile">档案与商店</button>
        </div>
        ${this.message ? `<div class="pf-msg ${this.messageType}">${esc(this.message)}</div>` : ""}
        <div class="pf-body">${tabHtml}</div>
      </div>
    `;

    this._bindEvents(tv.showcaseSlots);
  }

  _bindEvents(maxSlots) {
    this.root.querySelector("[data-tv='profile']")?.addEventListener("click", () => {
      this.close();
      window.ProfileModal?.open("account");
    });
    this.root.querySelector("[data-tv='close']")?.addEventListener("click", () => this.close());
    this.root.querySelectorAll("[data-tv-tab]").forEach((btn) =>
      btn.addEventListener("click", () => {
        this.activeTab = btn.dataset.tvTab;
        this.previewDecor = { signboard: null, felt: null, wall: null };
        this.message = "";
        this.render();
      })
    );

    this.root.querySelector("[data-tv='host-here']")?.addEventListener("click", () => {
      this.close();
      if (window.CasinoShell && typeof window.CasinoShell.switchMode === "function") {
        window.CasinoShell.switchMode("lan-holdem");
      }
      const address = document.getElementById("lan-server-url");
      if (address && !document.getElementById("lan-entry-panel")?.classList.contains("hidden")) {
        address.value = ProfileClient.getApiBase();
        address.dispatchEvent(new Event("change"));
        document.getElementById("lan-create-btn")?.scrollIntoView({ block: "nearest" });
        window.CasinoShell?.toast("选好玩法，点击创建房间即可邀请朋友。", 2600);
      }
    });

    this.root.querySelector("[data-tv='goto-lb']")?.addEventListener("click", () => {
      this.close();
      if (window.ProfileModal) window.ProfileModal.open("leaderboard");
    });

    this.root.querySelector("[data-tv='claim-dividend']")?.addEventListener("click", async () => {
      try {
        const res = await ProfileClient.claimDailyDividend();
        this.setMessage(`🍺 领取累计 ${res.days} 天酒馆分红 ${money(res.amount)}！`, "ok");
      } catch (err) {
        this.setMessage(err.message, "err");
      }
    });

    this.root.querySelector("[data-tv='upgrade']")?.addEventListener("click", async () => {
      try {
        const res = await ProfileClient.upgradeTavern();
        this.setMessage(`🎉 酒馆已升级至 Lv.${res.newLevel}！`, "ok");
      } catch (err) {
        this.setMessage(err.message, "err");
      }
    });

    this.root.querySelector("[data-tv='rename']")?.addEventListener("click", async () => {
      const name = this.root.querySelector("#tv-name-input")?.value?.trim() || "";
      try {
        await ProfileClient.renameTavern(name);
        this.setMessage("酒馆招牌已更新！", "ok");
      } catch (err) {
        this.setMessage(err.message, "err");
      }
    });

    this.root.querySelectorAll("[data-tv-prev-cat]").forEach((btn) =>
      btn.addEventListener("click", () => {
        this.previewDecor[btn.dataset.tvPrevCat] = btn.dataset.tvPrevId;
        this.activeTab = "hall";
        this.setMessage("仅预览，返回装修后可购买或装备", "ok");
      })
    );

    this.root.querySelectorAll("[data-tv-buy-cat]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        try {
          await ProfileClient.buyTavernDecor(btn.dataset.tvBuyCat, btn.dataset.tvBuyId);
          this.previewDecor[btn.dataset.tvBuyCat] = null;
          this.setMessage("装修购入成功，已自动布置到你的酒馆！", "ok");
        } catch (err) {
          this.setMessage(err.message, "err");
        }
      })
    );

    this.root.querySelectorAll("[data-tv-equip-cat]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        try {
          await ProfileClient.equipTavernDecor(btn.dataset.tvEquipCat, btn.dataset.tvEquipId);
          this.previewDecor[btn.dataset.tvEquipCat] = null;
          this.setMessage("已切换酒馆装修！", "ok");
        } catch (err) {
          this.setMessage(err.message, "err");
        }
      })
    );

    this.root.querySelector("[data-tv='save-showcase']")?.addEventListener("click", async () => {
      const checked = Array.from(this.root.querySelectorAll(".tv-showcase-chk:checked")).map((c) => c.value);
      if (checked.length > maxSlots) {
        this.setMessage(`当前酒馆等级最多陈列 ${maxSlots} 枚徽章`, "err");
        return;
      }
      try {
        await ProfileClient.setTavernShowcase(checked);
        this.setMessage("徽章陈列已保存，好友进你的酒馆即可看到！", "ok");
      } catch (err) {
        this.setMessage(err.message, "err");
      }
    });

    this.root.querySelector("[data-tv='deposit']")?.addEventListener("click", async () => {
      const val = Number(this.root.querySelector("#tv-bank-amount")?.value || 0);
      try {
        const res = await ProfileClient.bankDeposit(val);
        this.setMessage(`🔒 已存入银行 ${money(res.amount)}！`, "ok");
      } catch (err) {
        this.setMessage(err.message, "err");
      }
    });

    this.root.querySelector("[data-tv='withdraw']")?.addEventListener("click", async () => {
      const val = Number(this.root.querySelector("#tv-bank-amount")?.value || 0);
      try {
        const res = await ProfileClient.bankWithdraw(val);
        this.setMessage(`💵 已从银行取出 ${money(res.amount)}！`, "ok");
      } catch (err) {
        this.setMessage(err.message, "err");
      }
    });
  }
}

export const TavernModal = new TavernModalImpl();
if (typeof window !== "undefined") {
  window.TavernModal = TavernModal;
}
