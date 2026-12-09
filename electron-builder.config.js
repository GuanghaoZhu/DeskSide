module.exports = {
  appId: "com.glasssidebar.query",
  productName: "玻璃查询侧边栏",
  copyright: "Copyright © 2026",
  directories: { output: "release", buildResources: "build" },
  files: [
    "package.json",
    "src/**",
    "assets/**",
    "config/**"
  ],
  asar: true,
  win: {
    icon: "build/icon.png",
    target: [
      { target: "nsis", arch: ["x64"] },
      { target: "portable", arch: ["x64"] }
    ]
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    artifactName: "玻璃查询侧边栏-安装版-${version}.exe"
  },
  portable: {
    artifactName: "玻璃查询侧边栏-便携版-${version}.exe"
  },
  mac: {
    icon: "build/icon.png",
    identity: null,
    target: [
      { target: "dmg", arch: ["arm64", "x64"] },
      { target: "zip", arch: ["arm64", "x64"] }
    ]
  }
};
