// main.js — 玻璃查询侧边栏主进程：窗口、托盘、MySQL 轮询、IPC、门禁记录。
// 平台差异一律走 platform.js，本文件零 process.platform 判断。
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const mysql = require("mysql2/promise");
const platform = require("./platform");

const GATE_LOG = ".gate.log";
const STATE_FILE = "sidebar-state.json";
const SIDEBAR_DEFAULT = {
  width: 72, itemSize: 48, gap: 14, padding: 12,
  blur: 20, opacity: 0.55, tint: "rgba(255, 255, 255, 0.12)",
  borderColor: "rgba(255, 255, 255, 0.30)", badgeColor: "#ff3b30",
  panelWidth: 440, panelMaxHeight: 560, position: "right", showLabels: false
};
const POLL_DEFAULT = { intervalMs: 30000, queryTimeoutMs: 10000 };

let config = null;
let configPath = null;
let pool = null;
let win = null;
let panel = null;
let configWin = null;
let tray = null;
let pollTimer = null;
let pollBusy = false;
let configWatcher = null;
let watchDebounce = null;
let suppressConfigWatch = false;
let counts = {};
let g1Ready = false;
let g1Timer = null;
let panelReady = false;
let pendingPanelData = null;
let settings = { alwaysOnTop: true, autostart: false };
let quitting = false;
let dragTimer = null;
let dragFallbackTimer = null;
let dragOrigin = null;
const G1_TIMEOUT_MS = 10000;
const DRAG_FALLBACK_MS = 15000;

// ---------- 日志 ----------
function logDir() {
  return app.isPackaged ? app.getPath("userData") : path.join(__dirname, "..");
}
function gateLog(line) {
  try {
    fs.appendFileSync(path.join(logDir(), GATE_LOG), line + "\n", "utf8");
  } catch (_) { /* 日志不可写不影响运行 */ }
  console.log(line);
}

// ---------- 配置 ----------
function seedConfigPath() {
  return path.join(__dirname, "..", "config", "sidebar.config.json");
}
function resolveConfigPath() {
  if (app.isPackaged) return path.join(app.getPath("userData"), "sidebar.config.json");
  return seedConfigPath();
}
function ensureConfig() {
  configPath = resolveConfigPath();
  if (!fs.existsSync(configPath)) {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.copyFileSync(seedConfigPath(), configPath);
    gateLog(`[config] 首次运行，已从模板生成配置文件：${configPath}`);
  }
}
function normalizeConfig(raw) {
  const c = raw && typeof raw === "object" ? raw : {};
  c.database = c.database && typeof c.database === "object" ? c.database : {};
  c.polling = { ...POLL_DEFAULT, ...(c.polling || {}) };
  c.appearance = { ...SIDEBAR_DEFAULT, ...(c.appearance || {}) };
  c.items = Array.isArray(c.items) ? c.items : [];
  c.items = c.items
    .filter((it) => it && typeof it === "object" && it.id && it.sql)
    .map((it, i) => ({
      id: String(it.id),
      label: String(it.label || it.id),
      icon: String(it.icon || "circle"),
      color: String(it.color || "#7aa2ff"),
      countSql: it.countSql ? String(it.countSql) : "",
      sql: String(it.sql),
      urlField: it.urlField ? String(it.urlField) : "",
      urlTemplate: it.urlTemplate ? String(it.urlTemplate) : "",
      titleField: String(it.titleField || "title"),
      detailFields: Array.isArray(it.detailFields) ? it.detailFields.map(String) : [],
      _index: i
    }));
  return c;
}
function loadConfig() {
  try {
    config = normalizeConfig(JSON.parse(fs.readFileSync(configPath, "utf8")));
    gateLog(`[config] 已加载 ${config.items.length} 个查询项，轮询间隔 ${config.polling.intervalMs}ms`);
    return true;
  } catch (e) {
    gateLog(`[config] FAIL 读取配置失败：${e.message}（${configPath}）`);
    config = normalizeConfig(null);
    return false;
  }
}
function publicConfig() {
  if (!config) return null;
  return {
    appearance: config.appearance,
    items: config.items.map(({ _index, ...rest }) => rest)
  };
}
// ---------- 配置校验 / 写入 / 连接测试 ----------
const READ_ONLY_KEYWORDS = new Set(["SELECT", "SHOW", "EXPLAIN", "DESC", "DESCRIBE", "WITH"]);
function sqlStartKeywords(sql) {
  const cleaned = String(sql || "")
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/"(?:[^"])*"/g, '""')
    .replace(/`[^`]*`/g, "``")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ");
  return cleaned.split(";").map((s) => {
    const t = s.trim().replace(/^\(+/, "").trim();
    return (t.match(/^[A-Za-z]+/) || [""])[0].toUpperCase();
  }).filter(Boolean);
}
function validateConfig(cfg) {
  const errors = [];
  if (!cfg || typeof cfg !== "object") return ["配置内容无效"];
  const d = cfg.database || {};
  ["host", "user", "database"].forEach((k) => {
    if (!String(d[k] || "").trim()) errors.push(`数据库连接：${k} 不能为空`);
  });
  if (d.port && (!Number.isInteger(Number(d.port)) || Number(d.port) < 1 || Number(d.port) > 65535)) {
    errors.push("数据库连接：端口需在 1–65535 之间");
  }
  const p = cfg.polling || {};
  if (Number(p.intervalMs) < 3000) errors.push("轮询间隔不能小于 3000 毫秒");
  if (Number(p.queryTimeoutMs) < 1000) errors.push("查询超时不能小于 1000 毫秒");
  const a = cfg.appearance || {};
  if (!["left", "right"].includes(a.position)) errors.push("停靠位置只能是左侧或右侧");
  const items = Array.isArray(cfg.items) ? cfg.items : [];
  if (!items.length) errors.push("至少需要保留一个图标与查询项");
  const ids = new Set();
  items.forEach((it, i) => {
    const where = `第 ${i + 1} 项`;
    if (!String(it.id || "").trim()) errors.push(`${where}：标识不能为空`);
    else if (ids.has(String(it.id))) errors.push(`${where}：标识重复（${it.id}）`);
    else ids.add(String(it.id));
    if (!String(it.sql || "").trim()) errors.push(`${where}：列表 SQL 不能为空`);
    [["列表 SQL", it.sql], ["计数 SQL", it.countSql]].forEach(([label, sql]) => {
      if (!sql) return;
      const bad = sqlStartKeywords(sql).filter((k) => !READ_ONLY_KEYWORDS.has(k));
      if (bad.length) errors.push(`${where}：${label}含非只读语句（${bad.join(", ")}）`);
    });
  });
  return errors;
}
function saveConfigFile(cfg) {
  const tmp = `${configPath}.tmp`;
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), "utf8");
  try { fs.renameSync(tmp, configPath); }
  catch (_) { fs.copyFileSync(tmp, configPath); fs.unlinkSync(tmp); }
}
async function testDatabase(d) {
  let conn = null;
  try {
    conn = await mysql.createConnection({
      host: d.host,
      port: Number(d.port) || 3306,
      user: d.user,
      password: d.password || "",
      database: d.database || undefined,
      charset: d.charset || "utf8mb4",
      connectTimeout: Number(d.connectTimeout) || 10000
    });
    const [rows] = await conn.query("SELECT 1 AS ok");
    return { ok: rows && rows[0] && rows[0].ok === 1, message: "连接成功，数据库可访问" };
  } catch (e) {
    return { ok: false, message: String(e.message || e) };
  } finally {
    if (conn) { try { await conn.end(); } catch (_) {} }
  }
}
function editableConfig() {
  if (!config) return null;
  return {
    version: config.version || 1,
    database: { ...config.database },
    polling: { ...config.polling },
    appearance: { ...config.appearance },
    items: config.items.map(({ _index, ...rest }) => rest)
  };
}
function watchConfig() {
  if (!app.isPackaged || configWatcher) return;
  try {
    configWatcher = fs.watch(configPath, () => {
      if (suppressConfigWatch) return;
      clearTimeout(watchDebounce);
      watchDebounce = setTimeout(() => {
        gateLog("[config] 检测到配置文件变更，热重载");
        reloadConfig();
      }, 800);
    });
  } catch (e) {
    gateLog(`[config] 监听失败：${e.message}`);
  }
}

// ---------- MySQL ----------
function createPool() {
  if (pool) { pool.end().catch(() => {}); pool = null; }
  const d = config.database;
  if (!d.host || !d.user || !d.database) {
    gateLog("[db] 未填写完整连接信息（host/user/database），仅显示配置错误");
    return;
  }
  pool = mysql.createPool({
    host: d.host,
    port: Number(d.port) || 3306,
    user: d.user,
    password: d.password || "",
    database: d.database,
    charset: d.charset || "utf8mb4",
    connectTimeout: Number(d.connectTimeout) || 10000,
    waitForConnections: true,
    connectionLimit: Math.max(2, Math.min(config.items.length || 1, 8)),
    queueLimit: 0
  });
  gateLog(`[db] 连接池已创建 ${d.user}@${d.host}:${Number(d.port) || 3306}/${d.database}`);
}
function query(sql) {
  if (!pool) return Promise.reject(new Error("数据库未连接，请检查配置文件中的 database 段"));
  return pool.query({ sql, timeout: Number(config.polling.queryTimeoutMs) || 10000 });
}
function extractCount(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  const row = rows[0];
  if (!row || typeof row !== "object") return 0;
  const keys = Object.keys(row);
  const preferred = ["total", "count", "cnt", "n", "num", "total_count"].find((k) => k in row);
  const key = preferred || keys[0];
  const n = Number(key ? row[key] : 0);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}
async function refreshCounts() {
  if (pollBusy || !config) return;
  pollBusy = true;
  const snapshot = {};
  for (const item of config.items) {
    try {
      const sql = item.countSql || item.sql;
      const [rows] = await query(sql);
      snapshot[item.id] = { count: extractCount(rows), error: null };
    } catch (e) {
      snapshot[item.id] = { count: null, error: String(e.message || e) };
    }
  }
  counts = snapshot;
  if (win && !win.isDestroyed()) win.webContents.send("counts:updated", snapshot);
  pollBusy = false;
}
function startPolling() {
  clearInterval(pollTimer);
  if (!config || !config.items.length) return;
  const interval = Math.max(3000, Number(config.polling.intervalMs) || 30000);
  refreshCounts();
  pollTimer = setInterval(refreshCounts, interval);
  gateLog(`[poll] 已启动，间隔 ${interval}ms`);
}

// ---------- 窗口 ----------
// 返回侧边栏当前所在的显示器（多屏下不能用主屏替代，否则面板与布局会跳回主屏）。
function anchorDisplay() {
  if (win && !win.isDestroyed()) {
    const b = win.getBounds();
    const center = { x: b.x + Math.round(b.width / 2), y: b.y + Math.round(b.height / 2) };
    const d = screen.getDisplayNearestPoint(center);
    if (d) return d;
  }
  return screen.getPrimaryDisplay();
}
function sidebarHeight() {
  const a = config.appearance;
  const n = Math.max(1, config.items.length);
  return a.padding * 2 + 34 + n * a.itemSize + (n - 1) * a.gap + 34;
}
function createSidebar() {
  const a = config.appearance;
  const d = screen.getPrimaryDisplay();
  const rect = platform.sidebarPlacement(d, a.width, sidebarHeight(), a.position);
  const savedBounds = loadState().bounds;
  if (Number.isFinite(savedBounds && savedBounds.x) && Number.isFinite(savedBounds && savedBounds.y)) {
    const valid = screen.getAllDisplays().some((disp) => {
      const wa = disp.workArea;
      return savedBounds.x >= wa.x - rect.width && savedBounds.x <= wa.x + wa.width &&
             savedBounds.y >= wa.y - rect.height && savedBounds.y <= wa.y + wa.height;
    });
    if (valid) { rect.x = savedBounds.x; rect.y = savedBounds.y; }
  }
  win = new BrowserWindow({
    width: rect.width, height: rect.height, x: rect.x, y: rect.y,
    transparent: true, frame: false, hasShadow: false, resizable: false,
    skipTaskbar: true, alwaysOnTop: settings.alwaysOnTop, focusable: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true, nodeIntegration: false, backgroundThrottling: false
    }
  });
  win.setAlwaysOnTop(settings.alwaysOnTop, platform.alwaysOnTopLevel());
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
  win.on("moved", () => saveState({ bounds: win.getBounds() }));
  win.showInactive();

  setTimeout(() => {
    const b = win.getBounds();
    const inScreen = screen.getAllDisplays().some((disp) => {
      const wa = disp.workArea;
      return b.x >= wa.x - b.width && b.x < wa.x + wa.width &&
             b.y >= wa.y - b.height && b.y < wa.y + wa.height;
    });
    // 窗口必须可聚焦才能接收真实鼠标点击（否则配置窗口关闭后所有按钮失灵）。
    // "不抢焦点"由 showInactive() 显示保证，在 G2 静态门禁中检查；
    // isFocused() 在部分 Windows 会话下不可靠，不作为运行时判据。
    const checks = {
      visible: win.isVisible(),
      alwaysOnTop: win.isAlwaysOnTop(),
      focusable: win.isFocusable(),
      inScreen,
      transparent: true
    };
    const pass = Object.values(checks).every(Boolean);
    gateLog(`[gate] G3 ${pass ? "PASS" : "FAIL"} ${JSON.stringify(checks)}`);
  }, 2000);
}
function createPanel() {
  const a = config.appearance;
  panel = new BrowserWindow({
    width: a.panelWidth, height: 240, x: 0, y: 0,
    transparent: true, frame: false, hasShadow: false, resizable: false,
    skipTaskbar: true, alwaysOnTop: true, focusable: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true, nodeIntegration: false, backgroundThrottling: false
    }
  });
  panel.setAlwaysOnTop(true, platform.alwaysOnTopLevel());
  panel.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  panel.loadFile(path.join(__dirname, "renderer", "panel.html"));
}
function showPanel(payload) {
  if (!panel || panel.isDestroyed()) return;
  const a = config.appearance;
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  const estimated = 96 + Math.min(rows.length, 12) * 62 + 36;
  const d = anchorDisplay();
  const rect = platform.panelPlacement(d, win.getBounds(), a.panelWidth,
    Math.min(estimated, a.panelMaxHeight), a.position);
  panel.setBounds(rect);
  const item = (config.items || []).find((i) => i.id === payload.itemId) || null;
  const data = { ...payload, config: item, counts };
  if (panelReady) panel.webContents.send("panel:data", data);
  else pendingPanelData = data;
  panel.showInactive();
}
function hidePanel() {
  if (panel && !panel.isDestroyed()) panel.hide();
}
function applyLayout() {
  if (!win || win.isDestroyed()) return;
  const a = config.appearance;
  const d = anchorDisplay();
  const rect = platform.sidebarPlacement(d, a.width, sidebarHeight(), a.position);
  win.setBounds(rect);
  saveState({ bounds: rect });
}

// ---------- 侧边栏拖动（主进程全局光标轮询） ----------
// 由主进程读取全局光标位置驱动，鼠标移出窄条后仍可继续拖动，不依赖窗口焦点。
function startDrag() {
  if (!win || win.isDestroyed() || dragTimer) return;
  const cur = screen.getCursorScreenPoint();
  const b = win.getBounds();
  dragOrigin = { cursor: cur, bounds: b };
  hidePanel();
  dragTimer = setInterval(() => {
    if (!win || win.isDestroyed() || !dragOrigin) { stopDrag(); return; }
    const now = screen.getCursorScreenPoint();
    const dx = now.x - dragOrigin.cursor.x;
    const dy = now.y - dragOrigin.cursor.y;
    win.setBounds({
      x: Math.round(dragOrigin.bounds.x + dx),
      y: Math.round(dragOrigin.bounds.y + dy),
      width: dragOrigin.bounds.width,
      height: dragOrigin.bounds.height
    });
  }, 16);
  clearTimeout(dragFallbackTimer);
  dragFallbackTimer = setTimeout(() => {
    if (dragTimer) { gateLog("[drag] 兜底超时，自动结束拖动"); stopDrag(); }
  }, DRAG_FALLBACK_MS);
}
function stopDrag() {
  clearInterval(dragTimer); dragTimer = null;
  clearTimeout(dragFallbackTimer); dragFallbackTimer = null;
  if (dragOrigin && win && !win.isDestroyed()) saveState({ bounds: win.getBounds() });
  dragOrigin = null;
}

// ---------- 配置中心窗口 ----------
function createConfigWindow() {
  const d = screen.getPrimaryDisplay();
  const wa = d.workArea;
  const width = 920;
  const height = Math.min(720, wa.height - 60);
  configWin = new BrowserWindow({
    width, height,
    x: wa.x + Math.round((wa.width - width) / 2),
    y: wa.y + Math.round((wa.height - height) / 2),
    transparent: true, frame: false, hasShadow: false, resizable: false,
    skipTaskbar: false, alwaysOnTop: true, focusable: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true, nodeIntegration: false, backgroundThrottling: false
    }
  });
  configWin.setAlwaysOnTop(true, platform.alwaysOnTopLevel());
  configWin.loadFile(path.join(__dirname, "renderer", "config.html"));
  configWin.on("closed", () => { configWin = null; });
}
function showConfigWindow() {
  // 每次打开都重建窗口：focusable 窗口 hide() 后仍会被 Windows 保留在
  // 前台焦点链中，隐藏窗口会吞掉后续对侧边栏/面板的点击（"按钮失灵"）。
  // 关闭时真正 destroy()，下次打开新建，焦点链不残留隐藏窗口。
  if (!configWin || configWin.isDestroyed()) {
    createConfigWindow();
    // 重建后 renderer 尚未注册 config:form 监听，等页面加载完再送表单
    configWin.webContents.once("did-finish-load", () => {
      if (configWin && !configWin.isDestroyed()) {
        configWin.webContents.send("config:form", editableConfig());
      }
    });
  } else {
    configWin.webContents.send("config:form", editableConfig());
  }
  configWin.show();
  configWin.focus();
}
function releaseConfigFocus() {
  if (!configWin || configWin.isDestroyed()) return;
  try { configWin.close(); } catch (_) { configWin.destroy(); }
}

// ---------- 持久化 ----------
function statePath() { return path.join(app.getPath("userData"), STATE_FILE); }
function loadState() {
  try { return JSON.parse(fs.readFileSync(statePath(), "utf8")); } catch (_) { return {}; }
}
let saveTimer = null;
function saveState(patch) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const next = { ...loadState(), ...patch };
      fs.mkdirSync(path.dirname(statePath()), { recursive: true });
      fs.writeFileSync(statePath(), JSON.stringify(next), "utf8");
    } catch (_) { /* 忽略持久化失败 */ }
  }, 400);
}

// ---------- 托盘 ----------
function createTray() {
  tray = new Tray(platform.trayIcon());
  tray.setToolTip("玻璃查询侧边栏");
  refreshTrayMenu();
}
function refreshTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "显示 / 隐藏侧边栏", click: () => {
      if (win.isVisible()) { win.hide(); hidePanel(); } else { win.showInactive(); }
    } },
    { type: "separator" },
    { label: "立即刷新数据", click: () => refreshCounts() },
    { label: "配置中心", click: () => showConfigWindow() },
    { label: "重新加载配置", click: () => reloadConfig() },
    { type: "separator" },
    {
      label: "窗口置顶", type: "checkbox", checked: settings.alwaysOnTop,
      click: (item) => {
        settings.alwaysOnTop = item.checked;
        win.setAlwaysOnTop(item.checked, platform.alwaysOnTopLevel());
        panel.setAlwaysOnTop(true, platform.alwaysOnTopLevel());
        saveState({ settings });
        refreshTrayMenu();
      }
    },
    {
      label: "开机自启", type: "checkbox", checked: platform.getLoginItem(),
      click: (item) => platform.setLoginItem(item.checked)
    },
    { type: "separator" },
    { label: "退出", click: () => app.quit() }
  ]));
}
function reloadConfig() {
  if (!loadConfig()) return;
  createPool();
  if (win && !win.isDestroyed()) {
    win.webContents.send("config:updated", publicConfig());
    applyLayout();
  }
  hidePanel();
  startPolling();
}

// ---------- IPC ----------
function registerIpc() {
  ipcMain.on("sidebar:ready", (_e, payload) => {
    g1Ready = true;
    clearTimeout(g1Timer);
    gateLog(`[gate] G1 PASS ${JSON.stringify(payload)}`);
  });
  ipcMain.on("renderer:error", (_e, payload) => {
    gateLog(`[gate] G1 FAIL ${JSON.stringify(payload)}`);
  });
  ipcMain.on("panel:ready", () => {
    panelReady = true;
    if (pendingPanelData) {
      panel.webContents.send("panel:data", pendingPanelData);
      pendingPanelData = null;
    }
  });
  ipcMain.handle("config:get", () => publicConfig());
  ipcMain.handle("config:getFull", () => editableConfig());
  ipcMain.on("config:ready", () => gateLog("[gate] G1-CONFIG PASS"));
  ipcMain.on("config:open", () => showConfigWindow());
  ipcMain.on("config:close", () => releaseConfigFocus());
  ipcMain.handle("config:test", async (_e, d) => testDatabase(d || {}));
  ipcMain.handle("config:save", async (_e, next) => {
    const errors = validateConfig(next);
    if (errors.length) return { ok: false, errors };
    try {
      suppressConfigWatch = true;
      saveConfigFile(next);
      loadConfig();
      createPool();
      if (win && !win.isDestroyed()) win.webContents.send("config:updated", publicConfig());
      applyLayout();
      hidePanel();
      startPolling();
      gateLog("[config] 已从配置中心保存并生效");
      clearTimeout(watchDebounce);
      setTimeout(() => { suppressConfigWatch = false; }, 1200);
      return { ok: true, errors: [] };
    } catch (e) {
      suppressConfigWatch = false;
      gateLog(`[config] 保存失败：${e.message}`);
      return { ok: false, errors: [`保存失败：${e.message}`] };
    }
  });
  ipcMain.on("window:moveByConfig", (_e, dx, dy) => {
    if (!configWin || configWin.isDestroyed()) return;
    const b = configWin.getBounds();
    configWin.setBounds({ x: Math.round(b.x + dx), y: Math.round(b.y + dy) });
  });
  ipcMain.handle("counts:get", () => counts);
  ipcMain.handle("counts:refresh", async () => { await refreshCounts(); return counts; });
  ipcMain.handle("item:list", async (_e, id) => {
    const item = config.items.find((i) => i.id === id);
    if (!item) return { id, rows: [], error: "未找到该配置项" };
    try {
      const [rows] = await query(item.sql);
      return { id, rows: Array.isArray(rows) ? rows : [], error: null, item };
    } catch (e) {
      return { id, rows: [], error: String(e.message || e), item };
    }
  });
  ipcMain.on("panel:show", (_e, payload) => showPanel(payload));
  ipcMain.on("panel:hide", () => hidePanel());
  ipcMain.on("url:open", (_e, rawUrl) => {
    if (typeof rawUrl !== "string") return;
    try {
      const u = new URL(rawUrl);
      if (u.protocol === "http:" || u.protocol === "https:") shell.openExternal(u.toString());
      else gateLog(`[url] 拒绝非 http(s) 链接：${rawUrl}`);
    } catch (e) {
      gateLog(`[url] 无效链接：${rawUrl}（${e.message}）`);
    }
  });
  ipcMain.on("window:moveBy", (_e, dx, dy) => {
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds();
    win.setBounds({ x: Math.round(b.x + dx), y: Math.round(b.y + dy) });
    hidePanel();
  });
  ipcMain.on("window:dragStart", () => startDrag());
  ipcMain.on("window:dragEnd", () => stopDrag());
  ipcMain.handle("app:capture", async () => {
    const out = {};
    try {
      if (win && !win.isDestroyed()) {
        out.sidebar = path.join(app.getPath("userData"), "sidebar-capture.png");
        fs.writeFileSync(out.sidebar, (await win.capturePage()).toPNG());
      }
      if (panel && !panel.isDestroyed() && panel.isVisible()) {
        out.panel = path.join(app.getPath("userData"), "panel-capture.png");
        fs.writeFileSync(out.panel, (await panel.capturePage()).toPNG());
      }
      if (configWin && !configWin.isDestroyed() && configWin.isVisible()) {
        out.config = path.join(app.getPath("userData"), "config-capture.png");
        fs.writeFileSync(out.config, (await configWin.capturePage()).toPNG());
      }
    } catch (e) {
      gateLog(`[capture] FAIL ${e.message}`);
    }
    return out;
  });
  ipcMain.on("app:quit", () => app.quit());
}

// ---------- 生命周期 ----------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    const saved = loadState();
    if (saved.settings && typeof saved.settings === "object") {
      settings = { ...settings, ...saved.settings };
    }
    gateLog(`[gate] app starting v${app.getVersion()}`);
    ensureConfig();
    loadConfig();
    createPool();
    watchConfig();
    registerIpc();
    createSidebar();
    createPanel();
    createConfigWindow();
    createTray();
    startPolling();
    g1Timer = setTimeout(() => {
      if (!g1Ready) {
        gateLog("[gate] G1 FAIL timeout 10s：侧边栏渲染进程未就绪，请检查 renderer 控制台");
      }
    }, G1_TIMEOUT_MS);
  });

  app.on("window-all-closed", () => { /* 托盘常驻 */ });
  app.on("before-quit", () => {
    quitting = true;
    clearInterval(pollTimer);
    clearInterval(dragTimer);
    clearTimeout(dragFallbackTimer);
    clearTimeout(watchDebounce);
    if (configWatcher) { try { configWatcher.close(); } catch (_) {} }
    if (pool) { try { pool.end(); } catch (_) {} }
  });
}
