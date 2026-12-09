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

  function resolveUrl(row, cfg) {
    if (cfg && cfg.urlTemplate) {
      const url = String(cfg.urlTemplate).replace(/\{([^{}]+)\}/g, (_m, key) => {
        const v = row && row[key.trim()];
        return v == null ? "" : encodeURIComponent(String(v));
      });
      return url;
    }
    if (cfg && cfg.urlField && row && row[cfg.urlField]) return String(row[cfg.urlField]);
    if (row) {
      const key = Object.keys(row).find((k) => /url|link|href/i.test(k) && /^https?:\/\//i.test(String(row[k])));
      if (key) return String(row[key]);
    }
    return "";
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
      const url = resolveUrl(row, cfg);
      const el = document.createElement("div");
      el.className = "row";
      el.innerHTML =
        '<div class="row-main">' +
          `<div class="row-title">${esc(rowTitle(row, cfg))}</div>` +
          `<div class="row-meta">${esc(rowMeta(row, cfg))}</div>` +
        "</div>" +
        '<div class="row-arrow">' + lucideSvg(url ? "external-link" : "circle", 15, "currentColor") + "</div>";
      el.addEventListener("click", () => {
        if (!url) return;
        api.openUrl(url);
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
