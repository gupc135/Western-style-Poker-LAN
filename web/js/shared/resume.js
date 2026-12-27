import { ProfileClient } from "./profileClient.js";
import { modes, SaveSlots } from "./saveSlots.js";

let active = null;
let attempt = 0;
const dialog = document.getElementById("resume-dialog");
const status = document.getElementById("save-status");
export const slots = new SaveSlots(ProfileClient, {
  getItem: key => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
}, (mode, text) => {
  if (active?.mode === mode) status.textContent = text;
  if (!active) window.dispatchEvent(new Event("wsp-slot-change"));
});

export function saveTable(mode, state) {
  if (!active || active.mode !== mode || active.key !== slots.key(mode)) return;
  active.pending = state;
  try {
    const raw = JSON.stringify(state, (_, v) => v instanceof Set ? [...v] : v);
    if (raw === active.last) {
      active.pending = null;
      return;
    }
    const prior = active.last && slots.read(mode);
    if (prior && prior.slot.id !== active.id) {
      status.textContent = "另一个窗口已存档 · 请重新进入";
      return;
    }
    const next = slots.checkpoint(mode, state, prior ? prior.base : active.base);
    active.last = raw;
    active.id = next.id;
    active.pending = null;
  } catch {
    status.textContent = "未能存档 · 请检查存储空间";
  }
}

export function playing() {
  return !!active && active.key === slots.key(active.mode);
}

// Confirm the last playable state is durable before releasing timers and the view.
export function confirmCheckpoint() {
  if (!playing()) return false;
  const { mode, pending } = active;
  if (pending) saveTable(mode, pending);
  if (active.pending || !active.last) return false;
  try {
    const saved = slots.read(mode);
    if (saved?.slot.id === active.id && JSON.stringify(saved.slot.state) === active.last) return true;
    status.textContent = "本机存档已改变 · 未覆盖";
  } catch {
    status.textContent = "存档读取失败 · 请检查存储空间";
  }
  return false;
}

export function flush() {
  if (active && active.key === slots.key(active.mode)) return slots.flush(active.mode, true);
}
export function leaveTable() {
  ++attempt;
  const pending = flush();
  active = null;
  status.hidden = true;
  dialog.hidden = true;
  dialog.replaceChildren();
  return pending;
}
function retry() {
  if (ProfileClient.isLoggedIn()) for (const mode of modes) slots.flush(mode);
}
window.addEventListener("online", retry);
window.addEventListener("pagehide", flush);
document.addEventListener("visibilitychange", () => document.hidden ? flush() : retry());
let owner = slots.owner();
ProfileClient.onChange(() => {
  if (owner === slots.owner()) return;
  owner = slots.owner();
  if (active || !dialog.hidden) {
    // Never attach a table opened by one user to another user's wallet.
    window.CasinoShell.openStartMenu();
  }
  retry();
});
setTimeout(retry, 1000);

function panel(title, message) {
  dialog.hidden = false;
  dialog.innerHTML = '<div class="resume-box"><small>★　荒野手记　★</small><h2></h2><p></p><div class="resume-actions"></div></div>';
  dialog.querySelector("h2").textContent = title;
  dialog.querySelector("p").textContent = message;
  return (label, handler, kind = "", detail = "") => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = kind;
    button.textContent = label;
    if (detail) {
      const desc = document.createElement("span");
      desc.textContent = detail;
      button.append(desc);
    }
    button.onclick = handler;
    dialog.querySelector(".resume-actions").append(button);
    return button;
  };
}
function details(slot) {
  return slot.info + "　" + new Date(slot.at).toLocaleString("zh-CN", {
    month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit",
  });
}
export async function enterTable(mode, title, start, back) {
  const ticket = ++attempt;
  const key = slots.key(mode);
  if (ProfileClient.isLoggedIn()) panel(title, "正在核对本机和云端进度…")("返回主菜单", back, "quiet");
  const opt = await slots.options(mode);
  if (ticket !== attempt || !opt || key !== slots.key(mode)) return;
  function begin(slot) {
    if (ticket !== attempt || key !== slots.key(mode)) return;
    dialog.hidden = true;
    dialog.replaceChildren();
    active = { key, mode, base: opt.base, last: null };
    status.hidden = false;
    status.textContent = opt.offline ? "云端未连接" : "自动存档";
    try {
      let resumed = null;
      if (slot) {
        resumed = JSON.parse(JSON.stringify(slot.state));
        const dirty = ProfileClient.isLoggedIn() && slot.id !== opt.base;
        slots.write(mode, { slot, base: opt.base, dirty });
        active.id = slot.id;
        active.last = JSON.stringify(resumed);
        status.textContent = !ProfileClient.isLoggedIn() ? "本机已存"
          : opt.offline || dirty ? "本机已存 · 待同步" : "已同步云端";
        if (dirty) slots.schedule(mode);
      }
      start(resumed);
    } catch (err) {
      console.error("Table init", mode, err);
      active = null;
      const button = panel(title, "牌局恢复失败。可以返回，或放弃旧进度重新开始。");
      if (slot) button("重新开始", confirmNew);
      button("返回主菜单", back, "quiet");
    }
  }
  function confirmNew() {
    const button = panel(title, "将替换这个玩法的进度。其他玩法、金币和成就不受影响。");
    button("确认重新开始", () => begin(null), "gold");
    button("取消", choose);
  }
  function choose() {
    const button = panel(title, opt.other ? "两台设备都有新进度。请选择保留哪一份，另一份将被替换。"
      : opt.broken ? "本机存档无法读取。" : opt.offline ? "云端暂时不可用。本机仍会自动保存，联网后再同步。"
      : opt.source === "云端" ? "已找到云端存档" : "已找到本机存档");
    if (opt.primary) button(opt.other ? "继续本机进度" : "继续上局", () => begin(opt.primary), "gold", details(opt.primary)).focus();
    if (opt.other) button("继续云端进度", () => begin(opt.other), "", details(opt.other));
    button("重新开始", confirmNew);
    button("返回主菜单", back, "quiet");
  }
  if (opt.primary || opt.broken) choose();
  else begin(null);
}
