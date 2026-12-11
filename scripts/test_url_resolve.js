// 链接解析单测：模板多变量填充、整列 URL、缺列判定、编码与协议过滤。
// 运行：node scripts/test_url_resolve.js
const assert = require("assert");
const u = require("../src/url-resolve");

let n = 0;
function t(name, fn) {
  fn();
  n += 1;
  console.log(`ok ${n} - ${name}`);
}

t("单变量：{id} 用结果列填充", () => {
  const r = u.fill("https://crm/ticket/{id}", { id: 42 });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.url, "https://crm/ticket/42");
});

t("多变量：三个列名同时填充，顺序与模板一致", () => {
  const r = u.fill("https://crm/{module}/{id}/edit?code={code}&t={type}", {
    module: "sales", id: 7, code: "A-01", type: "order"
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.url, "https://crm/sales/7/edit?code=A-01&t=order");
});

t("同一变量重复出现时全部替换", () => {
  const r = u.fill("https://x/{id}?copy={id}", { id: 9 });
  assert.strictEqual(r.url, "https://x/9?copy=9");
});

t("缺列判定为不可用，且不返回半截地址", () => {
  const r = u.fill("https://crm/{module}/{id}", { id: 7 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.url, "");
  assert.deepStrictEqual(r.missing, ["module"]);
});

t("空串与 null 同样视为缺值", () => {
  assert.strictEqual(u.fill("https://x/{a}", { a: "  " }).ok, false);
  assert.strictEqual(u.fill("https://x/{a}", { a: null }).ok, false);
});

t("列值做 URL 编码，斜杠与 & 不改变结构", () => {
  const r = u.fill("https://crm/ticket/{id}", { id: "a/b&c d" });
  assert.strictEqual(r.url, "https://crm/ticket/a%2Fb%26c%20d");
});

t("无占位符模板原样返回（每行同一链接）", () => {
  const r = u.fill("https://crm/dashboard", {});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.url, "https://crm/dashboard");
});

t("resolveOne：模板优先于列名", () => {
  const r = u.resolveOne({ id: 1, url: "https://direct" }, { template: "https://tpl/{id}", column: "url" });
  assert.strictEqual(r.url, "https://tpl/1");
});

t("resolveOne：模板为空时取整列 URL", () => {
  const r = u.resolveOne({ url: "https://direct/x" }, { column: "url" });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.url, "https://direct/x");
});

t("resolveOne：非 http(s) 判为不可用", () => {
  const r = u.resolveOne({ url: "javascript:alert(1)" }, { column: "url" });
  assert.strictEqual(r.ok, false);
  assert.match(r.reason, /http/);
});

t("resolveRow：一条记录解析多个链接，first 取首个可用", () => {
  const cfg = [
    { label: "工单", template: "https://crm/ticket/{id}" },
    { label: "客户", template: "https://crm/customer/{customer_id}/orders" },
    { label: "退款", template: "https://crm/refund/{refund_id}" }
  ];
  const res = u.resolveRow({ id: 12, customer_id: 88 }, cfg);
  assert.strictEqual(res.total, 3);
  assert.strictEqual(res.usable, 2);
  assert.strictEqual(res.first, "https://crm/ticket/12");
  assert.strictEqual(res.links[1].url, "https://crm/customer/88/orders");
  assert.strictEqual(res.links[2].ok, false);
  assert.deepStrictEqual(res.links[2].missing, ["refund_id"]);
});

t("resolveRow：第一个链接不可用时 first 顺延到下一个可用链接", () => {
  const res = u.resolveRow({ url: "https://direct/9" }, [
    { label: "A", template: "https://a/{missing}" },
    { label: "B", column: "url" }
  ]);
  assert.strictEqual(res.links[0].ok, false);
  assert.strictEqual(res.first, "https://direct/9");
});

t("resolveRow：空描述被过滤，不生成空按钮", () => {
  const res = u.resolveRow({ id: 1 }, [{ label: "空" }, { template: "https://x/{id}" }]);
  assert.strictEqual(res.total, 1);
});

t("placeholders：去重且保留出现顺序", () => {
  assert.deepStrictEqual(u.placeholders("{b}/{a}/{b}"), ["b", "a"]);
});

console.log(`链接解析单测通过：${n} 项`);
