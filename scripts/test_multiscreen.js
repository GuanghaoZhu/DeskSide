// test_multiscreen.js — 多屏定位逻辑测试：验证面板与侧边栏落在同一显示器。
// 用假的 screen 对象模拟主屏 + 右侧副屏，直接加载 platform.js 的纯布局函数验证。
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const MAIN_SRC = fs.readFileSync(path.join(ROOT, "src", "main.js"), "utf8");

const failures = [];
const passes = [];
const ok = (m) => passes.push(m);
const fail = (m) => failures.push(m);

// 模拟双屏：主屏 1920x1080 在左，副屏 1920x1080 在右（x 从 1920 开始）
const PRIMARY = {
  id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1040 }
};
const SECONDARY = {
  id: 2, bounds: { x: 1920, y: 0, width: 1920, height: 1080 },
  workArea: { x: 1920, y: 0, width: 1920, height: 1040 }
};

function inDisplay(rect, display) {
  const wa = display.workArea;
  return rect.x >= wa.x && rect.x + rect.width <= wa.x + wa.width &&
         rect.y >= wa.y && rect.y + rect.height <= wa.y + wa.height;
}

// 从 platform.js 提取纯函数（去掉 electron require 依赖）
function loadPlacement() {
  const src = fs.readFileSync(path.join(ROOT, "src", "platform.js"), "utf8");
  const start = src.indexOf("function sidebarPlacement(");
  const end = src.indexOf("function setLoginItem(");
  const chunk = src.slice(start, end);
  const ctx = {};
  vm.runInNewContext(chunk + "\nthis.sidebarPlacement = sidebarPlacement; this.panelPlacement = panelPlacement;", ctx);
  return ctx;
}

function main() {
  // 1. 静态：确认主进程用 anchorDisplay 而非 getPrimaryDisplay 定位面板
  const showPanelFn = MAIN_SRC.slice(
    MAIN_SRC.indexOf("function showPanel("),
    MAIN_SRC.indexOf("function hidePanel(")
  );
  if (/const d = anchorDisplay\(\);/.test(showPanelFn) && !showPanelFn.includes("getPrimaryDisplay")) {
    ok("showPanel 使用侧边栏所在屏（非主屏）");
  } else {
    fail("showPanel 未使用 anchorDisplay 或仍用 getPrimaryDisplay");
  }
  const anchorFn = MAIN_SRC.slice(
    MAIN_SRC.indexOf("function anchorDisplay("),
    MAIN_SRC.indexOf("function sidebarHeight(")
  );
  if (/getDisplayNearestPoint/.test(anchorFn)) ok("anchorDisplay 用窗口中心点找所在屏");
  else fail("anchorDisplay 未使用 getDisplayNearestPoint");

  // 2. 逻辑：模拟侧边栏在副屏，验证 sidebarPlacement / panelPlacement 落在副屏
  const { sidebarPlacement, panelPlacement } = loadPlacement();
  const WIDTH = 72, ITEM = 48, GAP = 14, PAD = 12, N = 3;
  const height = PAD * 2 + 34 + N * ITEM + (N - 1) * GAP + 34;

  const secondaryBounds = sidebarPlacement(SECONDARY, WIDTH, height, "right");
  if (inDisplay(secondaryBounds, SECONDARY)) ok("侧边栏布局落在副屏范围内");
  else fail(`侧边栏布局超出副屏：${JSON.stringify(secondaryBounds)}`);
  if (inDisplay(secondaryBounds, PRIMARY)) fail("侧边栏布局错误地落在主屏范围内");

  // 面板锚定副屏侧边栏，side=right 时面板在侧边栏左侧，仍应落在副屏
  const panelRect = panelPlacement(SECONDARY, secondaryBounds, 440, 400, "right");
  if (inDisplay(panelRect, SECONDARY)) ok("面板布局落在副屏范围内（跟随侧边栏）");
  else fail(`面板布局超出副屏：${JSON.stringify(panelRect)}`);
  if (panelRect.x + panelRect.width > SECONDARY.workArea.x + SECONDARY.workArea.width) {
    fail("面板右边界溢出副屏");
  }

  // 3. 反例：若误用主屏定位同一副屏锚点，面板会落到主屏（说明修复必要）
  const wrongRect = panelPlacement(PRIMARY, secondaryBounds, 440, 400, "right");
  if (!inDisplay(wrongRect, SECONDARY)) ok("反例验证：误用主屏定位会导致面板离开副屏（修复前行为）");
  else fail("反例验证失败：误用主屏仍能落在副屏，测试无效");

  console.log("多屏定位逻辑测试");
  console.log("----------------------------------------");
  passes.forEach((m) => console.log(`  PASS  ${m}`));
  failures.forEach((m) => console.log(`  FAIL  ${m}`));
  console.log("----------------------------------------");
  console.log(`结果：${failures.length ? "FAIL" : "PASS"}（${passes.length} 通过 / ${failures.length} 失败）`);
  process.exit(failures.length ? 1 : 0);
}

main();
