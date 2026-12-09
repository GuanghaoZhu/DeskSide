// start.js — 跨平台启动器：清掉 ELECTRON_RUN_AS_NODE 后拉起 Electron 主进程。
const { spawn } = require("child_process");
const path = require("path");

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

let electronPath;
try {
  electronPath = require("electron");
} catch (e) {
  console.error("未找到 electron，请先执行 npm install");
  process.exit(1);
}

const child = spawn(electronPath, [path.join(__dirname, "..")], {
  env,
  stdio: "inherit",
  windowsHide: false
});
child.on("exit", (code) => process.exit(code == null ? 0 : code));
child.on("error", (e) => {
  console.error(`启动失败：${e.message}`);
  process.exit(1);
});
