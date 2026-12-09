// renderer.js — 侧边栏渲染：玻璃外观、图标角标、拖拽、点击拉取列表。
(() => {
  const api = window.sidebarAPI;
  if (!api) {
    document.getElementById("items").textContent = "预加载脚本未就绪";
    return;
  }

  const itemsEl = document.getElementById("items");
  const lastEl = document.getElementById("lastUpdate");
  const root = document.documentElement;
  let currentItems = [];
  let busy = false;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[c]);
  }

  function withOpacity(tint, opacity) {
    const base = String(tint || "rgba(255, 255, 255, 0.12)");
    if (opacity == null) return base;
    const m = base.match(/^rgba?\(([^)]+)\)$/i);
    if (!m) return base;
    const parts = m[1].split(",").map((s) => s.trim());
    if (parts.length === 4) parts[3] = String(Number(opacity));
    else parts.push(String(Number(opacity)));
    return `rgba(${parts.join(", ")})`;
  }

  function applyAppearance(a) {
    root.style.setProperty("--tint", withOpacity(a.tint, a.opacity));
    root.style.setProperty("--border", a.borderColor || "rgba(255,255,255,0.30)");
    root.style.setProperty("--blur", `${Number(a.blur) || 20}px`);
    root.style.setProperty("--badge", a.badgeColor || "#ff3b30");
    root.style.setProperty("--item-size", `${Number(a.itemSize) || 48}px`);
    root.style.setProperty("--gap", `${Number(a.gap) || 14}px`);
    document.body.classList.toggle("side-left", a.position === "left");
  }

  function renderItems(items) {
    currentItems = items;
    itemsEl.innerHTML = "";
    items.forEach((item) => {
      const btn = document.createElement("button");
      btn.className = "item";
      btn.type = "button";
      btn.dataset.id = esc(item.id);
      btn.title = "";
      btn.innerHTML =
        lucideSvg(item.icon, 22, item.color || "#ffffff") +
        '<span class="badge hidden" data-badge></span>' +
        `<span class="tip">${esc(item.label)}</span>`;
      btn.addEventListener("click", () => onItemClick(item));
      itemsEl.appendChild(btn);
    });
  }

  async function onItemClick(item) {
    if (busy) return;
    busy = true;
    try {
      const result = await api.getItemList(item.id);
      api.showPanel({
        itemId: item.id,
        label: item.label,
        icon: item.icon,
        color: item.color,
        rows: result.rows,
        error: result.error
      });
    } catch (e) {
      api.showPanel({
        itemId: item.id, label: item.label, icon: item.icon, color: item.color,
        rows: [], error: String(e && e.message ? e.message : e)
      });
    } finally {
      busy = false;
    }
  }

  function updateCounts(snapshot) {
    if (!snapshot || typeof snapshot !== "object") return;
    Object.entries(snapshot).forEach(([id, value]) => {
      const badge = itemsEl.querySelector(`[data-id="${CSS.escape(id)}"] [data-badge]`);
      if (!badge || !value) return;
      const failed = !!value.error;
      const text = failed ? "!" : value.count == null ? "-" : String(value.count);
      if (badge.textContent !== text) {
        badge.textContent = text;
        badge.classList.remove("bump");
        void badge.offsetWidth;
        badge.classList.add("bump");
      }
      badge.classList.toggle("hidden", !failed && (!value.count || value.count === 0));
      badge.classList.toggle("error", failed);
      badge.title = failed ? value.error : "";
    });
    const d = new Date();
    lastEl.textContent = d.toLocaleTimeString("zh-CN", { hour12: false });
  }

  function setupDrag() {
    const zone = document.getElementById("dragZone");
    const gear = document.getElementById("configBtn");
    gear.innerHTML = lucideSvg("settings", 13, "currentColor");
    gear.addEventListener("pointerdown", (e) => e.stopPropagation());
    gear.addEventListener("click", () => api.openConfig());

    // 这里只发开始/结束信号，实际位移由主进程读取全局光标驱动，
    // 鼠标移出窄条后仍可继续拖动。
    zone.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      try { zone.setPointerCapture(e.pointerId); } catch (_) {}
      api.dragStart();
    });
    const endDrag = () => api.dragEnd();
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    window.addEventListener("blur", endDrag);
  }

  async function init() {
    const cfg = await api.getConfig();
    if (!cfg) throw new Error("配置为空");
    applyAppearance(cfg.appearance || {});
    renderItems(cfg.items || []);
    updateCounts(await api.getCounts());
    setupDrag();

    api.onCountsUpdated(updateCounts);
    api.onConfigUpdated((next) => {
      applyAppearance(next.appearance || {});
      renderItems(next.items || []);
      api.getCounts().then(updateCounts);
      api.hidePanel();
    });

    api.sidebarReady({ view: "sidebar", items: (cfg.items || []).length });
  }

  init().catch((e) => {
    api.rendererError({ view: "sidebar", message: String(e && e.stack ? e.stack : e) });
    itemsEl.textContent = "加载失败";
  });
})();
