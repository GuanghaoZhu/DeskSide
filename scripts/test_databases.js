// test_databases.js — 连接层单测：SQLite 只读打开、多库路由、MySQL 错误处理。
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const db = require("../src/database");

let pass = 0;
const failures = [];
async function check(name, fn) {
  try { await fn(); pass += 1; console.log(`  PASS  ${name}`); }
  catch (e) { failures.push(`${name}：${e.message}`); console.log(`  FAIL  ${name}：${e.message}`); }
}

function makeSqlite(file, rows) {
  const { DatabaseSync } = require("node:sqlite");
  const h = new DatabaseSync(file);
  h.exec("CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, status TEXT, title TEXT);");
  const ins = h.prepare("INSERT INTO orders (status, title) VALUES (?, ?)");
  rows.forEach((r, i) => ins.run(r, `order-${i + 1}`));
  h.close();
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "glassdb-"));
  const fileA = path.join(dir, "a.db");
  const fileB = path.join(dir, "b.db");
  const missing = path.join(dir, "nope.db");
  makeSqlite(fileA, ["pending", "pending", "done"]);
  makeSqlite(fileB, ["pending", "pending", "pending", "pending", "done"]);

  await check("SQLite 以只读方式打开并可执行计数查询", async () => {
    const conn = db.openConnection({ id: "a", name: "A", type: "sqlite", file: fileA });
    try {
      const rows = await db.runQuery(conn, "SELECT COUNT(*) AS total FROM orders WHERE status = 'pending'");
      assert.deepStrictEqual(rows, [{ total: 2 }]);
    } finally { await db.closeConnection(conn); }
  });

  await check("SQLite 写操作被物理拒绝", async () => {
    const conn = db.openConnection({ id: "a", name: "A", type: "sqlite", file: fileA });
    try {
      await assert.rejects(() => db.runQuery(conn, "DELETE FROM orders"), /readonly|read-only|只读/i);
    } finally { await db.closeConnection(conn); }
  });

  await check("两个 SQLite 库按连接隔离，计数互不串库", async () => {
    const a = db.openConnection({ id: "a", name: "A", type: "sqlite", file: fileA });
    const b = db.openConnection({ id: "b", name: "B", type: "sqlite", file: fileB });
    try {
      const [ra, rb] = await Promise.all([
        db.runQuery(a, "SELECT COUNT(*) AS total FROM orders WHERE status = 'pending'"),
        db.runQuery(b, "SELECT COUNT(*) AS total FROM orders WHERE status = 'pending'")
      ]);
      assert.strictEqual(ra[0].total, 2);
      assert.strictEqual(rb[0].total, 4);
    } finally { await db.closeConnection(a); await db.closeConnection(b); }
  });

  await check("SQLite 连接测试返回表数量", async () => {
    const r = await db.testDatabase({ type: "sqlite", file: fileA });
    assert.strictEqual(r.ok, true);
    assert.ok(/共 1 张表/.test(r.message), r.message);
  });

  await check("不存在的 SQLite 文件给出可读错误", async () => {
    const r = await db.testDatabase({ type: "sqlite", file: missing });
    assert.strictEqual(r.ok, false);
    assert.ok(/无法打开|不可读|unable/i.test(r.message), r.message);
    assert.throws(() => db.openConnection({ type: "sqlite", file: missing }), /SQLite|unable|不可读/i);
  });

  await check("SQLite 文件路径支持相对路径按 baseDir 解析", async () => {
    const conn = db.openConnection({ id: "rel", name: "Rel", type: "sqlite", file: "a.db" }, { baseDir: dir });
    try {
      const rows = await db.runQuery(conn, "SELECT COUNT(*) AS total FROM orders");
      assert.strictEqual(rows[0].total, 3);
    } finally { await db.closeConnection(conn); }
  });

  await check("MySQL 连接信息不完整时不建立连接", async () => {
    assert.throws(() => db.openConnection({ id: "m", name: "M", type: "mysql", host: "h" }), /不完整/);
  });

  await check("MySQL 测试连接失败返回错误信息而非抛异常", async () => {
    const r = await db.testDatabase({ type: "mysql", host: "127.0.0.1", port: 13306, user: "nobody", password: "", database: "nope", connectTimeout: 1200 });
    assert.strictEqual(r.ok, false);
    assert.ok(r.message.length > 0);
  });

  await check("查询未连接时报错文本明确", async () => {
    await assert.rejects(() => db.runQuery(null, "SELECT 1"), /数据库未连接/);
  });

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n连接层单测：${failures.length ? "FAIL" : "PASS"}（${pass} 通过 / ${failures.length} 失败）`);
  if (failures.length) { failures.forEach((f) => console.log(`  - ${f}`)); process.exit(1); }
})();
