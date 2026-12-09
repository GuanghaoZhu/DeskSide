// config.js — 配置中心表单：连接、轮询、外观、图标查询项的增删改与保存。
(() => {
  const api = window.sidebarAPI;
  if (!api) return;

  const $ = (id) => document.getElementById(id);
  const statusEl = $("cfgStatus");
  const itemsEl = $("itemsContainer");
  const iconNames = Object.keys(LUCIDE_ICONS);

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[c]);
  }
  function setStatus(text, kind) {
    statusEl.textContent = text || "";
    statusEl.className = "cfg-status" + (kind ? " " + kind : "");
  }
  function num(id, fallback) {
    const n = Number($(id).value);
    return Number.isFinite(n) ? n : fallback;
  }

  // ---------- 表单读写 ----------
  function fillForm(cfg) {
    if (!cfg) return;
    const d = cfg.database || {}, p = cfg.polling || {}, a = cfg.appearance || {};
    $("dbHost").value = d.host || "";
    $("dbPort").value = d.port || 3306;
    $("dbUser").value = d.user || "";
    $("dbPassword").value = d.password || "";
    $("dbDatabase").value = d.database || "";
    $("dbCharset").value = d.charset || "utf8mb4";
    $("dbTimeout").value = d.connectTimeout || 10000;

    $("pollInterval").value = p.intervalMs || 30000;
    $("pollTimeout").value = p.queryTimeoutMs || 10000;

    $("appPosition").value = a.position || "right";
    $("appWidth").value = a.width || 72;
    $("appItemSize").value = a.itemSize || 48;
    $("appGap").value = a.gap || 14;
    $("appPadding").value = a.padding || 12;
    $("appPanelWidth").value = a.panelWidth || 440;
    $("appPanelHeight").value = a.panelMaxHeight || 560;
    $("appBlur").value = a.blur == null ? 20 : a.blur;
    $("appOpacity").value = a.opacity == null ? 0.55 : a.opacity;
    $("appTint").value = a.tint || "rgba(255, 255, 255, 0.12)";
    $("appBorder").value = a.borderColor || "rgba(255, 255, 255, 0.30)";
    $("appBadge").value = /^#[0-9a-f]{6}$/i.test(a.badgeColor || "") ? a.badgeColor : "#ff3b30";
    $("appBadgeText").value = a.badgeColor || "#ff3b30";

    renderItems(cfg.items || []);
    setStatus(`已载入 ${(cfg.items || []).length} 个图标配置`, null);
  }

  function collectForm() {
    return {
      version: 1,
      database: {
        host: $("dbHost").value.trim(),
        port: num("dbPort", 3306),
        user: $("dbUser").value.trim(),
        password: $("dbPassword").value,
        database: $("dbDatabase").value.trim(),
        charset: $("dbCharset").value.trim() || "utf8mb4",
        connectTimeout: num("dbTimeout", 10000)
      },
      polling: {
        intervalMs: num("pollInterval", 30000),
        queryTimeoutMs: num("pollTimeout", 10000)
      },
      appearance: {
        position: $("appPosition").value,
        width: num("appWidth", 72),
        itemSize: num("appItemSize", 48),
        gap: num("appGap", 14),
        padding: num("appPadding", 12),
        blur: num("appBlur", 20),
        opacity: num("appOpacity", 0.55),
        tint: $("appTint").value.trim() || "rgba(255, 255, 255, 0.12)",
        borderColor: $("appBorder").value.trim() || "rgba(255, 255, 255, 0.30)",
        badgeColor: $("appBadgeText").value.trim() || "#ff3b30",
        panelWidth: num("appPanelWidth", 440),
        panelMaxHeight: num("appPanelHeight", 560)
      },
      items: [...itemsEl.querySelectorAll(".item-card")].map((card) => ({
        id: card.querySelector(".f-id").value.trim(),
        label: card.querySelector(".f-label").value.trim(),
        icon: card.querySelector(".f-icon").value,
        color: card.querySelector(".f-color").value,
        countSql: card.querySelector(".f-countSql").value.trim(),
        sql: card.querySelector(".f-sql").value.trim(),
        urlTemplate: card.querySelector(".f-urlTemplate").value.trim(),
        urlField: card.querySelector(".f-urlField").value.trim(),
        titleField: card.querySelector(".f-titleField").value.trim() || "title",
        detailFields: card.querySelector(".f-detailFields").value
          .split(/[,，]/).map((s) => s.trim()).filter(Boolean)
      }))
    };
  }

  // ---------- 图标项 ----------
  function iconOptions(selected) {
    return iconNames.map((n) =>
      `<option value="${esc(n)}"${n === selected ? " selected" : ""}>${esc(n)}</option>`
    ).join("");
  }

  function makeItemCard(item) {
    const card = document.createElement("div");
    card.className = "item-card";
    card.innerHTML = `
      <div class="item-top">
        <div class="item-icon-preview">${lucideSvg(item.icon || "circle", 18, item.color || "#7aa2ff")}</div>
        <label class="field small"><span>标识 id</span><input class="f-id" type="text" value="${esc(item.id || "")}" /></label>
        <label class="field"><span>名称</span><input class="f-label" type="text" value="${esc(item.label || "")}" /></label>
        <label class="field small"><span>图标</span><select class="f-icon">${iconOptions(item.icon || "circle")}</select></label>
        <label class="field small"><span>颜色</span><input class="f-color" type="color" value="${/^#[0-9a-f]{6}$/i.test(item.color || "") ? esc(item.color) : "#7aa2ff"}" /></label>
        <div class="item-actions">
          <button type="button" class="btn danger small f-remove" title="删除此项">删除</button>
        </div>
      </div>
      <div class="item-grid">
        <label class="field wide"><span>计数 SQL（留空则用列表行数）</span><textarea class="f-countSql" rows="2" placeholder="SELECT COUNT(*) AS total FROM ...">${esc(item.countSql || "")}</textarea></label>
        <label class="field wide"><span>列表 SQL（只读）</span><textarea class="f-sql" rows="3" placeholder="SELECT id, title, url FROM ... LIMIT 100">${esc(item.sql || "")}</textarea></label>
        <label class="field"><span>链接模板（支持 {列名}）</span><input class="f-urlTemplate" type="text" value="${esc(item.urlTemplate || "")}" placeholder="https://example.com/ticket/{id}" /></label>
        <label class="field"><span>链接列名（模板为空时使用）</span><input class="f-urlField" type="text" value="${esc(item.urlField || "")}" placeholder="url" /></label>
        <label class="field"><span>标题列名</span><input class="f-titleField" type="text" value="${esc(item.titleField || "title")}" placeholder="title" /></label>
        <label class="field"><span>详情列名（逗号分隔）</span><input class="f-detailFields" type="text" value="${esc((item.detailFields || []).join(", "))}" placeholder="id, created_at" /></label>
      </div>`;

    const refreshPreview = () => {
      card.querySelector(".item-icon-preview").innerHTML =
        lucideSvg(card.querySelector(".f-icon").value, 18, card.querySelector(".f-color").value);
    };
    card.querySelector(".f-icon").addEventListener("change", refreshPreview);
    card.querySelector(".f-color").addEventListener("input", refreshPreview);
    card.querySelector(".f-remove").addEventListener("click", () => {
      card.remove();
      setStatus("已删除一项，保存后生效", null);
    });
    return card;
  }

  function renderItems(items) {
    itemsEl.innerHTML = "";
    items.forEach((item) => itemsEl.appendChild(makeItemCard(item)));
  }

  // ---------- 交互 ----------
  function setupTabs() {
    $("cfgTabs").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-tab]");
      if (!btn) return;
      document.querySelectorAll("#cfgTabs button").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".cfg-section").forEach((s) =>
        s.classList.toggle("active", s.dataset.panel === btn.dataset.tab));
      $("cfgBody").scrollTop = 0;
    });
  }

  function setupDrag() {
    const zone = $("cfgDrag");
    let last = null;
    zone.addEventListener("mousedown", (e) => {
      if (e.target.closest("button")) return;
      last = { x: e.screenX, y: e.screenY };
    });
    window.addEventListener("mousemove", (e) => {
      if (!last) return;
      api.moveConfigBy(e.screenX - last.x, e.screenY - last.y);
      last = { x: e.screenX, y: e.screenY };
    });
    window.addEventListener("mouseup", () => { last = null; });
  }

  function setupFooter() {
    $("cfgClose").innerHTML = lucideSvg("x", 15, "currentColor");
    $("cfgClose").addEventListener("click", () => api.closeConfig());

    $("showPwd").addEventListener("click", () => {
      const input = $("dbPassword");
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      $("showPwd").textContent = show ? "隐藏" : "显示";
    });

    $("appBadge").addEventListener("input", () => { $("appBadgeText").value = $("appBadge").value; });
    $("appBadgeText").addEventListener("change", () => {
      const v = $("appBadgeText").value.trim();
      if (/^#[0-9a-f]{6}$/i.test(v)) $("appBadge").value = v;
    });

    $("addItem").addEventListener("click", () => {
      const card = makeItemCard({
        icon: "circle", color: "#7aa2ff", titleField: "title", detailFields: []
      });
      itemsEl.appendChild(card);
      card.querySelector(".f-id").focus();
      setStatus("已新增一项，保存后生效", null);
    });

    $("cfgReset").addEventListener("click", async () => {
      fillForm(await api.getEditableConfig());
      setStatus("已恢复到上次保存的配置", null);
    });

    $("cfgTest").addEventListener("click", async () => {
      setStatus("正在测试数据库连接…", null);
      $("cfgTest").disabled = true;
      try {
        const r = await api.testConnection(collectForm().database);
        setStatus(r.message, r.ok ? "success" : "error");
      } catch (e) {
        setStatus(`测试失败：${e && e.message ? e.message : e}`, "error");
      } finally {
        $("cfgTest").disabled = false;
      }
    });

    $("cfgSave").addEventListener("click", async () => {
      setStatus("正在校验并保存…", null);
      $("cfgSave").disabled = true;
      try {
        const r = await api.saveConfig(collectForm());
        if (r.ok) setStatus("已保存并生效，侧边栏已同步更新", "success");
        else setStatus("保存失败：" + r.errors.join("；"), "error");
      } catch (e) {
        setStatus("保存失败：" + String(e && e.message ? e.message : e), "error");
      } finally {
        $("cfgSave").disabled = false;
      }
    });
  }

  async function init() {
    setupTabs();
    setupDrag();
    setupFooter();
    fillForm(await api.getEditableConfig());
    api.onConfigForm(fillForm);
    api.configReady();
  }

  init().catch((e) => setStatus(`界面加载失败：${e && e.message ? e.message : e}`, "error"));
})();
