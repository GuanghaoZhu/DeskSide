# 玻璃查询侧边栏

半透明玻璃拟态桌面侧边栏。按配置项显示图标，定时执行只读查询，用红色角标显示计数；点击图标弹出列表，点击条目在默认浏览器打开对应链接。

支持多数据库：可同时配置多个 MySQL / SQLite 连接，每个图标各自指定查询哪个库。

## 快速开始

```bash
npm install
npm start
```

- 日常配置全部在图形界面完成：**点击侧边栏顶部齿轮按钮**，或托盘菜单 → 「配置中心」。不需要也不建议手动编辑配置文件。
- 开发模式：配置读写工程内 `config/sidebar.config.json`。
- 安装版：首次启动自动把默认配置复制到 `%APPDATA%/玻璃查询侧边栏/sidebar.config.json`，图形界面保存时写入该文件。
- 配置保存后立即生效：数据库连接、轮询、图标布局与角标同步更新。
- 旧版单库配置（`version: 1`，只有 `database` 段）启动时自动迁移为 `databases` 数组，图标默认指向第一个库，无需手工改写。

## 配置中心

界面分四页，保存前可任意切换查看：

| 页签 | 可编辑内容 |
|---|---|
| 数据库连接 | 增删多个数据库；每个连接选择 MySQL 或 SQLite，填写对应参数；卡片内「测试」单独验证，底部「测试连接」一次测全部 |
| 轮询 | 轮询间隔、单条查询超时 |
| 外观 | 停靠左右、侧边栏宽度、图标尺寸与间距、内边距、面板尺寸、模糊、整体不透明度、底色、描边、角标颜色 |
| 图标与查询 | 增删图标项；每项配置数据库、id、名称、图标、颜色、计数 SQL、列表 SQL、跳转链接（可多个）、标题列、详情列 |

底部按钮：

- **测试连接**：对全部数据库执行 `SELECT 1` / SQLite 可读性检查，逐个报告结果，不写入配置。
- **放弃修改**：重新从已保存配置载入，丢弃当前表单改动。
- **保存并生效**：先做本地校验（必填项、端口范围、SQL 只读性、id 唯一性），通过后原子写入配置并立即重载。校验失败会在左下角列出全部问题，不写入文件。

新添加的图标项默认 id 为 `item_N`、图标为圆点，需要填写 SQL 才会在保存校验中通过。

## 配置项（供查阅，无需手动编辑）

```json
{
  "version": 2,
  "databases": [
    {
      "id": "main", "name": "主库", "type": "mysql",
      "host": "127.0.0.1", "port": 3306,
      "user": "root", "password": "", "database": "workbench",
      "charset": "utf8mb4", "connectTimeout": 10000
    },
    {
      "id": "local", "name": "本地报表", "type": "sqlite",
      "file": "C:/data/report.db", "connectTimeout": 10000
    }
  ],
  "polling": { "intervalMs": 30000, "queryTimeoutMs": 10000 },
  "appearance": {
    "position": "right",
    "width": 72, "itemSize": 48, "gap": 14, "padding": 12,
    "blur": 20, "opacity": 0.55,
    "tint": "rgba(255, 255, 255, 0.12)",
    "borderColor": "rgba(255, 255, 255, 0.30)",
    "badgeColor": "#ff3b30",
    "panelWidth": 440, "panelMaxHeight": 560,
    "showLabels": false
  },
  "items": [ ... ]
}
```

| 字段 | 说明 |
|---|---|
| `databases` | 数据库连接数组，至少一项。`id` 唯一，图标通过 `dbId` 引用；`type` 取 `mysql` 或 `sqlite`。密码以明文存于本地配置文件，请勿提交到版本库 |
| `polling.intervalMs` | 轮询间隔，最小 3000ms，默认 30000ms |
| `polling.queryTimeoutMs` | 单条 SQL 超时，默认 10000ms |
| `appearance.position` | `left` 或 `right`，面板自动出现在侧边栏内侧 |
| `appearance.width` | 侧边栏宽度；高度按图标数量自动计算并限制在屏幕工作区内 |
| `appearance.blur / tint / borderColor` | 玻璃拟态三要素：背景模糊、底色、描边 |
| `appearance.opacity` | 预留字段，实际透明度由 `tint` 的 alpha 通道控制 |
| `appearance.badgeColor` | 角标底色，默认红色 `#ff3b30` |
| `items` | 图标数组，增减条目即可改变图标数量 |

### items 单项

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | 唯一标识，不能重复 |
| `label` | 否 | 悬停提示与面板标题；省略时显示 id |
| `icon` | 否 | 内置 Lucide 图标名，见下表；未知名称回退为圆点 |
| `color` | 否 | 图标颜色，CSS 颜色值 |
| `dbId` | 是 | 指定查询哪个数据库，对应 `databases[].id`；迁移旧配置时自动指向第一个库 |
| `countSql` | 否 | 计数 SQL。取第一行第一个字段，优先识别 `total`/`count`/`cnt` 等列名 |
| `sql` | 是 | 列表 SQL，结果用于弹出面板 |
| `links` | 否 | 跳转链接数组，可配置多个；缺省时列表项不可跳转。单项结构见下 |
| `links[].label` | 否 | 面板右侧按钮文字；只有一个链接时可省略，此时整行即为按钮 |
| `links[].template` | 否 | 链接模板，可含任意多个 `{列名}` 变量，如 `https://crm/ticket/{id}?type={type}` |
| `links[].column` | 否 | 结果中已是完整 URL 的列名；模板为空时生效，模板优先 |
| `titleField` | 否 | 列表主标题列，默认 `title` |
| `detailFields` | 否 | 列表副标题要显示的列名数组 |

**安全约束**：`countSql` 与 `sql` 只允许只读语句（SELECT / SHOW / EXPLAIN / DESC / DESCRIBE / WITH / PRAGMA）。`npm run check` 会拦截 DELETE / UPDATE / INSERT / DROP 等写入语句。SQLite 连接额外以 `readOnly: true` 打开，即使 SQL 绕过校验也无法写入原文件。跳转链接只允许 `http:` 与 `https:`。

**未配置 `countSql` 时**：用 `sql` 返回的行数作为角标计数，数据量大时建议单独写 `countSql`。

### 多跳转与链接模板

一个图标可以配置多条跳转，每条跳转独立填模板或列名：

```json
"links": [
  { "label": "工单详情", "template": "https://crm/ticket/{id}?type={type}", "column": "" },
  { "label": "所属客户", "template": "https://crm/customer/{customer_id}/orders", "column": "" },
  { "label": "结果链接", "template": "", "column": "url" }
]
```

- 模板里的 `{列名}` 直接对应该行查询结果的列名，可写任意多个，互不影响；同名变量出现多次都会替换。
- 取值统一做 URL 编码，列值中的 `/`、`?`、`&`、空格不会改变链接结构。
- 任一变量缺失或为空时，该条链接判为不可用：按钮置灰、鼠标悬停显示缺哪一列，不会拼出 `https://crm/ticket/` 这种半截地址。
- 面板渲染：单个链接保持整行可点击；多个链接在行右侧显示按钮，点击整行打开第一个可用链接。
- 模板不做变量值之外的拼接运算，需要在 SQL 里先 CONCAT 出所需字符串（或在模板里用两个变量拼路径段）。

### SQLite 连接

```json
{
  "id": "local", "name": "本地报表", "type": "sqlite",
  "file": "C:/data/report.db", "connectTimeout": 10000
}
```

- 由 Electron 内置的 `node:sqlite` 打开，无需编译原生模块，安装包不依赖本机 sqlite3。
- 以只读模式打开，写操作会被 SQLite 拒绝；相对路径按配置文件所在目录解析，界面提供「选择文件」按钮。
- SQLite 没有查询超时机制，`polling.queryTimeoutMs` 仅对 MySQL 生效；大表计数建议在库内建索引。
- 同一进程内多个 SQLite 文件各自独立句柄，互不影响；文件被其他程序写入时，下一次轮询即可读到新数据。

### 内置图标名

`package`, `inbox`, `clipboard-list`, `shopping-cart`, `message-square`, `bell`, `calendar`, `users`, `file-text`, `alert-triangle`, `settings`, `database`, `zap`, `star`, `heart`, `clock`, `check-circle`, `shield`, `mail`, `terminal`, `search`, `code`, `trending-up`, `refresh-cw`, `external-link`, `x`, `circle`, `layers`

需要更多图标：在 `src/renderer/icons.js` 的 `LUCIDE_ICONS` 中按同名 key 追加 Lucide 的 SVG 内容。

## 交互

- 顶部整条区域可拖动（蓝色小圆点至齿轮之间，齿轮按钮本身除外）；位置保存在用户数据目录，重启后恢复；改图标数量时高度自动重算。
- 拖动由主进程读取全局光标位置驱动，不依赖窗口焦点，鼠标移出窄条后仍可继续拖动；松开鼠标即停止。
- 计数为 0 时角标隐藏；查询失败时显示琥珀色 `!`，悬停可见错误信息。
- 点击图标 → 拉取列表 → 面板贴侧边栏内侧弹出；点击条目 → 系统默认浏览器打开链接。
- 多屏环境：面板按侧边栏中心点所在的显示器定位，侧边栏拖到副屏后面板跟随到副屏；配置保存后的重新布局同样以侧边栏所在屏为基准，不会跳回主屏。
- 侧边栏、列表面板、配置中心都是可聚焦窗口，但都用非激活方式（showInactive）显示：不主动抢焦点，只在用户主动点击时才获得输入。这样配置中心关闭、焦点切换后，所有按钮和拖动仍可正常点击。
- 配置中心关闭时真正销毁窗口，下次打开重新创建；避免隐藏的可聚焦窗口残留在前台焦点链中吞掉后续点击。
- 托盘菜单：显示/隐藏、立即刷新、配置中心、重新加载配置、窗口置顶、开机自启、退出。
- 窗口始终置顶且不抢焦点，不会打断输入。

## 验收门禁

```bash
npm run check
```

- **G2**：配置结构、只读 SQL、图标名与跳转链接静态校验，多库路由、SQLite 只读与多跳转实现检查，并自动执行 schema、连接层、链接解析三套单测；有 `.gate.log` 时附带检查 G1/G3 结果。
- **G1**：渲染进程就绪后向主进程握手，主进程 10s 未收到判 FAIL。
- **G3**：主进程启动 2s 后检查可见、置顶、不抢焦点、在屏幕范围内，结果写入 `.gate.log`。
- **G4**：人工确认。可调用 `window.sidebarAPI.capture()` 生成 `sidebar-capture.png` / `panel-capture.png`（位于 userData 目录）作为截图证据。

任一门禁 FAIL，修复后从该层重跑。

## 打包 Windows 安装包

```bash
npm run dist:win
```

产物在 `release/`：

- `玻璃查询侧边栏-安装版-1.3.0.exe`（NSIS）
- `玻璃查询侧边栏-便携版-1.3.0.exe`（portable）

打包资源图标位于 `build/icon.png`。修改应用图标后重新打包即可。

## 常见问题

- **角标一直显示 `!`**：数据库连不上或 SQL 报错。打开配置中心 → 「数据库连接」→「测试连接」核对参数；鼠标悬停角标可读具体错误（错误信息会带上数据库名称，便于定位是哪个库）。
- **点击条目没反应**：该条没有可用链接。在配置中心「图标与查询」页检查跳转模板里的 `{列名}` 与结果列是否一致，或改用「链接列名」指向已返回完整 URL 的列；鼠标悬停在按钮上会提示缺哪一列。
- **按钮是灰的**：该行缺少模板所需变量（列不存在或值为空），补 SQL 字段或改用可空的备用链接。
- **玻璃效果不明显**：在「外观」页提高模糊值、降低整体不透明度或调整底色 alpha；Windows 上需开启系统透明效果。
- **图标数量太多放不下**：侧边栏图标区可滚动，也可以调小图标尺寸与间距。
- **保存按钮提示校验失败**：按左下角列出的问题逐项修改（常见为 id 重复、SQL 含非只读语句、必填项为空、图标引用了已删除的数据库）。
- **SQLite 文件选不到**：文件选择器默认只列 `.db/.sqlite/.sqlite3`，可直接改选「全部文件」；路径也可手填。
