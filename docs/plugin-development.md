# Tablay 插件开发规范 · API v1

本规范适用于 0.7.0。社区入口支持本地打包的桌面风格。可通过[本地管理器](local-plugin-manager.md)安装、卸载和更新，也可在新标签页设置中控制启停。新增代码需要先通过仓库审查和构建。线上市场、远程安装、第三方代码隔离均未开放。

## 试跑第一个桌面

1. 在仓库根目录执行 `npm run build:example`。在独立浏览器配置中加载 `dist/example/edge` 或 `dist/example/chrome`。
2. 打开「设置 → 插件管理」，启用「阅读清单」。在「主页外观」顶部选择它，再从右键菜单切回极简模式。未启用的桌面没有切换入口。
3. 已有 Python 和 Playwright 测试环境时，运行 `python -B -X utf8 tests/community.py edge extension` 验证加载、切换、重载和卸载。
4. 开发自己的风格时，把 [示例目录](../examples/reading) 复制到 `plugins/community/<id>/`，修改清单和渲染函数。将 ID 加入 [构建列表](../plugins/community/enabled.json)，例如保留默认磁贴并添加 `["tiles","reading"]`。执行 `npm run check`，检查 `dist/edge/plugin-catalog.json` 和实际主页。常规构建默认收录 `tiles`，插件默认关闭。示例构建与正式包分开。

## 清单

每个目录包含 UTF-8 的 `manifest.json` 和 `desktop.js`。以 [完整清单](../examples/reading/manifest.json) 为准。禁止额外字段。

| 字段 | 规则 |
| --- | --- |
| `id` | 与目录名一致，匹配 `^[a-z][a-z0-9]{1,31}$`，不可占用系统、已有插件或原型属性名。发布后保持稳定 |
| `apiVersion`、`version` | 接口版本为数字 1。插件版本使用三段数字，如 `1.0.0` |
| `name`、`author` | 插件独立名称和作者。名称会同时出现在插件管理、设置侧栏和桌面切换入口 |
| `type` | 社区桌面填「界面」。构建器以 ID 生成布局标识和默认关闭的开关 |
| `symbol` | `grid`、`book`、`layout`、`globe`、`star`、`folder` 之一 |
| `tint` | `blue`、`purple`、`indigo`、`amber`、`slate` 之一 |
| `about`、`keywords`、`removal` | 简介、搜索关键词、卸载影响。与名称一样使用非空纯文本，每项不超过 300 字符，不含尖括号、& 或双引号 |
| `requires` | 可选的必要依赖 ID 数组，通常用 `[]`。构建拒绝重复、缺失或成环的依赖 |

## 桌面接口

`desktop.js` 定义同步函数 `function render({root, sites, open, signal})`。见 [阅读清单](../examples/reading/desktop.js)。渲染器仅在当前风格挂载时执行。切换、重新绘制或卸载时，宿主会先中止信号，再执行可选的同步清理函数，最后移除容器。

- 仅在 `root` 中创建界面。用 `textContent` 展示站点名，提供空状态、键盘操作和窄屏布局。
- `sites` 是按桌面及文件夹顺序展开的只读快照，每项含 `uid`、`name`、`url`。同一网址可以出现多次。快照不包含原生书签树和已隐藏的项。
- `tree` 提供只读页面与文件夹层级，`drawIcon(parent, uid)` 渲染本地图标。`data` 为该插件的布局字符串，调用 `change(raw)` 保存，返回 `false` 时恢复上一次布局。请仅保存项目 ID 和布局参数，读取时验证内容。
- 可选的 `desktop.css` 在桌面挂载时载入，样式须限定在该布局内。`render.settings` 可提供独立设置。设置页可在自行预览时用 `change(raw, {refresh:false})` 保存，避免重建桌面。桌面渲染器可用 `motion()` 检查动效偏好。参见[磁贴桌面](../plugins/community/tiles/desktop.js)。
- 由用户点击触发 `open(uid)` 在当前标签页打开网站。宿主忽略编辑模式、过期会话及未知标识的请求。
- `render` 可直接返回清理函数，也可返回包含可选方法 `enter`、`leave`、`reopen` 和 `cleanup` 的对象。切换进入时 `enter()` 启动动效。离开时宿主会等待 `leave()` 返回的 Promise。用户在离开途中切回时，`reopen()` 可恢复当前界面并返回 `true`，此时宿主保留原有节点。清理时要结束未完成的动画并确保 Promise 能结束。
- 事件监听使用 `{signal}`。计时器和观察器应在返回的清理函数中停止。异步回调先检查 `signal.aborted`。同步渲染失败会退回极简模式。
- 渲染器和扩展页面共享执行环境。接口约束无法阻止恶意代码。审查时拒绝远程脚本、动态执行、直接读写宿主状态和向外发送用户数据。备份只能携带数据，不能决定加载什么代码。

## 内置模块边界

| 模块 | 职责 |
| --- | --- |
| 极简主页 | 基础搜索、联想、壁纸、标志组件、布局与备份。两个版本共用 |
| 手机桌面、网页导航 | 独立的布局入口和设置页，共用本地网址树。旧 ID `full` 对应手机桌面，布局值为 `tablet`。网页导航使用 `directory` |
| 书签管理 | 单独请求授权并管理浏览器原件。复制到桌面需要可用布局，双向同步页由网页导航提供。两个桌面都卸载后，书签管理仍然可用 |
| 时钟与日期、OmniSearch、背景音乐 | 独立组件或功能，分别管理显示、快捷键及播放器资源 |

## 从源码到安装目录

1. [独立内核](../kernel/build.cjs)只读取 `kernel/`、版本和基础图标。传给 [buildProfile](../build.cjs) 的 `plugins` 是空数组时直接走这个入口。内核保存配置时原样保留未知的用户字段，无须知道插件名称。
2. 内置插件名登记在 [builtins.json](../plugins/builtins.json)。各自的 `plugins/<id>/manifest.json` 提供名称、版本、开关默认值和必要依赖。桌面还需声明唯一的 `layout`。[注册表](../src/plugins.js)进行校验和依赖排序。
3. 在 [组装器](../tools/compose.cjs) 中把独有的脚本、样式、模型、图标与权限绑定到该插件。仅当有实际使用方时才加入共享代码。[共享条件](../src/profile-features.js)同时用于构建和启动。不要在内核中导入插件或读取插件目录。
4. 内置模块在自己的 `settings.js` 调用 [registerPlugin](../src/plugin-settings.js) 提供设置及可选的同步、渲染和移除函数。自主适应容器的布局可以声明 `responsive: true`。社区桌面通过 [宿主](../src/desktop-host.js) 接入。只让宿主调用已经装入的功能。
5. 用 [管理器](../tools/plugin-manager.cjs) 生成目录。选择 JSON 只允许声明插件 ID。路径、可执行代码和权限均由本地审查过的构建逻辑确定。新文件进入离线安装包时，请同步更新 [打包白名单](../tools/kit-inputs.txt)。

调整内置网站时，请同步更新 [站点 ID 索引](../src/site-ids.json)。只安装时钟等轻量插件时，它用于校验已保存的网址引用，不需要加载图标和搜索模板。基础搜索引擎单独保存在 [内核数据](../kernel/basic.json)，修改后运行 `node --test tests/kernel.test.cjs tests/profiles.test.cjs` 核对与目录的一致性。

隔离构建时请传入一个空目录的绝对路径。

```js
const fs = require('node:fs')
const path = require('node:path')
const {buildProfile} = require('./build.cjs')
const dir = fs.mkdtempSync(path.resolve('tablay-preview-'))
buildProfile({dir, browser: 'edge', plugins: ['clock', 'tiles']})
```

## 生命周期与验收

- 安装与启用分别记录。重装默认关闭，保留个人数据。停用前置会停用依赖方，卸载前置会连带卸载依赖方。仅在缺失前置就完全无法工作时声明依赖。
- 当前桌面停用或卸载后回到极简模式。其他已启用桌面应继续可选。卸载功能时清理监听、定时器、页面入口与悬浮层，避免旧标签页继续执行。卸载不可删除个人书签、布局和歌单。
- **页面移除**会保存状态、调用清理逻辑、重载当前和其他已打开的新标签页。下一次启动只执行仍保留的插件。可在「已移除」里恢复仍保留在磁盘上的插件。
- **本地卸载**会在同级临时目录组装并校验新版本，再替换目标目录。声明的权限、后台、脚本和样式跟随当前选择。目录外的安装记录用于校验和恢复，显式重装会更新安装标识。导入备份不能替换本机安装状态。
- 为新插件在 `tests/plugin_profiles.py` 中登记界面与文件断言，执行 `python -B -X utf8 tests/plugin_profiles.py --all`。同时检查只装这一个、只缺这一个、空列表和明确重装四种情形。
- 提交前运行 `npm run check`、`python -B -X utf8 tests/editions.py` 和相关交互用例。桌面应验证两个内置桌面均卸载、无站点、重复网址、跨标签页变更、切回极简模式和重装。涉及浏览器原件的测试必须使用隔离配置和测试书签。

## 内置组件的显示与恢复

0.4.2 起，内置组件通过 [Widgets.register](../src/widgets.js) 登记稳定的 `id`、名称 `name`、图标 `symbol`、根节点选择器 `selector` 和可用性函数 `available`。默认由宿主设置节点的 `hidden` 属性。需要特殊渲染的组件提供 `apply(visible)`，自行处理可见状态。组件注册接口供仓库内模块使用，社区桌面仍按上面的 API v1 接入。

宿主在编辑模式提供右键移除和恢复入口。显示偏好以布局和组件 ID 保存。隐藏不改插件开关，不删用户数据。参与占位的组件还应在隐藏时释放空间，并暂停无用工作。请验证切换布局、重载、撤销和恢复，回归命令为 `python -B -X utf8 tests/layout_items.py`。
