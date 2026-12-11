// gate_check.js — G2 静态门禁：配置结构、只读 SQL、图标名、运行时 G1/G3 日志。
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const CONFIG = path.join(ROOT, "config", "sidebar.config.json");
const ICONS = path.join(ROOT, "src", "renderer", "icons.js");
const MAIN = path.join(ROOT, "src", "main.js");
const PRELOAD = path.join(ROOT, "src", "preload.js");
const SIDEBAR_JS = path.join(ROOT, "src", "renderer", "renderer.js");
const LOG = path.join(ROOT, ".gate.log");

const failures = [];
const warnings = [];
const passes = [];
const ok = (m) => passes.push(m);
const fail = (m) => failures.push(m);
const warn = (m) => warnings.push(m);

function loadIcons() {
  try {
    const ctx = {};
    vm.runInNewContext(fs.readFileSync(ICONS, "utf8") + "\nthis.names = Object.keys(LUCIDE_ICONS);", ctx);
    return new Set(ctx.names);
  } catch (e) {
    fail(`无法解析内置图标表：${e.message}`);
    return new Set();
  }
}

// 去掉字符串与注释后取每条语句首关键字，避免 update_time 这类列名误报
function firstKeywords(sql) {
  const cleaned = String(sql)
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
const READ_ONLY = new Set(["SELECT", "SHOW", "EXPLAIN", "DESC", "DESCRIBE", "WITH"]);

function checkSql(sql, where) {
  const keywords = firstKeywords(sql);
  if (!keywords.length) { fail(`${where} 不是有效 SQL`); return; }
  const bad = keywords.filter((k) => !READ_ONLY.has(k));
  if (bad.length) fail(`${where} 含非只读语句：${bad.join(", ")}（本工具只允许 SELECT 等只读查询）`);
  else ok(`${where} 只读查询校验通过（${keywords.join(" / ")}）`);
}

function main() {
  if (!fs.existsSync(CONFIG)) { fail(`缺少配置文件 ${CONFIG}`); return; }
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(CONFIG, "utf8")); }
  catch (e) { fail(`配置文件 JSON 解析失败：${e.message}`); return; }
  ok("配置文件 JSON 结构有效");

  const dbs = Array.isArray(cfg.databases) ? cfg.databases : [];
  if (!dbs.length) {
    if (cfg.database) warn("配置仍是 v1 单库结构（database 段），启动时会自动迁移为 databases 数组");
    else fail("databases 为空，至少需要一个数据库连接");
  } else {
    const dbIds = new Set();
    dbs.forEach((db, i) => {
      const where = `databases[${i}](${db && db.name ? db.name : "未命名"})`;
      if (!db || !db.id) { fail(`${where} 缺少 id`); return; }
      if (dbIds.has(String(db.id))) fail(`${where} id 重复`);
      dbIds.add(String(db.id));
      const type = db.type === "sqlite" ? "sqlite" : "mysql";
      if (type === "sqlite") {
        if (!db.file) fail(`${where} 未填写 SQLite 文件路径`);
        else ok(`${where} SQLite 文件已配置（只读打开）`);
      } else {
        const missing = ["host", "user", "database"].filter((k) => !db[k]);
        if (missing.length) fail(`${where} 缺少 ${missing.join("/")}`);
        else ok(`${where} MySQL 连接参数齐全`);
      }
      if (db.port && (!Number.isInteger(Number(db.port)) || Number(db.port) < 1 || Number(db.port) > 65535)) {
        fail(`${where} port 不是有效端口`);
      }
    });
  }
  const dbIdsForItems = new Set(dbs.map((d) => String(d && d.id)));

  const p = cfg.polling || {};
  if (p.intervalMs != null && Number(p.intervalMs) < 3000) warn("polling.intervalMs 小于 3000ms，会被主进程抬到 3000ms");
  if (p.queryTimeoutMs != null && Number(p.queryTimeoutMs) < 1000) warn("polling.queryTimeoutMs 过低，可能导致慢查询频繁超时");

  const a = cfg.appearance || {};
  if (a.position && !["left", "right"].includes(a.position)) fail("appearance.position 只能是 left 或 right");
  if (a.width && (Number(a.width) < 48 || Number(a.width) > 160)) warn("appearance.width 超出常见范围 48–160");
  if (a.blur != null && Number(a.blur) < 0) fail("appearance.blur 不能为负");

  const items = cfg.items;
  if (!Array.isArray(items) || !items.length) { fail("items 为空，侧边栏不会显示任何图标"); return; }
  ok(`items 共 ${items.length} 项`);

  const iconNames = loadIcons();
  const ids = new Set();
  items.forEach((it, i) => {
    const where = `items[${i}](${it && it.id ? it.id : "无 id"})`;
    if (!it || !it.id) { fail(`${where} 缺少 id`); return; }
    if (ids.has(String(it.id))) fail(`${where} id 重复`);
    ids.add(String(it.id));
    if (!it.sql) fail(`${where} 缺少 sql`);
    else checkSql(it.sql, `${where}.sql`);
    if (it.countSql) checkSql(it.countSql, `${where}.countSql`);
    if (dbIdsForItems.size) {
      if (!it.dbId) fail(`${where} 未指定 dbId，无法确定查询哪个数据库`);
      else if (!dbIdsForItems.has(String(it.dbId))) fail(`${where}.dbId "${it.dbId}" 未在 databases 中定义`);
      else ok(`${where} 绑定数据库 ${it.dbId}`);
    }
    if (!it.label) warn(`${where} 未设置 label，悬停提示会显示 id`);
    if (it.icon && !iconNames.has(String(it.icon))) fail(`${where}.icon "${it.icon}" 不在内置图标表中`);
    const links = Array.isArray(it.links) ? it.links : [];
    if (!links.length) warn(`${where} 未配置跳转链接，列表项将不可跳转`);
    links.forEach((l, li) => {
      const tpl = String((l && l.template) || "").trim();
      const col = String((l && l.column) || "").trim();
      if (!tpl && !col) fail(`${where}.links[${li}] 模板与列名同时为空`);
      if (tpl && !/\{[^{}]+\}/.test(tpl)) warn(`${where}.links[${li}] 模板没有 {列名} 占位符，每行会打开同一个链接`);
      if (tpl && !/^https?:\/\//i.test(tpl)) warn(`${where}.links[${li}] 模板不以 http(s):// 开头`);
    });
    if (links.length > 1) ok(`${where} 配置了 ${links.length} 个跳转`);
  });

  // 拖动链路静态检查：必须用主进程全局光标轮询，不能依赖 focusable:false 下的 mousemove
  try {
    const mainSrc = fs.readFileSync(MAIN, "utf8");
    const preloadSrc = fs.readFileSync(PRELOAD, "utf8");
    const sidebarSrc = fs.readFileSync(SIDEBAR_JS, "utf8");
    const hasPoll = /getCursorScreenPoint/.test(mainSrc) && /setInterval\(\(\)\s*=>/.test(mainSrc);
    const hasStart = /ipcMain\.on\("window:dragStart"/.test(mainSrc);
    const hasEnd = /ipcMain\.on\("window:dragEnd"/.test(mainSrc);
    const hasBridge = /dragStart:\s*\(\)\s*=>/.test(preloadSrc) && /dragEnd:\s*\(\)\s*=>/.test(preloadSrc);
    const rendererSignals = /api\.dragStart\(\)/.test(sidebarSrc) && /api\.dragEnd\(\)/.test(sidebarSrc);
    const noMouseMoveDelta = !/api\.moveBy\(e\.screenX/.test(sidebarSrc);
    if (hasPoll && hasStart && hasEnd && hasBridge && rendererSignals && noMouseMoveDelta) {
      ok("拖动链路：主进程全局光标轮询 + 开始/结束信号完整");
    } else {
      const missing = [];
      if (!hasPoll) missing.push("主进程光标轮询");
      if (!hasStart) missing.push("dragStart IPC");
      if (!hasEnd) missing.push("dragEnd IPC");
      if (!hasBridge) missing.push("preload 桥接");
      if (!rendererSignals) missing.push("渲染层信号");
      if (!noMouseMoveDelta) missing.push("仍在用渲染层 mousemove 位移（focusable:false 会失效）");
      fail(`拖动链路不完整：${missing.join("、")}`);
    }
  } catch (e) {
    fail(`拖动链路静态检查失败：${e.message}`);
  }

  // 多跳转检查：面板必须走统一的链接解析模块，且解析逻辑不在渲染层重复实现
  try {
    const panelSrc = fs.readFileSync(path.join(ROOT, "src", "renderer", "panel.js"), "utf8");
    const panelHtml = fs.readFileSync(path.join(ROOT, "src", "renderer", "panel.html"), "utf8");
    const resolver = fs.readFileSync(path.join(ROOT, "src", "url-resolve.js"), "utf8");
    const loads = /url-resolve\.js/.test(panelHtml);
    const uses = /resolveRow\(/.test(panelSrc) && /row-jump/.test(panelSrc);
    const multiVar = /PLACEHOLDER/.test(resolver) && /encodeURIComponent/.test(resolver);
    if (loads && uses && multiVar) {
      ok("多跳转：面板按行解析多个链接，模板变量统一编码");
    } else {
      const missing = [];
      if (!loads) missing.push("panel.html 未引入 url-resolve.js");
      if (!uses) missing.push("panel.js 未使用 resolveRow / 未渲染跳转按钮");
      if (!multiVar) missing.push("解析模块缺少多变量或编码处理");
      fail(`多跳转链路不完整：${missing.join("、")}`);
    }
  } catch (e) {
    fail(`多跳转静态检查失败：${e.message}`);
  }

  // 多屏定位检查：面板与布局必须跟随侧边栏所在屏，不能固定用主屏
  try {
    const mainSrc = fs.readFileSync(MAIN, "utf8");
    const sidebarFn = mainSrc.slice(
      mainSrc.indexOf("function showPanel("),
      mainSrc.indexOf("function hidePanel(")
    );
    const layoutFn = mainSrc.slice(
      mainSrc.indexOf("function applyLayout("),
      mainSrc.indexOf("// ---------- 侧边栏拖动")
    );
    const hasAnchorHelper = /function anchorDisplay\(\)/.test(mainSrc) && /getDisplayNearestPoint/.test(mainSrc);
    const panelFollows = /const d = anchorDisplay\(\);/.test(sidebarFn) && !/getPrimaryDisplay/.test(sidebarFn);
    const layoutFollows = /const d = anchorDisplay\(\);/.test(layoutFn) && !/getPrimaryDisplay/.test(layoutFn);
    if (hasAnchorHelper && panelFollows && layoutFollows) {
      ok("多屏定位：面板与布局跟随侧边栏所在显示器");
    } else {
      const missing = [];
      if (!hasAnchorHelper) missing.push("缺少 anchorDisplay 辅助函数");
      if (!panelFollows) missing.push("showPanel 未用所在屏");
      if (!layoutFollows) missing.push("applyLayout 未用所在屏");
      fail(`多屏定位不完整：${missing.join("、")}`);
    }
  } catch (e) {
    fail(`多屏定位静态检查失败：${e.message}`);
  }

  // 面板可交互性检查：面板必须可聚焦，否则 focusable:false 窗口 hide/show 后鼠标点击不再投递，按钮失效
  try {
    const mainSrc = fs.readFileSync(MAIN, "utf8");
    const createPanelFn = mainSrc.slice(
      mainSrc.indexOf("function createPanel("),
      mainSrc.indexOf("function showPanel(")
    );
    if (/focusable:\s*true/.test(createPanelFn)) {
      ok("列表面板 focusable:true，反复打开关闭后按钮可点击");
    } else {
      fail("列表面板 focusable:false 或非显式设置：hide/show 后点击可能失效");
    }
  } catch (e) {
    fail(`面板可交互性静态检查失败：${e.message}`);
  }

  // 侧边栏可交互性检查：侧边栏必须可聚焦（focusable:true）。focusable:false 的
  // 窗口无法接收真实鼠标点击，配置窗口关闭后焦点切换会让所有按钮/拖动失灵。
  // 同时必须用 showInactive() 显示，保证可聚焦但不主动抢焦点。
  try {
    const mainSrc = fs.readFileSync(MAIN, "utf8");
    const createSidebarFn = mainSrc.slice(
      mainSrc.indexOf("function createSidebar("),
      mainSrc.indexOf("function createPanel(")
    );
    const focusable = /focusable:\s*true/.test(createSidebarFn);
    const inactive = /win\.showInactive\(\)/.test(createSidebarFn);
    if (focusable && inactive) {
      ok("侧边栏 focusable:true + showInactive，可点击且不抢焦点");
    } else {
      const missing = [];
      if (!focusable) missing.push("focusable 非 true（点击会被吞）");
      if (!inactive) missing.push("未用 showInactive（会抢焦点）");
      fail(`侧边栏可交互性检查失败：${missing.join("；")}`);
    }
  } catch (e) {
    fail(`侧边栏可交互性静态检查失败：${e.message}`);
  }

  // 配置窗口焦点链检查：关闭必须 destroy（不能 hide），否则隐藏的 focusable
  // 窗口保留在前台焦点链中，关闭后所有侧边栏/面板点击被吞（"按钮失灵"）。
  try {
    const mainSrc = fs.readFileSync(MAIN, "utf8");
    const showFn = mainSrc.slice(
      mainSrc.indexOf("function showConfigWindow("),
      mainSrc.indexOf("function releaseConfigFocus(")
    );
    const closeFn = mainSrc.slice(
      mainSrc.indexOf("function releaseConfigFocus("),
      mainSrc.indexOf("// ---------- 持久化")
    );
    const destroyOnClose = /configWin\.close\(\)/.test(closeFn);
    const recreateOnOpen = /configWin\.isDestroyed\(\)[\s\S]*?createConfigWindow\(\)/.test(showFn);
    const noHideOnClose = !/configWin\.hide\(\)/.test(closeFn);
    if (destroyOnClose && recreateOnOpen && noHideOnClose) {
      ok("配置窗口关闭即销毁、打开即重建，隐藏窗口不残留前台焦点");
    } else {
      const missing = [];
      if (!destroyOnClose) missing.push("关闭未 destroy");
      if (!recreateOnOpen) missing.push("打开未重建");
      if (!noHideOnClose) missing.push("关闭仍用 hide（焦点残留）");
      fail(`配置窗口焦点链检查失败：${missing.join("；")}`);
    }
  } catch (e) {
    fail(`配置窗口焦点链静态检查失败：${e.message}`);
  }

  // 多库路由与 SQLite 支持检查：每个图标按 dbId 取连接，SQLite 必须只读打开
  try {
    const mainSrc = fs.readFileSync(MAIN, "utf8");
    const preloadSrc = fs.readFileSync(PRELOAD, "utf8");
    const dbSrc = fs.readFileSync(path.join(ROOT, "src", "database.js"), "utf8");
    const schemaSrc = fs.readFileSync(path.join(ROOT, "src", "config-schema.js"), "utf8");
    const cfgUi = fs.readFileSync(path.join(ROOT, "src", "renderer", "config.js"), "utf8");
    const missing = [];
    if (!/query\(item\.dbId,/.test(mainSrc) || !/query\(item\.dbId, item\.sql\)/.test(mainSrc)) {
      missing.push("轮询/列表查询未按 item.dbId 路由");
    }
    if (!/require\("node:sqlite"\)/.test(dbSrc) || !/readOnly:\s*true/.test(dbSrc)) {
      missing.push("SQLite 未用 node:sqlite 只读打开");
    }
    if (!/databases/.test(schemaSrc) || !/dbId/.test(schemaSrc)) {
      missing.push("配置 schema 未支持 databases/dbId");
    }
    if (!/value="sqlite"/.test(cfgUi) || !/f-dbId/.test(cfgUi)) {
      missing.push("配置中心缺少数据库类型选择或图标-数据库绑定");
    }
    if (!/pickSqliteFile/.test(preloadSrc) || !/db:pickFile/.test(mainSrc)) {
      missing.push("缺少 SQLite 文件选择通道");
    }
    if (!missing.length) ok("多库路由：图标按 dbId 分库查询，SQLite 只读打开，配置界面可切换类型");
    else fail(`多库支持不完整：${missing.join("；")}`);
  } catch (e) {
    fail(`多库支持静态检查失败：${e.message}`);
  }

  // 单元测试：schema 迁移/校验 + 连接层只读与多库隔离
  try {
    const { execFileSync } = require("child_process");
    const suites = [
      ["scripts/test_config_schema.js", "配置 schema 单测"],
      ["scripts/test_databases.js", "连接层单测"],
      ["scripts/test_url_resolve.js", "链接解析单测"]
    ];
    suites.forEach(([rel, label]) => {
      try {
        const out = execFileSync(process.execPath, [path.join(ROOT, rel)], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
        const line = out.trim().split("\n").pop();
        ok(`${label}通过：${line.replace(/^.*?：/, "")}`);
      } catch (e) {
        const detail = String(e.stderr || e.stdout || e.message).trim().split("\n").slice(-3).join(" / ");
        fail(`${label}单测失败：${detail}`);
      }
    });
  } catch (e) {
    fail(`单元测试执行失败：${e.message}`);
  }

  // 运行时门禁：只有应用跑过一次、.gate.log 存在才检查
  if (fs.existsSync(LOG)) {
    const log = fs.readFileSync(LOG, "utf8");
    const g1 = [...log.matchAll(/\[gate\] G1 (PASS|FAIL)/g)].pop();
    const g3 = [...log.matchAll(/\[gate\] G3 (PASS|FAIL)/g)].pop();
    if (!g1) warn("运行日志中没有 G1 记录，请先启动应用");
    else if (g1[1] === "PASS") ok("G1 renderer 握手 PASS");
    else fail("G1 renderer 握手 FAIL");
    const g1c = [...log.matchAll(/\[gate\] G1-CONFIG (PASS|FAIL)/g)].pop();
    if (!g1c) warn("运行日志中没有 G1-CONFIG 记录，请先启动应用");
    else if (g1c[1] === "PASS") ok("G1-CONFIG 配置中心就绪 PASS");
    else fail("G1-CONFIG 配置中心就绪 FAIL");
    if (!g3) warn("运行日志中没有 G3 记录，请先启动应用");
    else if (g3[1] === "PASS") ok("G3 窗口自检 PASS");
    else fail("G3 窗口自检 FAIL");
  } else {
    warn("尚无 .gate.log，G1/G3 需在应用启动后验证");
  }

  console.log("G2 静态门禁报告");
  console.log("----------------------------------------");
  passes.forEach((m) => console.log(`  PASS  ${m}`));
  warnings.forEach((m) => console.log(`  WARN  ${m}`));
  failures.forEach((m) => console.log(`  FAIL  ${m}`));
  console.log("----------------------------------------");
  console.log(`结果：${failures.length ? "FAIL" : "PASS"}（${passes.length} 通过 / ${warnings.length} 警告 / ${failures.length} 失败）`);
  process.exit(failures.length ? 1 : 0);
}

main();
