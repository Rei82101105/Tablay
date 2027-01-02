# Tablay 开发与验证

[项目首页](../README.md) · [使用手册](user-guide.md) · [插件开发规范](plugin-development.md) · [本地插件管理器](local-plugin-manager.md)

## 构建与安装

用 Node.js 22 或更新版本在仓库根目录运行。常规构建不需要安装 npm 依赖，也不依赖旁边的 OmniSearch 仓库。首次做类型检查先在源码目录运行 `npm ci`。开发依赖不会打进扩展。

### 从 0.8.1 验证 0.9.0

- 保留旧包，先运行 `npm run check`。新代码对同步协议、合并决策、请求频率、凭据存储及动态磁贴运行时进行严格类型检查。
- `npm run test:storage` 包含 WebDAV 两种版本管理方式、前台调度、会话失效和 5000 站点恢复。浏览器测试只连接本机临时服务，凭据为虚构数据。见[分层与离线测试](webdav-protocol.md)。
- `npm run test:interaction` 验证动图、轮播、静音视频、分组动效和本地书签搜索。需要 FFmpeg、Playwright、Edge 和 Chromium。重测时，先等浏览器并行任务退出再计时。
- 用 `npm run check:release -- --baseline <已解压的旧版Edge目录>` 完成构建、单测、浏览器回归和同条件的性能对比。打包后运行 `python -B -X utf8 tests/upgrade_books.py dist/release-v0.8.1 dist/release-v0.9.0` 验证原位升级。

### 从 0.8.0 验证 0.8.1

1. 将旧版 Edge Full 解压到独立目录，如 `dist/baseline/edge/`，确保该目录直接包含 `manifest.json`。保留该目录不动，在标准构建目录中使用完整插件组合。
2. 运行 `npm run check`。TypeScript 对 [tsconfig.json](../tsconfig.json) 列出的存储、插件运行时、壁纸采样、网站库和布局等模块启用严格检查，沿用 JS 和 JSDoc。然后构建并运行 Node 单元测试。
3. 配置 Python 3.10+、Playwright、psutil、Edge、Chrome、Playwright Chromium 与 FFmpeg。后台多页独立测量另需 `websocket-client`。发布前运行 `npm run check:release -- --baseline dist/baseline/edge`。它包含上一步、[分区存储、并发、隐私与备份往返](local-storage.md)、磁贴样式和长文件夹交互、全局动效与输入手势、三轮交替的[离线性能对照](performance.md)。测量时暂停其他重负载任务。
4. 标准构建完成后可按需运行 [浏览器验收组](../tests/quality_gate.py)。每组串行启动独立临时配置，最后汇总失败用例。
   - `npm run test:storage` 验证分区迁移和恢复，包括读取期间新开编辑窗、另一标签页已保存的冲突。
   - `npm run test:materials` 验证 125% 缩放、切换风格前后的位置、主题色和高对比度、玻璃明暗对比、长文件夹的键盘交互、缩略图清晰度及离线图标复用。用 `python -B -X utf8 tests/tile_materials.py edge --screenshots dist/qa/materials` 输出演示数据截图。
   - `npm run test:residency` 检查对话框、网页导航、书签库、图标、磁贴和视频在切换后的释放与恢复。还会[逐帧检查编辑操作](performance.md#编辑时的图标与输入)，并验证跨标签页保存冲突。视频素材由 FFmpeg 本地生成。多标签实测另见[后台驻留](performance.md#后台驻留)。
   - `npm run test:interaction` 验证设置、桌面、磁贴、搜索、书签和壁纸交互。包括中途反向拖动、只在松手时送达的坐标、图标回弹时立即框选、框选期间重绘、取消、失焦、中断动画和系统切换到减少动态效果。
5. `--baseline` 只用于磁贴性能对照。原地升级需要两版 Full ZIP，按[本机书签库回归](#本机书签库回归)验证扩展 ID、独立书签库、搜索和三个桌面的副本。
6. 默认的 JSON 备份往返测试使用当前 Full 和 Lite。`--legacy` 专门验证 0.7.29.1 的旧格式。将该版 Chrome Full 解压到 `dist/legacy-07291/chrome/`，确认其中直接包含 `manifest.json`，再运行 `python -B -X utf8 tests/portable_compat.py dist --legacy dist/legacy-07291`。退回到 0.7.x 前应导出配置，该系列无法直接读取新版的本机分区。

### 构建命令

| 命令 | 生成目录 |
| --- | --- |
| `npm run build` | 同时更新标准目录和精简版。标准目录已改为自选时保留当前选择 |
| `npm run build:full` | `dist/{浏览器}/`，首次生成完整版，后续沿用该目录的管理记录 |
| `npm run build:lite` | `dist/lite/{浏览器}/` |
| `npm run build:core` | 同 `build:lite`，不需要可选插件代码 |
| `npm run build:via` | `dist/via/`，Via 标准版 HTML 和用户脚本 |
| `npm run build:via-core` | `dist/via-core/`，独立 HTML 和用户脚本 |
| `npm run plugins` | 文字版安装管理器，默认管理 `dist/installed/edge/` |
| `npm run build:kit` | 用 Python 3.10+ 生成本地管理器 ZIP、四个纯内核 ZIP 和 SHA-256 校验文件。打包前在临时目录验证装卸 |
| `npm run build:release` | 在临时目录从工具包重建 Full、Lite、Via、Via 极简版和本地工具包，输出到 `dist/release-v<版本号>/` |
| `npm run build:store` | 单独构建 Edge 和 Chrome 的商店版 Full，生成 `dist/store-v<版本号>/` 下的两份上传 ZIP 和校验清单 |
| `node build.cjs --store` | 生成供本机测试加载的商店版目录 `dist/store/edge/` 和 `dist/store/chrome/` |
| `npm run build:example` | `dist/example/{浏览器}/`，仅此构建包含示例桌面插件 |

Full ZIP 的根目录包含 `manifest.json` 和 `使用说明.txt`。所有浏览器版本都直接从扩展文件构建。

发布前运行 `python -B -X utf8 tests/full_release.py` 校验九个包的内容、权限声明和文件摘要。运行 `python -B -X utf8 tests/full_package_browser.py` 用临时 Edge 和 Chromium 配置从 ZIP 加载扩展并核对 ID、首次打开的壁纸页和可选权限。桌面来源及增量更新另有 `tests/bookmark_sources.py`，使用隔离配置中的测试书签。

### 界面语言

- 配置字段 `language` 支持 `system`（默认）、`zh` 和 `en`。新安装和未设置过语言的配置跟随浏览器语言，也可以在 **设置 → 主页外观 → 界面语言** 中明确选择。读取、校验、保存和备份往返都沿用现有配置模型。
- `kernel/controls.js` 的 `languageRow()` 是 Full 与 Lite 共用的设置控件；`kernel/app.js` 和 `src/app.js` 在每次重绘时调用 `I18n.apply(state.language)`。语言模块不修改站点、书签、文件夹、壁纸或用户输入。
- `kernel/i18n.js` 只负责解析语言、查询目录、日期名称、动态计数规则和 DOM 本地化。界面源码继续使用中文文案，渲染后的文本和 `title`、`aria-label`、`placeholder` 等属性按英文目录替换；目录中不存在的文案保留原文。
- `kernel/i18n-en.js` 是英文目录。`TABLAY_EN_CURATED` 保存校对过的产品术语，其余条目由界面文案生成。新增可见中文文案时补目录；带数量或用户值的句子在 `kernel/i18n.js` 的规则中处理。站点名称、文件夹名称、书签标题、壁纸项目标题等用户内容通过跳过选择器保持原样。
- OmniSearch 的网页侧栏和搜索浮层运行在独立的隔离环境与 Shadow DOM 中。主界面把语言偏好同步到 `chrome.storage.local` 的 `tablay.language`；`omni-build.cjs` 把同一套目录和运行时以 `TABLAY_I18N_SCOPED` 模式编入 `omni/content.js` 与 `omni/options.js`，只调用 `I18n.bind(shadowRoot)`，不扫描宿主网页。
- `tests/i18n.test.cjs` 校验语言解析、日期名称、动态计数和配置往返；构建后运行 `python -B -X utf8 tests/language_switch.py`，用真实 Edge 和 Chromium 检查设置、系统默认、语言持久化、存储同步和 OmniSearch Shadow DOM。

### README 截图

在标准 Full 构建后运行 `python -B -X utf8 tests/readme_screenshots.py`。脚本从 v0.9.5 的实际界面生成 `docs/images/readme/en/` 和 `docs/images/readme/zh/` 两套截图，分别使用英文和中文界面，并配套对应的站点名、文件夹、搜索词、书签和时间。浏览器配置与时间固定在独立的离线演示环境中，不读取个人资料；测试夹具只为截图书签管理临时预授权书签权限。可加 `--language en --only tiles` 只重拍一张。

### 本机书签库回归

备齐两版发布包后可运行 `python -B -X utf8 tests/upgrade_books.py dist/release-v0.8.0 dist/release-v0.8.1`。两个目录各需一份 `Tablay-Full-*-edge.zip` 和一份 `Tablay-Full-*-chrome.zip`。旧版需已支持独立书签库。测试在临时浏览器配置中导入示例并复制到三个桌面，原路径替换扩展后核对扩展 ID、原始库、三份副本、极简模式搜索和收藏夹权限。

1. 运行 `node --test tests/book-file-formats.test.cjs tests/file-books.test.cjs` 检查解析、目录选择、来源隔离和持久化。
2. 依次运行 `node build.cjs --full`、`node via-build.cjs` 和 `python -B -X utf8 tests/file_books.py`。测试使用临时扩展和 Via 网页，覆盖无收藏权限导入、多库搜索、撤销、恢复配置和空间不足时的回滚。
3. 可选的大样本测试使用 [rockyflux/Bookmarks 的 packs](https://github.com/rockyflux/Bookmarks/tree/master/packs) 中的书签 HTML。将下表所列样本放入 `dist/fixtures/`，运行 `python -B -X utf8 tests/file_books.py --public`。测试对照具体快照的有效链接数和目录数，上游更新后应重新核对。样本不随安装包分发。

| 文件名 | 书签集 | 网站数 | 目录数 |
| --- | --- | ---: | ---: |
| public0.html | 无知书签 20261104 | 42,947 | 6,738 |
| public1.html | 奶酪书签 | 5,419 | 270 |
| public2.html | 软件 | 4,757 | 422 |
| public4.html | 学习 | 2,403 | 132 |
| public5.html | 在线工具 | 1,922 | 167 |

### 手动安装与预览

浏览器目录名为 `edge`、`chrome` 或 `firefox`。下面以完整版为例。精简版将路径中的 `dist/` 换成 `dist/lite/`，例如 `dist/lite/edge`。

- **Edge** 打开 `edge://extensions/`，在开发人员模式加载 `dist/edge` 文件夹。
- **Chrome** 打开 `chrome://extensions/`，在开发者模式加载 `dist/chrome` 文件夹。
- **Firefox 临时测试** 在地址栏打开 `about:debugging#/runtime/this-firefox`，点击「临时载入附加组件」，选择 `dist/firefox/manifest.json`，再按 Ctrl + T。重启浏览器后需要重新载入。正式版 Firefox 长期安装需要经 Mozilla 签名的 XPI。
- **Windows 独立测试窗口** 在已缓存 `web-ext@10.10.0` 的电脑上双击 `Firefox-Preview.cmd`，在新窗口按 Ctrl + T。脚本使用临时配置，本地构建并加载扩展，不提交审核。退出后测试配置会被清除。
- 直接打开 `dist/edge/index.html` 可以试用界面，可在搜索框左侧手动选站点。文件预览无法验证浏览器默认搜索、原生书签管理、扩展权限和实时场景播放。

避免在多个标签页同时编辑同一工作区。保存前会检查版本，但极接近的两次提交仍可能互相覆盖，详见[恢复边界和并发](local-storage.md#恢复边界和并发)。

安装后会替换新标签页。若有其他新标签页扩展，请只启用希望使用的那个。暂停 Tablay 后可重新启用之前的扩展。旧版蓝格与 Tablay 的私有数据各自独立。

## 发布包

在 Node.js 22+ 和 Python 3.10+ 环境运行 `npm run build:release`。脚本只读取 `tools/kit-inputs.txt` 列出的交付文件，在临时目录检查插件的安装、移除和恢复，再从干净的目录构建。浏览器的个人配置、自选插件记录、README 截图都不会进入扩展包。

输出包含三个浏览器各自的 Full 和 Lite、两种 Via 主页、本地工具包，以及对应的 `SHA256SUMS.txt`。浏览器包解压后应直接看到 `manifest.json`，Via 包中应有 `Tablay.html`，工具包以 `Tablay/` 为根目录。校验文件列出本次构建的交付文件。发布前按该清单核对，避免带上之前手动放入目录的文件。

## 商店完整版与开发者签名

商店构建从审核过的文件清单在空目录中重新生成，忽略本地管理器的安装记录。缺少任何正式插件都会使打包失败。上传 ZIP 的根目录直接包含 `manifest.json`，本地壁纸功能与 GitHub Full 一致。商店审核和签名分别在 [Edge 加载项](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension) 和 [Chrome 应用商店](https://developer.chrome.com/docs/webstore/prepare) 完成。

生成并验证上传包时，依次运行 `npm run build:store` 和 `python -B -X utf8 tests/store_package.py`。验证程序从 `dist/store-v<版本号>/` 读取 ZIP 和校验清单，核对摘要、插件、权限、场景渲染器和许可。

如需保留自己的开发者签名，可用已安装的浏览器和现有项目密钥额外生成 CRX3。验证本地签名需要 Python 的 `cryptography` 包。密钥只交给本机浏览器，放在源码与分发目录之外。不要把密钥加入版本库或发布附件。

```powershell
python -B -X utf8 tools/package-kit.py --store --pack-with $BrowserExe --sign-key $PrivatePem
python -B -X utf8 tests/store_package.py
```

校验清单中有 CRX3 时，验证程序还会核对 RSA 签名、扩展 ID 和对应 ZIP 内的每个文件。本地签名不保证浏览器允许从商店外直接安装。

### 验证自动查找壁纸

在 Windows 上准备 Edge、Playwright Chromium 和 FFmpeg。在仓库根目录依次执行以下命令。上传包在临时目录中构建，`npm run build:store` 不会更新此测试读取的 `dist/store/`。跳过第一步可能误测旧版。

```powershell
node build.cjs --store
python -B -X utf8 tests/wallpaper_discovery.py edge chrome
```

测试使用临时配置和生成的素材，覆盖拒绝授权、Steam 库扫描、原视频按需读取、另存、重载和撤销。Edge 和 Chrome 仅在包含壁纸引擎时声明可选的 `file:///*` 权限。Firefox、纯内核和未安装该插件的自选版均不申请这项权限。

## 磁贴桌面与书签

构建 Full 后，运行 `python -B -X utf8 tests/tile_drag_workflow.py` 验证转移、合并、重命名和图标复用。`python -B -X utf8 tests/bookmark_tile_folders.py` 使用临时书签核对合并和同步互不干扰。`python -B -X utf8 tests/desktop_bookmark_layout.py` 验证两种界面风格下的书签可见行数和搜索。

另运行 `npm run build:via`，再用 `python -B -X utf8 tests/tile_drop_geometry.py edge extension via` 检查 125% 缩放下的实际拖放、取消、合并和撤销。测试在两种界面风格下模拟侧栏占用宽度和窄屏，还会在 Via 页面上模拟触摸拖放。

### 对照磁贴性能

安装 Playwright 和 psutil，准备一份带多级文件夹的本地 HTML 书签。在同一台设备上，将两个版本的 Full ZIP 分别解压到独立目录，交替运行下列命令。测试使用临时、离线的 Edge 配置，输出汇总数据。可加 `--chromium` 测试 Chromium。

```powershell
python -B -X utf8 tests/tile_performance.py bookmarks.html --build dist/previous-edge
python -B -X utf8 tests/tile_performance.py bookmarks.html --build dist/edge
python -B -X utf8 tests/tile_performance.py bookmarks.html --build dist/edge --raw --warm-art
python -B -X utf8 tests/tile_performance.py bookmarks.html --build dist/edge --raw --warm-art --cycles 150
```

先核对两个版本的 `total_pins`。测试在复制时统一过滤导出分隔线，用同一个操作展开全部文件夹。打开耗时从调用开始，计至连续两个动画帧回调完成。每次运行重开三次，记录中位数。长距离滚动采用 25 次等距跳转，每次停留 100 毫秒。连续滚动每帧移动 60 像素，跳过预热帧后取 120 个帧间隔。渲染进程由新标签页主帧定位。Windows 的 `private_MiB` 为进程私有字节，`uss_MiB` 为独占驻留内存。只有标注回收或空闲的内存采样才会主动请求垃圾回收。不同机器、缩放和浏览器版本的绝对数值不宜直接对比。

最后两条命令仅用于 0.7.28 及兼容版本。`--raw` 将含分隔链接的原始数据直接交给桌面。`--warm-art` 按域名写入不同的 96 像素模拟图标，检查图片解码开销和滚动末帧可见图标。用 `tests/icon_bulk.py` 单独验证图标去重、离线命中、像素和双向滚动。两项测试都不能用来估计真实网站的取图成功率。

`--cycles 150` 改测长时间使用。每轮打开磁贴、跳转八次再关闭，每十五轮重复相同路线。观察 `open`、`closed` 的实际内存和 `reclaimed` 的回收后内存，同时检查 JS 堆、节点数及监听器是否持续增长。

### 磁贴工坊回归

在 Full 的离线测试配置中，`python -B -X utf8 tests/workshop_session.py edge` 验证工坊多选、撤销、长列表、存储失败和跨标签页保存。下面的脚本使用相同的浏览器参数。

| 脚本 | 检查内容 |
| --- | --- |
| `tests/tile_workshop.py` | 单枚和批量应用、连续导出、配置备份与来源隔离 |
| `tests/workshop_drop.py` | 拖放文件、输入色值和切换编辑对象时的历史记录 |
| `tests/workshop_icons.py` | 描摹效果、透明度、旧素材包兼容和 200 枚图标往返 |
| `tests/workshop_intent.py` | 保留手动设置、导出后撤销、工坊和桌面的独立历史记录 |
| `tests/tiles_integrity.py` | 文件夹、名称、大小和磁贴布局 |
| `tests/theme_surfaces.py` | 自定义颜色、选中状态、浮层和控件焦点。完整覆盖还需构建 Lite 和 Via |
| `tests/ui_motion.py` | 在中间帧检查面板方向和尺寸、切换时的高亮、关闭后立即重开、两种界面风格、插件内部界面和减少动态效果 |
| `tests/motion.py` | 检查桌面切换、文件夹开合的起点与终点、反向操作以及首屏加载 |

公共动效定义在 `kernel/motion.js` 和 `kernel/motion.css`。按下反馈用 85 毫秒，颜色变化用 140 毫秒，浮层收起用 160 毫秒，选中项移动用 210 毫秒，大面板展开用 280 毫秒。插件样式从宿主继承 `--ui-press`、`--ui-tint`、`--ui-exit`、`--ui-move` 和 `--ui-open`。连续拖动时直接跟随指针，松手后再过渡。新增交互同时检查系统减少动态效果和应用内开关，避免把壁纸或媒体动画加入界面动效的清理流程。

构建 Chrome Full 后，运行 `python -B -X utf8 tests/workshop_bookmarks.py` 验证书签更新期间的编辑与取消，运行 `python -B -X utf8 tests/tile_rename_sync.py` 检查多标签页重命名与冲突处理。两项都使用临时扩展配置。

## 代码结构与测试

### 本地场景和渲染器

先运行 `npm run build:full`，确认 `dist/edge/` 和 `dist/chrome/` 都含有 `plugins/wallengine/scene.html`。如果标准目录沿用了未安装壁纸引擎的自选记录，可在干净的源码副本中验证。

运行 `python -B -X utf8 tests/wallpaper_local.py`，用临时 Edge 和 Chromium 配置验证打包场景、散装项目、125% 显示缩放、切换、暂停、权限恢复、旧版封面恢复和停用清理。需要 Playwright、浏览器和可用的 FFmpeg。所有测试素材均在临时目录生成，不连接个人壁纸库。

验证主题色跟随壁纸时，再构建 Lite 并运行 `python -B -X utf8 tests/accent_wallpaper.py edge lite-edge`。测试检查静态图、视频、暂停、不可读素材和切回手动颜色后停止采样。Full 启用壁纸引擎时还会检查当前播放的项目。

内置渲染库基于 [WebWallGL 3.5.1](https://www.npmjs.com/package/webwallgl/v/3.5.1)。桌面扩展选入壁纸引擎时，`tools/scene-adapter.cjs` 核验 `plugins/wallengine/runtime/` 中的播放器及许可并离线复制。Via 不打包该渲染器。只有从上游源码重建播放器才需要 Node.js 24+ 和 `tools/webwallgl/` 下的独立开发依赖。

更新渲染库时，按[场景适配器维护说明](scene-adapter.md)从固定提交重建，复查 `tools/webwallgl/tablay.patch` 中的时间、声音、图层和贴图适配。更新离线成品后，重新构建 Full，运行 `python -B -X utf8 tests/scene_renderer.py` 和上面的本地场景测试。最后重新生成并验证商店上传包。

运行 `python -B -X utf8 tests/wallpaper_controls.py edge chrome` 可验证作者选项筛选、音频共享生命周期、桌面框选和点击。测试使用合成信号与临时配置，不请求真实屏幕或麦克风。新增脚本适配应只读取明确识别的数据和参数，在 `tests/wallpaper_*.test.cjs` 中覆盖识别、未知输入和禁用状态。场景页面保持独立源，禁止将项目脚本当作代码执行。

需要在已授权的本地场景库回归时，先运行 `node build.cjs --full`，再运行 `python -B -X utf8 tests/wallpaper_compat.py "本地场景库目录"`。只读取指定文件夹或其直接子目录中的 `project.json` 与 `scene.pkg`。测试在离线临时 Chromium 中静音检查首帧、场景报错和过于单一的画面，只输出目录名及统计，不保存截图。纯色项目需要人工复核。

对已知昼夜配色差异显著、设为自动切换的场景，使用 `python -B -X utf8 tests/wallpaper_compat.py --day-night "场景目录一" "场景目录二"`。只在场景内模拟 10 点、22 点和重新回到 10 点的光照，比较昼夜差异与白天两次测量的波动。首帧和配色检查无法验证全部特效与交互，仍需为具体绑定提供单独的行为测试。

### 插件与浏览器回归

新增桌面风格或功能前，先阅读[插件开发规范](plugin-development.md)。示例桌面通过单独的构建和测试验证，不进入常规发行包。所有可执行代码随扩展打包。

- `kernel/` 只依赖基础素材、基础搜索引擎和版本号。删除其他源目录的隔离测试会检查内核是否仍能独立构建。
- `tools/compose.cjs` 与 `tools/styles.cjs` 按选择组装代码与样式，`src/plugins.js` 校验清单，`src/host-model.js` 负责可选宿主的数据兼容。
- `src/boot.js` 在插件运行前确定本次加载范围，`src/lifecycle.js` 处理跨标签移除、恢复和导出清单。插件的入口、专属设置和资源在 `plugins/`。
- `tools/plugin-manager.cjs` 管理本地安装、依赖、校验和失败恢复。管理记录保存在浏览器加载目录以外。

`npm test` 只运行 Node.js 测试。以下示例先用 `npm run check` 做严格类型检查、构建桌面标准版和 Lite、运行单元测试，再单独构建 Via。运行完整列表需要 Python、Playwright、系统安装的 Edge 和 Chrome，以及 Playwright 的 Chromium 和 Firefox。

使用 `tests/integration.py` 中 `isolated` 的测试在 `extension` 目标下用临时 Chromium 配置加载扩展。`edge`、`chrome` 和 `firefox` 目标打开对应的 HTML 文件，`via` 用 Edge 打开 `dist/via/Tablay.html`。书签写入测试使用临时浏览器配置。

```sh
npm run check
npm run build:via
npm run build:via-core
python -B -X utf8 tests/common_materials.py edge lite-edge via via-core
python -B -X utf8 tests/start_materials.py edge via
python -B -X utf8 tests/local_install.py
python -B -X utf8 tests/plugin_profiles.py --all --jobs 3
python -B -X utf8 tests/via_kernel.py
python -B -X utf8 tests/via_profiles.py
python -B -X utf8 tests/plugins.py extension
python -B -X utf8 tests/suggestions.py edge extension
python -B -X utf8 tests/search_interactions.py edge extension lite-edge via
python -B -X utf8 tests/ui_motion.py edge chrome extension lite-edge via
python -B -X utf8 tests/motion.py edge extension
python -B -X utf8 tests/caret_browsing.py
python -B -X utf8 tests/free_resize.py edge extension via
python -B -X utf8 tests/icon_rendering.py edge firefox
python -B -X utf8 tests/icons.py edge
python -B -X utf8 tests/import_icons.py edge chrome
python -B -X utf8 tests/icon_bulk.py edge 4096
python -B -X utf8 tests/tile_scale.py edge extension firefox
python -B -X utf8 tests/setting_details.py
python -B -X utf8 tests/clock_typography.py
python -B -X utf8 tests/wallpaper_resolution.py
python -B -X utf8 tests/brand.py extension lite-extension
python -B -X utf8 tests/standalone_bookmarks.py chrome
python -B -X utf8 tests/directory.py extension live
python -B -X utf8 tests/widget_scope.py extension
python -B -X utf8 tests/tile_desktop.py extension via
python -B -X utf8 tests/tile_free_move.py extension via
python -B -X utf8 tests/tile_group_motion.py extension via
python -B -X utf8 tests/tile_motion_boundaries.py extension via
python -B -X utf8 tests/tile_switch.py extension via
python -B -X utf8 tests/tile_start.py extension via
python -B -X utf8 tests/tile_start_preferences.py extension via
python -B -X utf8 tests/desktop_shortcut.py extension via
python -B -X utf8 tests/mobile.py edge
python -B -X utf8 tests/folder_theme.py edge
python -B -X utf8 tests/via_mobile.py
python -B -X utf8 tests/via_bookmarks.py
python -B -X utf8 tests/via_back.py
npm run build:example
python -B -X utf8 tests/community.py extension
```

## 资源与历史记录

- [0.3.1 优化清单与验收记录](optimization-backlog.md)和[极简模式启动测试](startup-performance.md)。

- `assets` 包含来自 OmniSearch 5.6.1（6be949c）及本地体验版的离线快照。579 个搜索入口、200 个组预设。GitHub 使用[官方矢量站点图标](https://github.githubassets.com/favicons/favicon.svg)。图标权利属于相应权利人，BewlyCat 图标声明见 [icon-license.txt](../assets/icon-license.txt)。
- 详见 [0.2.0 验证记录](validation-0.2.0.md)、[0.1.0 验证记录](validation.md)、[设计草案](Tablay-产品设计草案-v0.1.md) 和 [开发路线图](Tablay-开发路线图-v0.2.md)。

当前是本地开发版，尚未上架。跨设备同步与在线扩展暂未实现。

## 交互设计参考

- [Firefox 新标签页](https://support.mozilla.org/en-US/kb/customize-items-on-firefox-new-tab-page)把快捷方式的操作放在项目旁边，[Vivaldi 起始页](https://help.vivaldi.com/desktop/navigation/start-page/)可以通过搜索框图标切换引擎。Tablay 把编辑也放在引擎旁，页面管理则放在分页圆点上，空白处只保留常用操作。
- [iPhone 主屏](https://support.apple.com/en-la/108307)支持拖到边缘新建页面，[Pixel 主屏](https://support.google.com/pixelphone/answer/2781850?hl=en)支持触摸拖放和分组。Tablay 在编辑时提供两端预览，点击加号才创建空页。停留让位和第二指翻页用于减少反复切换工具。
