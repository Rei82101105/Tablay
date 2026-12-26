# Tablay 开发与验证

[项目首页](../README.md) · [使用手册](user-guide.md) · [插件开发规范](plugin-development.md) · [本地插件管理器](local-plugin-manager.md)

## 构建与安装

用 Node.js 22 或更新版本在仓库根目录运行。构建不需要安装 npm 依赖，也不依赖旁边的 OmniSearch 仓库。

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
| `npm run build:example` | `dist/example/{浏览器}/`，仅此构建包含示例桌面插件 |

正式 Full ZIP 在 Windows 上生成，需要 .NET Framework 4.8 的 64 位编译器和壁纸助手所用系统组件。Full 的 `manifest.json`、可选的 `一键安装.exe` 和使用说明都位于 ZIP 根目录。Lite、Via 与本地工具包不分发可执行文件。

发布前运行 `python -B -X utf8 tests/full_release.py` 校验九个包、内嵌助手、回滚和卸载。运行 `python -B -X utf8 tests/full_package_browser.py` 用临时 Edge 和 Chromium 配置从 ZIP 加载扩展并核对 ID。两项验证都不会注册本机连接。桌面来源及增量更新另有 `tests/bookmark_sources.py`，使用隔离配置中的测试书签。

浏览器目录名为 `edge`、`chrome` 或 `firefox`。下面以完整版为例。精简版将路径中的 `dist/` 换成 `dist/lite/`，例如 `dist/lite/edge`。

- **Edge** 打开 `edge://extensions/`，在开发人员模式加载 `dist/edge` 文件夹。
- **Chrome** 打开 `chrome://extensions/`，在开发者模式加载 `dist/chrome` 文件夹。
- **Firefox 临时测试** 在地址栏打开 `about:debugging#/runtime/this-firefox`，点击「临时载入附加组件」，选择 `dist/firefox/manifest.json`，再按 Ctrl + T。重启浏览器后需要重新载入。正式版 Firefox 长期安装需要经 Mozilla 签名的 XPI。
- **Windows 独立测试窗口** 在已缓存 `web-ext@10.10.0` 的电脑上双击 `Firefox-Preview.cmd`，在新窗口按 Ctrl + T。脚本使用临时配置，本地构建并加载扩展，不提交审核。退出后测试配置会被清除。
- 直接打开 `dist/edge/index.html` 可以试用界面。文件预览不能使用浏览器默认搜索或管理原生书签，可在搜索框左侧手动选站点。

安装后会替换新标签页。若有其他新标签页扩展，请只启用希望使用的那个。暂停 Tablay 后可重新启用之前的扩展。旧版蓝格与 Tablay 的私有数据各自独立。

## 发布包

在 Node.js 22+ 和 Python 3.10+ 环境运行 `npm run build:release`。脚本只读取 `tools/kit-inputs.txt` 列出的交付文件，在临时目录检查插件的安装、移除和恢复，再从干净的目录构建。浏览器的个人配置、自选插件记录、README 截图都不会进入扩展包。

输出包含三个浏览器各自的 Full 和 Lite、两种 Via 主页、本地工具包，以及对应的 `SHA256SUMS.txt`。浏览器包解压后应直接看到 `manifest.json`，Via 包中应有 `Tablay.html`，工具包以 `Tablay/` 为根目录。校验文件列出本次构建的交付文件。发布前按该清单核对，避免带上之前手动放入目录的文件。

## 商店完整版与开发者签名

商店构建从审核过的文件清单在空目录中重新生成，忽略本地管理器的安装记录。缺少任何正式插件都会使打包失败。上传 ZIP 的根目录直接包含 `manifest.json`，包内保留可选的本机连接功能，Windows 助手随 GitHub Full 单独分发。商店审核和签名分别在 [Edge 加载项](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension) 和 [Chrome 应用商店](https://developer.chrome.com/docs/webstore/prepare) 完成。

如需保留自己的开发者签名，可用已安装的浏览器和现有项目密钥额外生成 CRX3。验证本地签名需要 Python 的 `cryptography` 包。密钥只交给本机浏览器，放在源码与分发目录之外。不要把密钥加入版本库或发布附件。

```powershell
python -B -X utf8 tools/package-kit.py --store --pack-with $BrowserExe --sign-key $PrivatePem
python -B -X utf8 tests/store_package.py
```

验证会核对 RSA 签名、扩展 ID、两份 ZIP 内的每个文件、插件清单和可选权限。本地签名不保证浏览器允许从商店外直接安装。在商店发布后，用实际扩展 ID 为本机助手授权。

构建商店版后，运行 `python -B -X utf8 tests/wallpaper_discovery.py edge chrome`。测试使用临时配置和生成的素材，覆盖拒绝授权、Steam 库扫描、原视频按需读取、另存、重载和撤销。Windows 上的 Edge 和 Chrome 仅在包含壁纸引擎时声明可选的 `file:///*` 权限。Firefox、纯内核和未安装该插件的自选版均不申请这项权限。

构建 Full 后，运行 `python -B -X utf8 tests/tile_drag_workflow.py` 验证转移、合并、重命名和图标复用。`python -B -X utf8 tests/bookmark_tile_folders.py` 使用临时书签核对合并和同步互不干扰。`python -B -X utf8 tests/desktop_bookmark_layout.py` 验证两种设置风格下的书签可见行数和搜索。

## 代码结构与测试

运行 `python -B -X utf8 tests/wallpaper_local.py`，用临时 Edge 和 Chromium 配置验证打包场景、散装项目、125% 显示缩放、切换、暂停、权限恢复和停用清理。需要 Playwright、浏览器和可用的 FFmpeg。所有测试素材均在临时目录生成，不连接个人壁纸库。内置渲染库采用 [WebWallGL 3.5.1](https://www.npmjs.com/package/webwallgl/v/3.5.1) 原始浏览器构建，授权文件在 `plugins/wallengine/vendor/`。

构建 Full 后，运行 `python -B -X utf8 tests/wallpaper_connection.py`。测试在临时 Edge 和 Chromium 配置中模拟已授权但当前页仍缺少本机接口的情况，验证助手缺失时的提示、重试与清理。测试使用不存在的助手名，无需安装 Wallpaper Engine。

新增桌面风格或功能前，先阅读[插件开发规范](plugin-development.md)。示例桌面通过单独的构建和测试验证，不进入常规发行包。所有可执行代码随扩展打包。

- `kernel/` 只依赖基础素材、基础搜索引擎和版本号。删除其他源目录的隔离测试会检查内核是否仍能独立构建。
- `tools/compose.cjs` 与 `tools/styles.cjs` 按选择组装代码与样式，`src/plugins.js` 校验清单，`src/host-model.js` 负责可选宿主的数据兼容。
- `src/boot.js` 在插件运行前确定本次加载范围，`src/lifecycle.js` 处理跨标签移除、恢复和导出清单。插件的入口、专属设置和资源在 `plugins/`。
- `tools/plugin-manager.cjs` 管理本地安装、依赖、校验和失败恢复。管理记录保存在浏览器加载目录以外。

`npm test` 运行 Node.js 测试。`npm run check` 会先构建两个常规版本，再运行 Node.js 测试。浏览器回归测试另需 Python、Playwright 和 Chromium。以下示例在双版本构建后运行，书签写入测试使用临时浏览器配置。

```sh
python -B -X utf8 tests/local_install.py
python -B -X utf8 tests/plugin_profiles.py --all --jobs 3
python -B -X utf8 tests/via_kernel.py
python -B -X utf8 tests/via_profiles.py
python -B -X utf8 tests/plugins.py extension
python -B -X utf8 tests/icon_rendering.py edge firefox
python -B -X utf8 tests/icons.py edge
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
