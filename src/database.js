// database.js — 连接层：按数据库类型（MySQL / SQLite）建立只读连接并执行查询。
// 每个配置项通过 dbId 指向自己的连接，互不影响；SQLite 以 readOnly 打开，物理上拒绝写操作。
const path = require("path");
const mysql = require("mysql2/promise");

let DatabaseSync = null;
try {
  ({ DatabaseSync } = require("node:sqlite"));
} catch (_) {
  // 运行环境过旧时降级：SQLite 配置会给出明确错误，不影响 MySQL 使用
  DatabaseSync = null;
}

function resolveSqliteFile(file, baseDir) {
  const raw = String(file || "").trim();
  if (!raw) return "";
  if (raw === ":memory:") return raw;
  return path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(baseDir || process.cwd(), raw);
}

function databaseType(db) {
  return db && db.type === "sqlite" ? "sqlite" : "mysql";
}

function isComplete(db) {
  if (!db) return false;
  if (databaseType(db) === "sqlite") return Boolean(resolveSqliteFile(db.file));
  return Boolean(db.host && db.user && db.database);
}

function openConnection(db, opts) {
  const options = opts || {};
  if (!isComplete(db)) throw new Error("连接信息不完整");
  if (databaseType(db) === "sqlite") {
    if (!DatabaseSync) throw new Error("当前运行环境不支持 node:sqlite，无法打开 SQLite");
    const file = resolveSqliteFile(db.file, options.baseDir);
    const handle = new DatabaseSync(file, { readOnly: true });
    try {
      handle.prepare("SELECT 1 AS ok").get();
    } catch (e) {
      try { handle.close(); } catch (_) { /* 已关闭 */ }
      throw new Error(`SQLite 文件不可读：${e.message}`);
    }
    return { id: db.id, type: "sqlite", label: db.name, file, handle };
  }
  const pool = mysql.createPool({
    host: db.host,
    port: Number(db.port) || 3306,
    user: db.user,
    password: db.password || "",
    database: db.database,
    charset: db.charset || "utf8mb4",
    connectTimeout: Number(db.connectTimeout) || 10000,
    waitForConnections: true,
    connectionLimit: Math.max(2, Math.min(Number(options.limit) || 2, 8)),
    queueLimit: 0
  });
  return { id: db.id, type: "mysql", label: db.name, pool };
}

async function closeConnection(conn) {
  if (!conn) return;
  try {
    if (conn.type === "sqlite" && conn.handle) conn.handle.close();
    else if (conn.type === "mysql" && conn.pool) await conn.pool.end();
  } catch (_) {
    // 关闭失败不影响后续重连
  }
}

// 统一返回行数组；MySQL 走连接池（带查询超时），SQLite 同步执行（只读、无超时概念）
async function runQuery(conn, sql, timeoutMs) {
  if (!conn) throw new Error("数据库未连接");
  if (conn.type === "sqlite") {
    const rows = conn.handle.prepare(sql).all();
    // node:sqlite 返回 null 原型对象，转成普通对象再交给渲染进程
    return Array.isArray(rows) ? rows.map((r) => ({ ...r })) : [];
  }
  const [rows] = await conn.pool.query({ sql, timeout: Number(timeoutMs) || 10000 });
  return Array.isArray(rows) ? rows : [];
}

async function testDatabase(db, baseDir) {
  try {
    if (databaseType(db) === "sqlite") {
      if (!DatabaseSync) return { ok: false, message: "当前运行环境不支持 node:sqlite" };
      const file = resolveSqliteFile(db.file, baseDir);
      const handle = new DatabaseSync(file, { readOnly: true });
      try {
        const ok = handle.prepare("SELECT 1 AS ok").get();
        const tables = handle.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").get();
        return {
          ok: Boolean(ok && ok.ok === 1),
          message: `SQLite 可读，共 ${Number(tables && tables.n) || 0} 张表（${file}）`
        };
      } finally {
        try { handle.close(); } catch (_) { /* 已关闭 */ }
      }
    }
    const conn = await mysql.createConnection({
      host: db.host,
      port: Number(db.port) || 3306,
      user: db.user,
      password: db.password || "",
      database: db.database || undefined,
      charset: db.charset || "utf8mb4",
      connectTimeout: Number(db.connectTimeout) || 10000
    });
    try {
      const [rows] = await conn.query("SELECT 1 AS ok");
      return { ok: Boolean(rows && rows[0] && rows[0].ok === 1), message: "连接成功，数据库可访问" };
    } finally {
      try { await conn.end(); } catch (_) { /* 已断开 */ }
    }
  } catch (e) {
    return { ok: false, message: String(e.message || e) };
  }
}

module.exports = {
  databaseType,
  resolveSqliteFile,
  isComplete,
  openConnection,
  closeConnection,
  runQuery,
  testDatabase
};
