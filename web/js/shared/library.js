// Read one owner's saved summaries on menu entry. Never copy a game into the menu.
export function installLibrary(slots, modes, labels) {
  const menu = document.getElementById("start-menu-overlay");
  const latest = document.getElementById("trail-continue");
  const shortcuts = document.getElementById("trail-shortcuts");
  const picker = document.getElementById("trail-pins");
  const note = document.getElementById("trail-storage-note");
  const name = mode => labels[mode].title.replace("荒野小镖客 · ", "");
  const span = (tag, text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  };
  const button = (text, click) => {
    const node = span("button",text);
    node.type = "button";
    node.onclick = click;
    return node;
  };
  function refresh() {
    if (menu.classList.contains("hidden")) return;
    const owner = slots.owner();
    const { entries, latest: last, skipped, favorites } = slots.shelf();
    function open(mode, expected) {
      if (slots.owner() !== owner) return refresh();
      if (expected) {
        try {
          if (slots.read(mode)?.slot.id !== expected) return refresh();
        } catch { return refresh(); }
      }
      window.CasinoShell.switchMode(mode);
    }
    latest.hidden = !last;
    latest.replaceChildren();
    latest.onclick = null;
    if (last) {
      const date = new Date(last.at).toLocaleString("zh-CN", {
        month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit"
      });
      latest.append(span("b","继续上局 · "+name(last.mode)),span("em","›"),
        span("span",last.info),span("small",last.status+"　"+date));
      latest.onclick = () => open(last.mode,last.id);
    }
    note.textContent = skipped ? "有存档暂时无法读取，已跳过。可从原玩法入口检查。" : "";
    const focused = document.activeElement?.dataset.pin;
    shortcuts.replaceChildren();
    function row(label, list) {
      if (!list.length) return;
      const line = document.createElement("div");
      line.append(span("b",label));
      for (const mode of list) line.append(button(name(mode), () => open(mode)));
      shortcuts.append(line);
    }
    row("最近",entries.slice(0,3).map(entry => entry.mode));
    row("收藏",favorites);
    picker.replaceChildren();
    for (const mode of modes) {
      const selected = favorites.includes(mode);
      const item = button((selected ? "★ " : "☆ ") + name(mode), () => {
        if (slots.owner() !== owner) return refresh();
        try { slots.toggleFavorite(mode); }
        catch { note.textContent = "无法保存收藏，请检查浏览器储存空间。"; return; }
        refresh();
      });
      item.dataset.pin = mode;
      item.setAttribute("aria-pressed", String(selected));
      picker.append(item);
      if (focused === mode) item.focus({preventScroll:true});
    }
  }
  window.addEventListener("storage", event => {
    if (!event.key || event.key.startsWith("wsp_game_v1:") || event.key.startsWith("wsp_pins_v1:")) refresh();
  });
  return refresh;
}
