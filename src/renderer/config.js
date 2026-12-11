// config.js — 配置中心表单：多数据库连接（MySQL / SQLite）、轮询、外观、图标查询项的增删改与保存。
(() => {
  const api = window.sidebarAPI;
  if (!api) return;

  const $ = (id) => document.getElementById(id);
  const statusEl = $("cfgStatus");
  const dbEl = $("dbContainer");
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

  // ---------- 数据库卡片 ----------
  function dbCards() {
    return [...dbEl.querySelectorAll(".db-card")];
  }
  function dbIds() {
    return dbCards().map((c) => c.dataset.dbId);
  }
  function nextDbId() {
    const used = new Set(dbIds());
    let i = 1;
    while (used.has(`db${i}`)) i += 1;
    return `db${i}`;
  }

  function readDbCard(card) {
    const type = card.querySelector(".f-db-type").value === "sqlite" ? "sqlite" : "mysql";
    const base = {
      id: card.dataset.dbId,
      name: card.querySelector(".f-db-name").value.trim() || card.dataset.dbId,
      type,
      connectTimeout: Number(card.querySelector(".f-db-timeout").value) || 10000
    };
    if (type === "sqlite") {
      return { ...base, file: card.querySelector(".f-db-file").value.trim() };
    }
    return {
      ...base,
      host: card.querySelector(".f-db-host").value.trim(),
      port: Number(card.querySelector(".f-db-port").value) || 3306,
      user: card.querySelector(".f-db-user").value.trim(),
      password: card.querySelector(".f-db-password").value,
      database: card.querySelector(".f-db-database").value.trim(),
      charset: card.querySelector(".f-db-charset").value.trim() || "utf8mb4"
    };
  }

  function makeDbCard(db) {
    const type = db.type === "sqlite" ? "sqlite" : "mysql";
    const card = document.createElement("div");
    card.className = "db-card";
    card.dataset.dbId = db.id || nextDbId();
    card.innerHTML = `
      <div class="db-top">
        <label class="field"><span>名称</span><input class="f-db-name" type="text" value="${esc(db.name || "")}" placeholder="例如：生产库 / 本地报表" /></label>
        <label class="field small"><span>类型</span><select class="f-db-type">
          <option value="mysql"${type === "mysql" ? " selected" : ""}>MySQL</option>
          <option value="sqlite"${type === "sqlite" ? " selected" : ""}>SQLite</option>
        </select></label>
        <label class="field narrow"><span>连接超时（毫秒）</span><input class="f-db-timeout" type="number" min="1000" step="500" value="${Number(db.connectTimeout) || 10000}" /></label>
        <div class="item-actions">
          <button type="button" class="btn ghost small f-db-test">测试</button>
          <button type="button" class="btn danger small f-db-remove">删除</button>
        </div>
      </div>
      <div class="db-fields" data-type="mysql"${type === "mysql" ? "" : " hidden"}>
        <div class="cfg-grid">
          <label class="field"><span>主机地址</span><input class="f-db-host" type="text" value="${esc(db.host || "")}" placeholder="127.0.0.1" /></label>
          <label class="field narrow"><span>端口</span><input class="f-db-port" type="number" min="1" max="65535" value="${Number(db.port) || 3306}" /></label>
          <label class="field"><span>用户名</span><input class="f-db-user" type="text" value="${esc(db.user || "")}" placeholder="root" /></label>
          <label class="field"><span>密码</span><span class="pwd-wrap"><input class="f-db-password" type="password" value="${esc(db.password || "")}" placeholder="留空表示无密码" /><button type="button" class="pwd-toggle">显示</button></span></label>
          <label class="field"><span>数据库名</span><input class="f-db-database" type="text" value="${esc(db.database || "")}" placeholder="workbench" /></label>
          <label class="field"><span>字符集</span><input class="f-db-charset" type="text" value="${esc(db.charset || "utf8mb4")}" placeholder="utf8mb4" /></label>
        </div>
      </div>
      <div class="db-fields" data-type="sqlite"${type === "sqlite" ? "" : " hidden"}>
        <div class="cfg-grid">
          <label class="field wide"><span>SQLite 文件路径</span><span class="file-wrap"><input class="f-db-file" type="text" value="${esc(db.file || "")}" placeholder="C:\\data\\report.db" /><button type="button" class="btn ghost small f-db-pick">选择文件</button></span></label>
        </div>
        <p class="cfg-note">以只读方式打开，自动拒绝任何写操作；相对路径按配置文件所在目录解析。</p>
      </div>`;

    const typeSelect = card.querySelector(".f-db-type");
    const toggleType = () => {
      const t = typeSelect.value === "sqlite" ? "sqlite" : "mysql";
      card.querySelectorAll(".db-fields").forEach((el) => {
        el.hidden = el.dataset.type !== t;
      });
    };
    typeSelect.addEventListener("change", toggleType);

    card.querySelector(".f-db-name").addEventListener("input", syncDbOptions);

    const pwd = card.querySelector(".f-db-password");
    card.querySelector(".pwd-toggle").addEventListener("click", (e) => {
      const show = pwd.type === "password";
      pwd.type = show ? "text" : "password";
      e.target.textContent = show ? "隐藏" : "显示";
    });

    card.querySelector(".f-db-pick").addEventListener("click", async () => {
      try {
        const file = await api.pickSqliteFile();
        if (file) card.querySelector(".f-db-file").value = file;
      } catch (e) {
        setStatus(`选择文件失败：${e && e.message ? e.message : e}`, "error");
      }
    });

    card.querySelector(".f-db-test").addEventListener("click", async (e) => {
      const btn = e.target;
      const snapshot = readDbCard(card);
      setStatus(`正在测试「${snapshot.name}」…`, null);
      btn.disabled = true;
      try {
        const r = await api.testConnection(snapshot);
        setStatus(`${snapshot.name}：${r.message}`, r.ok ? "success" : "error");
      } catch (err) {
        setStatus(`测试失败：${err && err.message ? err.message : err}`, "error");
      } finally {
        btn.disabled = false;
      }
    });

    card.querySelector(".f-db-remove").addEventListener("click", () => {
      if (dbCards().length <= 1) {
        setStatus("至少保留一个数据库连接", "error");
        return;
      }
      card.remove();
      syncDbOptions();
      setStatus("已删除数据库，保存后生效", null);
    });

    toggleType();
    return card;
  }

  function renderDatabases(list) {
    dbEl.innerHTML = "";
    (list || []).forEach((db) => dbEl.appendChild(makeDbCard(db)));
  }

  // 图标项里的数据库下拉：选项随数据库卡片增删改名实时同步，尽量保留原选择
  function syncDbOptions() {
    const options = dbCards().map((c) => ({
      id: c.dataset.dbId,
      name: c.querySelector(".f-db-name").value.trim() || c.dataset.dbId
    }));
    itemsEl.querySelectorAll(".f-dbId").forEach((sel) => {
      const prev = sel.value;
      sel.innerHTML = options.length
        ? options.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join("")
        : `<option value="">（先添加数据库）</option>`;
      sel.value = options.some((o) => o.id === prev) ? prev : (options[0] ? options[0].id : "");
    });
  }

  // ---------- 表单读写 ----------
  function fillForm(cfg) {
    if (!cfg) return;
    const p = cfg.polling || {}, a = cfg.appearance || {};
    renderDatabases(cfg.databases || []);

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
    setStatus(`已载入 ${(cfg.items || []).length} 个图标、${(cfg.databases || []).length} 个数据库`, null);
  }

  function collectForm() {
    return {
      version: 2,
      databases: dbCards().map(readDbCard),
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
        dbId: card.querySelector(".f-dbId").value,
        countSql: card.querySelector(".f-countSql").value.trim(),
        sql: card.querySelector(".f-sql").value.trim(),
        links: [...card.querySelectorAll(".link-row")].map((rowEl) => ({
          label: rowEl.querySelector(".f-linkLabel").value.trim(),
          template: rowEl.querySelector(".f-linkTemplate").value.trim(),
          column: rowEl.querySelector(".f-linkColumn").value.trim()
        })).filter((l) => l.label || l.template || l.column),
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

  function makeLinkRow(link) {
    const l = link && typeof link === "object" ? link : {};
    const row = document.createElement("div");
    row.className = "link-row";
    row.innerHTML = `
      <input class="f-linkLabel" type="text" value="${esc(l.label || "")}" placeholder="按钮名（如 打开工单）" />
      <input class="f-linkTemplate" type="text" value="${esc(l.template || "")}" placeholder="链接模板 https://crm/ticket/{id}?type={type}" />
      <input class="f-linkColumn" type="text" value="${esc(l.column || "")}" placeholder="或链接列名 url" />
      <button type="button" class="btn danger small f-linkRemove" title="删除该跳转">删</button>`;
    row.querySelector(".f-linkRemove").addEventListener("click", () => {
      const list = row.parentElement;
      row.remove();
      if (list && !list.children.length) {
        const blank = makeLinkRow({});
        list.appendChild(blank);
      }
      setStatus("已删除一个跳转，保存后生效", null);
    });
    return row;
  }

  function makeItemCard(item) {
    const card = document.createElement("div");
    card.className = "item-card";
    card.dataset.dbIdWanted = item.dbId || "";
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
        <label class="field"><span>数据库</span><select class="f-dbId"></select></label>
        <label class="field wide"><span>计数 SQL（留空则用列表行数）</span><textarea class="f-countSql" rows="2" placeholder="SELECT COUNT(*) AS total FROM ...">${esc(item.countSql || "")}</textarea></label>
        <label class="field wide"><span>列表 SQL（只读）</span><textarea class="f-sql" rows="3" placeholder="SELECT id, title, url FROM ... LIMIT 100">${esc(item.sql || "")}</textarea></label>
        <div class="field wide links-field">
          <span>跳转链接（可加多个；模板支持任意多个 {列名} 变量，按结果列名填充）</span>
          <div class="link-list"></div>
          <button type="button" class="btn small f-addLink">添加跳转</button>
        </div>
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

    const linkList = card.querySelector(".link-list");
    const addLink = (link) => linkList.appendChild(makeLinkRow(link));
    (Array.isArray(item.links) ? item.links : []).forEach(addLink);
    if (!linkList.children.length) addLink({});
    card.querySelector(".f-addLink").addEventListener("click", () => {
      addLink({});
      setStatus("已添加一个跳转，填好模板或列名后保存", null);
    });
    return card;
  }

  function renderItems(items) {
    itemsEl.innerHTML = "";
    items.forEach((item) => itemsEl.appendChild(makeItemCard(item)));
    syncDbOptions();
    // 同步时无效值会落到首项，这里把原配置里有效的 dbId 还原
    [...itemsEl.querySelectorAll(".item-card")].forEach((card) => {
      const wanted = card.dataset.dbIdWanted;
      const sel = card.querySelector(".f-dbId");
      if (wanted && [...sel.options].some((o) => o.value === wanted)) sel.value = wanted;
    });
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

    $("appBadge").addEventListener("input", () => { $("appBadgeText").value = $("appBadge").value; });
    $("appBadgeText").addEventListener("change", () => {
      const v = $("appBadgeText").value.trim();
      if (/^#[0-9a-f]{6}$/i.test(v)) $("appBadge").value = v;
    });

    $("addDb").addEventListener("click", () => {
      const card = makeDbCard({ id: nextDbId(), name: "新数据库", type: "mysql" });
      dbEl.appendChild(card);
      syncDbOptions();
      card.querySelector(".f-db-name").focus();
      setStatus("已新增数据库，填写参数后保存", null);
    });

    $("addItem").addEventListener("click", () => {
      const firstDb = dbCards()[0];
      const card = makeItemCard({
        icon: "circle", color: "#7aa2ff", titleField: "title", detailFields: [],
        dbId: firstDb ? firstDb.dataset.dbId : ""
      });
      itemsEl.appendChild(card);
      syncDbOptions();
      card.querySelector(".f-id").focus();
      setStatus("已新增一项，保存后生效", null);
    });

    $("cfgReset").addEventListener("click", async () => {
      fillForm(await api.getEditableConfig());
      setStatus("已恢复到上次保存的配置", null);
    });

    $("cfgTest").addEventListener("click", async () => {
      const cards = dbCards();
      if (!cards.length) { setStatus("还没有数据库连接", "error"); return; }
      const snapshots = cards.map(readDbCard);
      setStatus(`正在测试 ${cards.length} 个数据库…`, null);
      $("cfgTest").disabled = true;
      try {
        const results = await Promise.all(snapshots.map((d) => api.testConnection(d)));
        const failed = results
          .map((r, i) => ({ r, name: snapshots[i].name }))
          .filter((x) => !x.r.ok);
        if (!failed.length) setStatus(`${results.length} 个数据库全部连接成功`, "success");
        else setStatus("连接失败：" + failed.map((x) => `${x.name}（${x.r.message}）`).join("；"), "error");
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
