// panel.js — 查询结果玻璃面板：列表渲染、URL 解析、点击跳转。
(() => {
  const api = window.sidebarAPI;
  const iconEl = document.getElementById("panelIcon");
  const titleEl = document.getElementById("panelTitle");
  const metaEl = document.getElementById("panelMeta");
  const listEl = document.getElementById("panelList");
  const closeBtn = document.getElementById("closeBtn");

  if (!api) return;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[c]);
  }

  const linksOf = () => (window.urlResolve ? window.urlResolve : null);

  // 兼容旧行为：没有 links 时，按模板／列名／列名猜测三级回落
  function legacyUrl(row, cfg) {
    const u = linksOf();
    if (cfg && cfg.urlTemplate) return u ? u.resolveOne(row, { template: cfg.urlTemplate }).url : "";
    if (cfg && cfg.urlField && row && row[cfg.urlField]) return String(row[cfg.urlField]);
    if (row) {
      const key = Object.keys(row).find((k) => /url|link|href/i.test(k) && /^https?:\/\//i.test(String(row[k])));
      if (key) return String(row[key]);
    }
    return "";
  }

  function resolveRowLinks(row, cfg) {
    const u = linksOf();
    if (u && cfg && Array.isArray(cfg.links) && cfg.links.length) return u.resolveRow(row, cfg.links);
    const legacy = legacyUrl(row, cfg);
    return { links: [{ label: "", url: legacy, ok: !!legacy, reason: legacy ? "" : "该行没有可用链接" }], first: legacy, total: 1, usable: legacy ? 1 : 0 };
  }

  function rowTitle(row, cfg) {
    const key = cfg && cfg.titleField ? cfg.titleField : "title";
    if (row && row[key] != null) return String(row[key]);
    if (!row) return "";
    const fallback = Object.keys(row).find((k) => /title|name|subject|content|label/i.test(k));
    return fallback ? String(row[fallback]) : Object.values(row).slice(0, 2).join(" · ");
  }

  function rowMeta(row, cfg) {
    const fields = (cfg && cfg.detailFields) || [];
    if (!fields.length) return Object.keys(row).slice(0, 3).map((k) => `${k}: ${row[k]}`).join("  ·  ");
    return fields.filter((k) => row[k] != null).map((k) => `${k}: ${row[k]}`).join("  ·  ");
  }

  function render(data) {
    const cfg = data.config || {};
    const rows = Array.isArray(data.rows) ? data.rows : [];
    const countInfo = (data.counts || {})[data.itemId];
    iconEl.innerHTML = lucideSvg(data.icon || "circle", 19, data.color || "#ffffff");
    titleEl.textContent = data.label || "查询列表";
    metaEl.textContent = data.error
      ? "查询失败"
      : `${rows.length} 条记录${countInfo && countInfo.count != null ? ` · 当前计数 ${countInfo.count}` : ""}`;
    listEl.innerHTML = "";

    if (data.error) {
      const box = document.createElement("div");
      box.className = "error-box";
      box.textContent = data.error;
      listEl.appendChild(box);
      return;
    }
    if (!rows.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "没有待处理记录";
      listEl.appendChild(empty);
      return;
    }

    rows.forEach((row) => {
      const res = resolveRowLinks(row, cfg);
      const el = document.createElement("div");
      el.className = "row" + (res.first ? "" : " row-off");
      const tail = res.total > 1
        ? '<div class="row-jumps">' + res.links.map((l, i) =>
            `<button type="button" class="row-jump${l.ok ? "" : " is-off"}" data-i="${i}" title="${esc(l.ok ? l.url : (l.reason || "不可用"))}">${esc(l.label || `链接 ${i + 1}`)}</button>`
          ).join("") + "</div>"
        : '<div class="row-arrow">' + lucideSvg(res.first ? "external-link" : "circle", 15, "currentColor") + "</div>";
      el.innerHTML =
        '<div class="row-main">' +
          `<div class="row-title">${esc(rowTitle(row, cfg))}</div>` +
          `<div class="row-meta">${esc(rowMeta(row, cfg))}</div>` +
        "</div>" + tail;

      el.addEventListener("click", (ev) => {
        const btn = ev.target.closest && ev.target.closest(".row-jump");
        if (btn) {
          const l = res.links[Number(btn.dataset.i)];
          if (!l || !l.ok) return;
          api.openUrl(l.url);
          api.hidePanel();
          return;
        }
        if (!res.first) return;
        api.openUrl(res.first);
        api.hidePanel();
      });
      listEl.appendChild(el);
    });
  }

  closeBtn.innerHTML = lucideSvg("x", 15, "currentColor");
  closeBtn.addEventListener("click", () => api.hidePanel());
  api.onPanelData(render);
  api.panelReady();
})();
