// url-resolve.js — 链接解析：把一行查询结果填入链接模板（支持多个 {列名} 变量），
// 或直接取结果中的整列 URL。纯函数、无 Electron / DOM 依赖，浏览器与 Node 共用。
// 浏览器：<script src="./url-resolve.js"> 后使用 window.urlResolve
// Node  ：require("./url-resolve")
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.urlResolve = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const PLACEHOLDER = /\{([^{}]+)\}/g;
  const HTTP = /^https?:\/\//i;

  function text(v) {
    return String(v == null ? "" : v).trim();
  }

  // 模板里出现的变量名（去重，保持出现顺序）
  function placeholders(template) {
    const seen = [];
    String(template || "").replace(PLACEHOLDER, (_m, key) => {
      const name = String(key).trim();
      if (name && !seen.includes(name)) seen.push(name);
      return _m;
    });
    return seen;
  }

  // 模板是否含变量
  function hasPlaceholder(template) {
    return placeholders(template).length > 0;
  }

  // 用一行数据填模板：任一变量取不到值（列不存在 / 为 null / 空串）即判定该链接不可用，
  // 避免生成 "https://x/orders/" 这种半截地址。取值一律 encodeURIComponent，防止列值里的
  // "/"、"?"、"&" 改变路径与参数结构。
  function fill(template, row) {
    const names = placeholders(template);
    if (!names.length) return { ok: true, url: text(template), missing: [], values: {} };
    const missing = [];
    const values = {};
    const url = String(template).replace(PLACEHOLDER, (_m, key) => {
      const name = String(key).trim();
      const raw = row ? row[name] : undefined;
      const v = raw == null ? "" : String(raw);
      if (!v.trim()) {
        if (!missing.includes(name)) missing.push(name);
        return "";
      }
      values[name] = raw;
      return encodeURIComponent(v);
    });
    return { ok: missing.length === 0, url: missing.length ? "" : url, missing, values };
  }

  function isHttpUrl(url) {
    return HTTP.test(text(url));
  }

  // 解析单条链接描述：{ label, template, column }
  // template 优先；column 表示结果里已是一整列 URL；两者皆空时返回不可用。
  function resolveOne(row, link) {
    const l = link && typeof link === "object" ? link : {};
    const label = text(l.label);
    const template = text(l.template);
    if (template) {
      const r = fill(template, row || {});
      return {
        label,
        url: r.ok ? r.url : "",
        ok: r.ok && isHttpUrl(r.url),
        missing: r.missing,
        values: r.values,
        reason: r.ok ? (isHttpUrl(r.url) ? "" : "非 http(s) 链接") : `列 ${r.missing.join("、")} 缺失或为空`
      };
    }
    const column = text(l.column);
    if (column) {
      const v = row ? row[column] : undefined;
      const url = v == null ? "" : text(v);
      if (!url) return { label, url: "", ok: false, missing: [column], values: {}, reason: `列 ${column} 为空` };
      return { label, url, ok: isHttpUrl(url), missing: [], values: {}, reason: isHttpUrl(url) ? "" : "非 http(s) 链接" };
    }
    return { label, url: "", ok: false, missing: [], values: {}, reason: "未配置链接模板或链接列名" };
  }

  // 解析一行里的全部链接，保留顺序；meta 用于提示「N 个链接中几个可用」
  function resolveRow(row, links) {
    const list = Array.isArray(links) ? links.filter((l) => l && (text(l.template) || text(l.column))) : [];
    const items = list.map((l) => resolveOne(row, l));
    const usable = items.filter((i) => i.ok);
    return {
      links: items,
      first: usable.length ? usable[0].url : "",
      total: items.length,
      usable: usable.length
    };
  }

  return { PLACEHOLDER, placeholders, hasPlaceholder, fill, isHttpUrl, resolveOne, resolveRow };
});
