// config-schema.js — 配置结构归一化与校验：v1 单库结构自动迁移为 v2 多库结构。
// 纯函数、无 Electron 依赖，可直接在 Node 下单测（scripts/test_config_schema.js）。
const SIDEBAR_DEFAULT = {
  width: 72, itemSize: 48, gap: 14, padding: 12,
  blur: 20, opacity: 0.55, tint: "rgba(255, 255, 255, 0.12)",
  borderColor: "rgba(255, 255, 255, 0.30)", badgeColor: "#ff3b30",
  panelWidth: 440, panelMaxHeight: 560, position: "right", showLabels: false
};
const POLL_DEFAULT = { intervalMs: 30000, queryTimeoutMs: 10000 };
const DB_TYPES = ["mysql", "sqlite"];
const READ_ONLY_KEYWORDS = new Set(["SELECT", "SHOW", "EXPLAIN", "DESC", "DESCRIBE", "WITH", "PRAGMA"]);

function text(v) { return String(v == null ? "" : v).trim(); }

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

function normalizeDatabase(raw, index, usedIds) {
  const d = raw && typeof raw === "object" ? raw : {};
  const baseId = text(d.id) || `db${index + 1}`;
  let id = baseId;
  let n = 1;
  while (usedIds.has(id)) id = `${baseId}_${n++}`;
  usedIds.add(id);

  const type = text(d.type).toLowerCase() === "sqlite" ? "sqlite" : "mysql";
  const common = {
    id,
    name: text(d.name) || (type === "sqlite" ? "SQLite 数据库" : "MySQL 数据库"),
    type,
    connectTimeout: Number(d.connectTimeout) > 0 ? Math.round(Number(d.connectTimeout)) : 10000
  };
  if (type === "sqlite") {
    return { ...common, file: text(d.file) };
  }
  return {
    ...common,
    host: text(d.host),
    port: Number(d.port) > 0 ? Math.round(Number(d.port)) : 3306,
    user: text(d.user),
    password: d.password == null ? "" : String(d.password),
    database: text(d.database),
    charset: text(d.charset) || "utf8mb4"
  };
}

// 每个图标可有多个跳转；每条跳转是「模板（可含多个 {列名} 变量）」或「整列 URL」二选一。
// 旧配置的 urlTemplate / urlField 在 normalizeLinks 里迁移为单条跳转，保持向后兼容。
function normalizeLinks(item) {
  const it = item && typeof item === "object" ? item : {};
  const source = Array.isArray(it.links) ? it.links : null;
  const raw = source || (it.urlTemplate || it.urlField
    ? [{ label: "", template: it.urlTemplate || "", column: it.urlField || "" }]
    : []);
  return raw
    .filter((l) => l && typeof l === "object")
    .map((l) => ({
      label: text(l.label),
      template: text(l.template),
      column: text(l.column)
    }))
    // 只丢全空行；只有名称或只有模板的半成品一律保留，交给 validateConfig 报错，
    // 避免用户填了一半保存后跳转被静默丢弃。
    .filter((l) => l.label || l.template || l.column);
}

// v1: { database: {...}, items: [{...}] }
// v2: { version: 2, databases: [{ id, name, type, ... }], items: [{ ..., dbId }] }
// v3: 在 v2 基础上把 items[].urlTemplate / urlField 改为 items[].links 数组
function normalizeConfig(raw) {
  const c = raw && typeof raw === "object" ? raw : {};
  let list = Array.isArray(c.databases) ? c.databases : null;
  if (!list) {
    const legacy = c.database;
    list = legacy && typeof legacy === "object" && Object.keys(legacy).length
      ? [{ ...legacy, id: "default", name: legacy.name || "默认数据库", type: "mysql" }]
      : [];
  }
  const usedIds = new Set();
  const databases = list.map((d, i) => normalizeDatabase(d, i, usedIds));
  const fallbackDb = databases.length ? databases[0].id : "";
  const dbIds = new Set(databases.map((d) => d.id));

  const items = (Array.isArray(c.items) ? c.items : [])
    .filter((it) => it && typeof it === "object" && it.id && it.sql)
    .map((it, i) => ({
      id: String(it.id),
      label: String(it.label || it.id),
      icon: String(it.icon || "circle"),
      color: String(it.color || "#7aa2ff"),
      dbId: dbIds.has(text(it.dbId)) ? text(it.dbId) : fallbackDb,
      countSql: it.countSql ? String(it.countSql) : "",
      sql: String(it.sql),
      links: normalizeLinks(it),
      titleField: String(it.titleField || "title"),
      detailFields: Array.isArray(it.detailFields) ? it.detailFields.map(String) : [],
      _index: i
    }));

  return {
    version: 3,
    databases,
    polling: { ...POLL_DEFAULT, ...(c.polling || {}) },
    appearance: { ...SIDEBAR_DEFAULT, ...(c.appearance || {}) },
    items
  };
}

function validateConfig(cfg) {
  const errors = [];
  if (!cfg || typeof cfg !== "object") return ["配置内容无效"];

  const databases = Array.isArray(cfg.databases) ? cfg.databases : [];
  if (!databases.length) errors.push("至少需要配置一个数据库连接");
  const dbIds = new Set();
  const dbNames = new Set();
  databases.forEach((d, i) => {
    const where = `数据库 ${i + 1}`;
    const id = text(d && d.id);
    const name = text(d && d.name) || id;
    if (!id) errors.push(`${where}：标识不能为空`);
    else if (dbIds.has(id)) errors.push(`${where}：标识重复（${id}）`);
    else dbIds.add(id);
    if (name && dbNames.has(name)) errors.push(`${where}：名称重复（${name}）`);
    else if (name) dbNames.add(name);

    const type = text(d && d.type) || "mysql";
    if (!DB_TYPES.includes(type)) { errors.push(`${where}：类型只能是 mysql 或 sqlite`); return; }
    if (type === "sqlite") {
      if (!text(d.file)) errors.push(`${where}：SQLite 文件路径不能为空`);
    } else {
      ["host", "user", "database"].forEach((k) => {
        if (!text(d[k])) errors.push(`${where}：${k} 不能为空`);
      });
      const port = Number(d.port) || 3306;
      if (!Number.isInteger(port) || port < 1 || port > 65535) errors.push(`${where}：端口需在 1–65535 之间`);
    }
  });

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
    if (!text(it.id)) errors.push(`${where}：标识不能为空`);
    else if (ids.has(text(it.id))) errors.push(`${where}：标识重复（${it.id}）`);
    else ids.add(text(it.id));
    if (!text(it.sql)) errors.push(`${where}：列表 SQL 不能为空`);
    if (text(it.dbId) && !dbIds.has(text(it.dbId))) {
      errors.push(`${where}：指定的数据库不存在（${it.dbId}）`);
    }
    [["列表 SQL", it.sql], ["计数 SQL", it.countSql]].forEach(([label, sql]) => {
      if (!sql) return;
      const bad = sqlStartKeywords(sql).filter((k) => !READ_ONLY_KEYWORDS.has(k));
      if (bad.length) errors.push(`${where}：${label}含非只读语句（${bad.join(", ")}）`);
    });
    const links = Array.isArray(it.links) ? it.links : [];
    links.forEach((l, li) => {
      const lw = `${where}第 ${li + 1} 个跳转`;
      if (!text(l && l.template) && !text(l && l.column)) errors.push(`${lw}：链接模板与链接列名不能同时为空`);
      const tpl = text(l && l.template);
      if (tpl && !/^https?:\/\//i.test(tpl) && !/\{[^{}]+\}/.test(tpl)) {
        errors.push(`${lw}：模板既不是 http(s) 地址，也没有 {列名} 占位符`);
      }
    });
  });
  return errors;
}

function editableConfig(config) {
  if (!config) return null;
  return {
    version: 3,
    databases: config.databases.map((d) => ({ ...d })),
    polling: { ...config.polling },
    appearance: { ...config.appearance },
    items: config.items.map(({ _index, ...rest }) => rest)
  };
}

module.exports = {
  SIDEBAR_DEFAULT,
  POLL_DEFAULT,
  DB_TYPES,
  READ_ONLY_KEYWORDS,
  sqlStartKeywords,
  normalizeDatabase,
  normalizeLinks,
  normalizeConfig,
  validateConfig,
  editableConfig
};
