// test_config_schema.js — 配置 schema 单测：v1 迁移、多库归一化、dbId 引用与只读校验。
const assert = require("assert");
const schema = require("../src/config-schema");

let pass = 0;
const failures = [];
function check(name, fn) {
  try { fn(); pass += 1; console.log(`  PASS  ${name}`); }
  catch (e) { failures.push(`${name}：${e.message}`); console.log(`  FAIL  ${name}：${e.message}`); }
}

const legacy = {
  version: 1,
  database: { host: "10.0.0.5", port: 3306, user: "root", password: "p", database: "ops", charset: "utf8mb4", connectTimeout: 9000 },
  polling: { intervalMs: 15000, queryTimeoutMs: 5000 },
  appearance: { position: "left" },
  items: [
    { id: "a", label: "A", sql: "SELECT 1 AS title", countSql: "SELECT 2 AS total" },
    { id: "b", label: "B", sql: "SELECT 1 AS title" }
  ]
};

check("v1 单库迁移为 databases[0]，保留全部连接字段", () => {
  const c = schema.normalizeConfig(legacy);
  assert.strictEqual(c.version, 3);
  assert.strictEqual(c.databases.length, 1);
  assert.deepStrictEqual(
    { id: c.databases[0].id, type: c.databases[0].type, host: c.databases[0].host, database: c.databases[0].database },
    { id: "default", type: "mysql", host: "10.0.0.5", database: "ops" }
  );
});

check("v1 迁移后所有图标沿用默认库", () => {
  const c = schema.normalizeConfig(legacy);
  assert.deepStrictEqual(c.items.map((i) => i.dbId), ["default", "default"]);
});

check("v2 多库结构原样保留，可同时含 mysql 与 sqlite", () => {
  const c = schema.normalizeConfig({
    version: 2,
    databases: [
      { id: "main", name: "主库", type: "mysql", host: "h", user: "u", database: "d" },
      { id: "local", name: "本地", type: "sqlite", file: "C:/data/a.db" }
    ],
    items: [
      { id: "x", sql: "SELECT 1", dbId: "main" },
      { id: "y", sql: "SELECT 1", dbId: "local" }
    ]
  });
  assert.deepStrictEqual(c.databases.map((d) => d.type), ["mysql", "sqlite"]);
  assert.deepStrictEqual(c.items.map((i) => i.dbId), ["main", "local"]);
});

check("未知 dbId 回落到第一个数据库", () => {
  const c = schema.normalizeConfig({
    databases: [{ id: "one", name: "1", type: "mysql", host: "h", user: "u", database: "d" }],
    items: [{ id: "x", sql: "SELECT 1", dbId: "missing" }]
  });
  assert.strictEqual(c.items[0].dbId, "one");
});

check("SQLite 条目只保留 file，不残留 mysql 字段", () => {
  const c = schema.normalizeConfig({
    databases: [{ id: "s", name: "S", type: "sqlite", file: "C:/a.db", host: "ignored", port: 3306 }],
    items: [{ id: "x", sql: "SELECT 1" }]
  });
  assert.strictEqual(c.databases[0].file, "C:/a.db");
  assert.strictEqual(c.databases[0].host, undefined);
  assert.strictEqual(c.databases[0].connectTimeout, 10000);
});

check("重复数据库 id 自动加后缀，保证唯一", () => {
  const c = schema.normalizeConfig({
    databases: [
      { id: "dup", name: "A", type: "mysql", host: "h", user: "u", database: "d" },
      { id: "dup", name: "B", type: "mysql", host: "h", user: "u", database: "d" }
    ],
    items: [{ id: "x", sql: "SELECT 1" }]
  });
  assert.deepStrictEqual(c.databases.map((d) => d.id), ["dup", "dup_1"]);
});

check("合法多库配置通过校验", () => {
  const c = schema.normalizeConfig({
    databases: [
      { id: "main", name: "主库", type: "mysql", host: "h", user: "u", database: "d" },
      { id: "local", name: "本地", type: "sqlite", file: "C:/a.db" }
    ],
    items: [
      { id: "x", sql: "SELECT 1 AS title", dbId: "main" },
      { id: "y", sql: "SELECT * FROM t", dbId: "local" }
    ]
  });
  assert.deepStrictEqual(schema.validateConfig(c), []);
});

check("SQLite 未填文件路径被拒绝", () => {
  const c = schema.normalizeConfig({
    databases: [{ id: "s", name: "S", type: "sqlite", file: "" }],
    items: [{ id: "x", sql: "SELECT 1" }]
  });
  const errs = schema.validateConfig(c);
  assert.ok(errs.some((e) => /SQLite 文件路径不能为空/.test(e)), errs.join("；"));
});

check("图标引用不存在的数据库被拒绝", () => {
  const c = schema.normalizeConfig({
    databases: [{ id: "main", name: "主库", type: "mysql", host: "h", user: "u", database: "d" }],
    items: [{ id: "x", sql: "SELECT 1", dbId: "ghost" }]
  });
  c.items[0].dbId = "ghost"; // 绕过归一化，直接构造非法输入
  const errs = schema.validateConfig(c);
  assert.ok(errs.some((e) => /指定的数据库不存在/.test(e)), errs.join("；"));
});

check("写入类 SQL 被拒绝", () => {
  const c = schema.normalizeConfig({
    databases: [{ id: "main", name: "主库", type: "mysql", host: "h", user: "u", database: "d" }],
    items: [{ id: "x", sql: "DELETE FROM orders" }]
  });
  const errs = schema.validateConfig(c);
  assert.ok(errs.some((e) => /非只读语句/.test(e)), errs.join("；"));
});

check("数据库名称重复被拒绝", () => {
  const c = schema.normalizeConfig({
    databases: [
      { id: "a", name: "同名", type: "mysql", host: "h", user: "u", database: "d" },
      { id: "b", name: "同名", type: "mysql", host: "h", user: "u", database: "d" }
    ],
    items: [{ id: "x", sql: "SELECT 1" }]
  });
  const errs = schema.validateConfig(c);
  assert.ok(errs.some((e) => /名称重复/.test(e)), errs.join("；"));
});

check("editableConfig 输出版本 3 且不含内部 _index", () => {
  const c = schema.normalizeConfig(legacy);
  const e = schema.editableConfig(c);
  assert.strictEqual(e.version, 3);
  assert.strictEqual(e.items[0]._index, undefined);
  assert.strictEqual(e.databases[0].host, "10.0.0.5");
});

check("v2 的 urlTemplate / urlField 迁移为单条 links，且不再输出旧字段", () => {
  const c = schema.normalizeConfig({
    version: 2,
    databases: [{ id: "main", type: "mysql", host: "h", user: "u", database: "d" }],
    items: [{ id: "a", sql: "SELECT 1 AS title", urlTemplate: "https://x/{id}", urlField: "url" }]
  });
  assert.deepStrictEqual(c.items[0].links, [{ label: "", template: "https://x/{id}", column: "url" }]);
  assert.strictEqual(c.items[0].urlTemplate, undefined);
});

check("links 数组原样保留多个跳转，顺序不变", () => {
  const c = schema.normalizeConfig({
    version: 3,
    databases: [{ id: "main", type: "mysql", host: "h", user: "u", database: "d" }],
    items: [{
      id: "a", sql: "SELECT 1 AS title",
      links: [
        { label: "工单", template: "https://crm/ticket/{id}?t={type}" },
        { label: "客户", column: " customer_url " }
      ]
    }]
  });
  assert.deepStrictEqual(c.items[0].links, [
    { label: "工单", template: "https://crm/ticket/{id}?t={type}", column: "" },
    { label: "客户", template: "", column: "customer_url" }
  ]);
});

check("links 只丢全空行，只填了名称的半成品保留以便校验报错", () => {
  const c = schema.normalizeConfig({
    version: 3,
    databases: [{ id: "main", type: "mysql", host: "h", user: "u", database: "d" }],
    items: [{ id: "a", sql: "SELECT 1 AS title", links: [{ label: "半成品" }, {}, { template: "https://x/{id}" }] }]
  });
  assert.strictEqual(c.items[0].links.length, 2);
  assert.ok(schema.validateConfig(c).some((e) => /同时为空/.test(e)));
});

check("校验拦截：跳转的模板与列名同时为空", () => {
  const c = schema.normalizeConfig({
    version: 3,
    databases: [{ id: "main", type: "mysql", host: "h", user: "u", database: "d" }],
    items: [{ id: "a", sql: "SELECT 1 AS title", links: [{ label: "坏", template: "", column: "" }] }]
  });
  const errs = schema.validateConfig(c);
  assert.ok(errs.some((e) => /同时为空/.test(e)), errs.join("；"));
});

check("校验拦截：模板既非 http(s) 也无占位符", () => {
  const c = schema.normalizeConfig({
    version: 3,
    databases: [{ id: "main", type: "mysql", host: "h", user: "u", database: "d" }],
    items: [{ id: "a", sql: "SELECT 1 AS title", links: [{ template: "crm/ticket/1" }] }]
  });
  const errs = schema.validateConfig(c);
  assert.ok(errs.some((e) => /既不是 http\(s\) 地址/.test(e)), errs.join("；"));
});

check("空配置不崩溃，校验给出缺库提示", () => {
  const c = schema.normalizeConfig(null);
  assert.deepStrictEqual(c.databases, []);
  assert.ok(schema.validateConfig(c).some((e) => /至少需要配置一个数据库连接/.test(e)));
});

console.log(`\n配置 schema 单测：${failures.length ? "FAIL" : "PASS"}（${pass} 通过 / ${failures.length} 失败）`);
if (failures.length) { failures.forEach((f) => console.log(`  - ${f}`)); process.exit(1); }
