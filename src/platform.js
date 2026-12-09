// platform.js — 双平台差异适配层。主进程其余代码不出现 process.platform 判断。
const { app, nativeImage } = require("electron");
const path = require("path");
const fs = require("fs");

const IS_MAC = process.platform === "darwin";
const IS_WIN = process.platform === "win32";

function alwaysOnTopLevel() {
  return IS_MAC ? "screen-saver" : "floating";
}

function makeTrayIcon() {
  const S = 32, cx = (S - 1) / 2, cy = (S - 1) / 2, r = 13;
  const buf = Buffer.alloc(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r) {
        buf[i] = 122; buf[i + 1] = 162; buf[i + 2] = 255; buf[i + 3] = 255;
      }
    }
  }
  return nativeImage.createFromBuffer(buf, { width: S, height: S });
}

function trayIcon() {
  const name = IS_MAC ? "trayTemplate.png" : "tray.png";
  const p = path.join(__dirname, "..", "assets", "tray", name);
  return fs.existsSync(p) ? p : makeTrayIcon();
}

// 侧边栏贴工作区边缘，垂直居中；面板贴侧边栏内侧，按被点击项的 y 对齐
function sidebarPlacement(display, width, height, side) {
  const wa = display.workArea;
  const h = Math.min(height, wa.height - 24);
  const x = side === "left" ? wa.x + 6 : wa.x + wa.width - width - 6;
  const y = wa.y + Math.round((wa.height - h) / 2);
  return { x, y, width, height: h };
}

function panelPlacement(display, anchorBounds, width, height, side) {
  const wa = display.workArea;
  const h = Math.min(height, wa.height - 24);
  const gap = 12;
  let x = side === "left" ? anchorBounds.x + anchorBounds.width + gap : anchorBounds.x - width - gap;
  x = Math.max(wa.x + 4, Math.min(x, wa.x + wa.width - width - 4));
  let y = anchorBounds.y + Math.round((anchorBounds.height - h) / 2);
  y = Math.max(wa.y + 4, Math.min(y, wa.y + wa.height - h - 4));
  return { x, y, width, height: h };
}

function setLoginItem(enabled) {
  app.setLoginItemSettings({ openAtLogin: enabled });
}

function getLoginItem() {
  return app.getLoginItemSettings().openAtLogin;
}

function openPath(p) {
  // 延迟 require 避免顶层循环依赖
  return require("electron").shell.openPath(p);
}

module.exports = {
  IS_MAC,
  IS_WIN,
  alwaysOnTopLevel,
  trayIcon,
  sidebarPlacement,
  panelPlacement,
  setLoginItem,
  getLoginItem,
  openPath
};
