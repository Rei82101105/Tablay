# Tablay 插件开发规范 · API v1

适用于 Tablay 0.8.1。开发一个可切换的桌面只需要清单和同步渲染函数。需要扩展权限、后台服务或自定义备份钩子的功能须在源码仓库内集成，见下文「仓库内置模块」。

所有代码都经过本地选择和构建，与扩展页面共享执行环境。只加载自己审查过的代码。不要引入远程脚本、动态执行、外发用户数据或由备份指定的可执行内容。当前没有第三方代码隔离或在线插件市场。

## 从示例开始

在独立的源码副本或本地工具包的 `Tablay/` 中使用 Node.js 22+。以下构建不需要安装 npm 依赖。浏览器请使用独立测试配置。

1. 运行 `npm run build:example`。加载 `dist/example/edge`、`dist/example/chrome`，或在 Firefox 临时加载 `dist/example/firefox/manifest.json`。
2. 在「设置 → 插件管理」启用「阅读清单」，到「主页外观」选择它。重载后从右键菜单切回极简模式。此构建的社区目录固定为 [examples/reading](../examples/reading)，开发自己的桌面时改用下面的构建。
3. 把示例目录复制到 `plugins/community/reading/`。在 [enabled.json](../plugins/community/enabled.json) 中写入 `["tiles","reading"]`。换名字时同时改目录、清单 ID、列表和下面的构建参数。
4. 将以下内容保存为根目录的 `preview.cjs`，执行 `node preview.cjs`。用 Edge 加载输出的全新目录，检查 `plugin-catalog.json` 和桌面开关。这个构建只有阅读清单及其必要依赖，可发现对默认桌面或书签插件的意外依赖。

```js
const fs = require('node:fs')
const path = require('node:path')
const {buildProfile} = require('./build.cjs')
const dir = fs.mkdtempSync(path.resolve('tablay-preview-'))
buildProfile({dir, browser: 'edge', plugins: ['reading']})
console.log(dir)
```

[buildProfile](../build.cjs) 要求绝对路径、现有空目录，支持 `edge`、`chrome`、`firefox`。空列表 `plugins: []` 走[独立内核](../kernel/build.cjs)。每次运行此示例都会产生一个新目录，扩展 ID 和存储空间可能随路径改变。正式安装、更新、恢复原目录请使用[本地管理器](local-plugin-manager.md)。可以先用 `node tools/plugin-manager.cjs install reading --preview` 查看安装计划。

## 清单与依赖

每个社区桌面使用 UTF-8 的 [manifest.json](../examples/reading/manifest.json)、[desktop.js](../examples/reading/desktop.js) 和可选的 `desktop.css`。禁止额外清单字段。[构建器](../community-build.cjs) 为社区桌面生成布局 ID 和 `addon<id>` 开关。

| 字段 | 规则 |
| --- | --- |
| `id` | 与目录名一致，匹配 `^[a-z][a-z0-9]{1,31}$`。不得占用已有插件、系统、原型属性或共享条件名。发布后保持稳定 |
| `apiVersion`、`version` | 接口版本为数字 1。插件版本使用三段数字字符串，如 `"1.0.0"` |
| `name`、`author`、`type` | 名称和作者均为非空字符串。名称会出现在管理页和桌面切换入口。类型填「界面」 |
| `symbol` | `grid`、`book`、`layout`、`globe`、`star`、`folder` 之一 |
| `tint` | `blue`、`purple`、`indigo`、`amber`、`slate` 之一 |
| `about`、`keywords`、`removal` | 简介、搜索关键词、移除影响。与名称一样使用非空纯文本，每项最多 300 个 UTF-16 编码单元，不含尖括号、& 或双引号 |
| `requires` | 可选的必要插件 ID 数组，默认 `[]`。只声明缺失时完全无法工作的依赖 |

`workspace`、`catalog`、`folders`、`community`、`desktops`、`bar` 是[共享资源条件](../src/profile-features.js)，不能用作插件 ID 或依赖。普通桌面通过宿主取得网站和图标，无须声明 `full`、`directory` 或 `bookmarks`。

- **构建**　`enabled.json` 决定社区桌面的可选范围。假设已加入 `notes`，在 `reading` 中写 `"requires":["notes"]`，在 `notes` 中写 `"requires":["clock"]`，只选择 `reading` 也会装入三者。[注册表](../src/plugins.js) 让前置排在依赖方之前，拒绝未知、重复和循环依赖。前置必须在可选范围内。
- **启动**　[RuntimeProfile.has(id)](../src/boot.js) 表示本页将加载该插件。页面已移除的插件及缺少前置的依赖方不会加载。隐私桌面只考虑 `full`、`clock`。停用插件仍可加载其设置代码，注册时不要启动常驻任务。
- **启用**　[Core.installed(state,id)](../src/host-model.js) 检查当前包和页面安装记录，`Core.active(state,id)` 还检查开关和全部前置。启用时会启用已安装的前置，停用前置会停用依赖方。社区开关在示例版和管理器自选版的新配置中默认关闭，标准桌面 Full 的新配置使用全部开启的预设。启用桌面后还须选择布局。
- **移除与恢复**　[页面移除](../src/lifecycle.js) 会连带移除依赖方。保存成功后重载，其他打开的新标签页在同步到变更时也会重载。恢复仍在包内的插件会恢复缺失的前置，新恢复项保持关闭。物理卸载会重新生成目录并更新权限，命令行 `uninstall` 若需连带卸载须明确传 `--cascade`。导入配置不能安装代码或替换本机安装记录。

## 社区桌面接口

在 `desktop.js` 顶层声明同步的 `function render({root, sites, open, signal})`，按需解构其他参数。构建器封装脚本并调用 [registerDesktop](../src/desktop-host.js)。不要自行注册、导入模块或读写宿主全局状态。挂载时渲染抛错会回到极简模式。

| 参数 | 用法 |
| --- | --- |
| `root` | 本次挂载的容器。追加自有节点，保留容器内的样式标签。给内容加唯一类名并据此限定 CSS 选择器，样式表仍作用于整个文档 |
| `sites`、`tree` | 当前来源的只读快照。前者按页面和文件夹顺序展开，含 `uid`、`name`、`url` 和可选的 `description`。后者用 `{uid,name,items}` 保留层级。默认跳过隐藏项和不支持的链接。用 `uid` 区分重复网址 |
| `imported`、`fromFile` | 导入项的只读 UID 数组，可含文件夹。`fromFile` 表示当前来源为文件副本。没有原生书签对象 |
| `open(uid)` | 用户点击时在当前标签页打开网站。宿主忽略整理模式、过期会话及未知站点 |
| `drawIcon(parent,uid)` | 交给宿主绘制网站图标，传入专用空容器，另用 `textContent` 展示名称 |
| `icon(key)` | 返回[内置界面符号](../kernel/symbols.js)的 SVG 字符串。使用代码中已知的符号名，避免与用户输入拼接 |
| `preferences()`、`exit()`、`motion()` | 打开本桌面设置、请求切回极简、读取当前动效偏好 |
| `clock`、`webSearch` | 时间偏好 `{use24,seconds}`。搜索提供 `engine`、`engines`（ID 和名称）及 `submit(id,text)`，仅由用户操作触发 |
| `signal`、`data`、`current()`、`change(raw,edit)` | 本次挂载的中止信号、初始布局字符串、当前布局和保存入口，示例见下文 |

### 图标与事件

[基础图标服务](../src/site-icons.js) 可离线显示内置图标或首字。装入[书签图标服务](../plugins/bookmarks/icon-cache.js)时还可以使用本地缓存和浏览器图标。在线补全受插件启用状态、用户开关、权限、网络及隐私限制。不要自行请求图标、假定子节点是图片或依赖补全完成。第三个可选参数 `fallback(url)` 可以返回本地节点或 `null`，基础服务可能完全不调用它。

普通桌面只需对可见站点调用 `drawIcon`。启用图标复用的[磁贴视口](../plugins/community/tiles/viewport.js)还提供两个可选接口。`drawIcon.prime?.(uid)` 预读下一屏。`drawIcon.setLargeBoard?.(on,scrollElement,cssSize)` 指定滚动容器和图标最大显示边长，单位为 CSS 像素。图标服务按设备像素比解码本地 PNG，放大时先保留旧画面，待清晰版本就绪再替换。省略第三个参数保留原图尺寸。宿主负责销毁观察器，插件无需在图标代码中查找特定样式类。

启用图标复用后，在同步替换一片区域时可调用 `drawIcon.reuse([旧容器], 重绘函数)`。需要保留原图的预览可先用 `drawIcon.share(容器)`，再在同一轮渲染中调用 `drawIcon`。两个接口都可选，缺少时应照常绘制。只交出确实要移除的容器，重绘函数不能等待异步操作。

- DOM 事件使用 `addEventListener(..., {signal})`。切换、重绘或移除导致宿主卸载桌面时，先中止信号，再同步调用 `cleanup`，最后移除容器。返回清理函数以停止计时器、观察器和动画。不要依赖页面关闭时必然执行清理来保存数据。
- 桌面可以通过 `watchStandby({sleep, wake})` 释放能重建的资源。页面长时间隐藏或进入冻结时执行 `sleep()`，重新可见时执行 `wake()`。注册时若已待机，会立即调用 `sleep()`。宿主在桌面卸载时取消监听，也可主动调用返回的停止函数。保留当前视口、焦点和草稿，避免在恢复时阻塞首次输入。声音和隐私内容仍应在页面隐藏时立即处理。
- 异步任务完成后，若 `signal.aborted` 为真，或 `current()` 与启动任务时的值不同，就丢弃结果。桌面切换、来源变化或其他操作都可能使结果过期。
- `render` 也可返回含 `cleanup`、`enter`、`leave`、`reopen` 的对象。成功切入且设置页关闭时才可能调用 `enter()`，首次绘制和普通重绘不保证调用。仅在允许动效且设置页关闭的切换中等待 `leave()` 的 Promise。中途切回时 `reopen()` 可复用原节点并返回 `true`。取消和反向播放也要让等待结束。自行适应容器尺寸时可设置 `render.responsive = true`。
- 撤销时宿主通常重建桌面。可用 `captureView({localEdit} = {})` 返回视口信息并在 `restoreView(view)` 恢复。仅当 `restoreHistory({localEdit} = {})` 已自行应用刚提交的历史状态时返回 `true` 跳过重建。`localEdit` 只表示本次由同一来源的本地编辑或历史操作发起。恢复未提交的文字前仍需确认是同一输入框，无法区分时应放弃恢复。

### 布局保存与旧数据迁移

宿主按插件和网站来源分开保存布局。`data` 是挂载时的字符串，初始为空串。`current()` 在会话或来源失效时返回 `null`。`change(raw,edit)` 同步返回成功与否，不会自动重画当前桌面。字符串上限为 1,500,000 个 UTF-16 编码单元，过长、会话失效、存储冲突或空间不足都可能失败。成功后再更新界面。`edit` 省略时不记录撤销，传 `true` 为当前桌面的变更记录撤销，传非空提示文字还会显示撤销入口。

以下示例可替换副本里的 `desktop.js`。它接受旧版 `{"compact":true}`，只在用户切换时写入插件自己的版本 2。更高版本或无效内容保留原文。插件数据版本和宿主快照、备份格式相互独立。

```js
function render({root, data, current, change, signal, sites, open, drawIcon}) {
  let saved = data
  let value
  try { value = data === '' ? {compact: false} : JSON.parse(data) } catch {}
  if (typeof value?.compact !== 'boolean' ||
      (value.version !== undefined && value.version !== 2)) {
    root.textContent = '此布局无法识别，已保留原数据。'
    return
  }
  const toggle = document.createElement('button')
  toggle.textContent = '紧凑模式'
  const list = document.createElement('div')
  const status = document.createElement('span')
  status.setAttribute('role', 'status')
  function paint() {
    toggle.setAttribute('aria-pressed', String(value.compact))
    list.style.display = 'grid'
    list.style.gap = value.compact ? '2px' : '12px'
  }
  toggle.addEventListener('click', () => {
    const next = {...value, version: 2, compact: !value.compact}
    const raw = JSON.stringify(next)
    if (current() !== saved || !change(raw, '已调整间距')) {
      status.textContent = '未保存，请重新打开桌面后再试。'
      return
    }
    saved = raw
    value = next
    status.textContent = ''
    paint()
  }, {signal})
  for (const {uid, name} of sites) {
    const row = document.createElement('button')
    const mark = document.createElement('span')
    row.append(mark, name)
    drawIcon(mark, uid)
    row.addEventListener('click', () => open(uid), {signal})
    list.append(row)
  }
  if (!sites.length) list.textContent = '暂无网站'
  root.append(toggle, status, list)
  paint()
}
```

可另设 `render.settings = function (host, {data, active, current, change, select}) { ... }`。设置面板的 `change(raw, {refresh: true, edit: false})` 接收选项对象，默认在保存后重绘活动桌面。自行预览时传 `{refresh:false}`。`select()` 尝试启用并切换桌面。设置面板没有桌面的 `signal`，异步回写前应确认面板仍连接且 `current()` 与原值一致。

## 仓库内置模块

以下接口仅供随仓库审核、构建和测试的模块使用。社区桌面通过上述宿主接入。

1. 在 [builtins.json](../plugins/builtins.json) 登记 ID。`plugins/<id>/manifest.json` 需要明确的 `requires` 数组和不冲突的布尔开关 `defaults`。桌面还需唯一的 `layout`。使用插件 ID 指定依赖，注意 `full` 对应布局 `tablet`，`directory` 对应网页导航。书签管理在两者都缺失时仍须独立工作。
2. 在[组装器](../tools/compose.cjs)和[样式列表](../tools/styles.cjs)中将专属脚本、样式及权限绑定到插件，检查只装和缺装两种产物。共享代码由构建和启动共用的 `profileFeatures` 判定，不要向独立内核导入插件。Via 有自己的[构建入口](../via-build.cjs)，须另外评估支持范围。
3. `settings.js` 通过 [registerPlugin](../src/plugin-runtime.js) 注册一次，首参为已装入的 ID，第二个参数必须提供 `settings(host)`。可选 `render`、`sync(on,present)`、`remove`、`homeTools`、`paths`、`configuration` 等。不要在入口对象或配置钩子中再放 `id`。
4. 新交付文件要加入[本地工具包白名单](../tools/kit-inputs.txt)。正式新增社区桌面时还应更新[打包自检](../tools/package-kit.py)中 `check_manager` 的预期集合。不要把练习用的 `reading` 副本列入正式版。调整内置网站时同步[站点 ID 索引](../src/site-ids.json)，基础搜索引擎另见[内核数据](../kernel/basic.json)。轻量组合只携带必要数据。

### 事件和生命周期

[同步入口](../src/studio.js)在初始化和运行状态变化时调用 `sync(on,present)`。停用时收到 `false,true`，页面移除时宿主在保存后调用 `sync(false,false)` 和可选的 `remove()`，然后重载。停用时就要释放资源。物理卸载发生在外部，不能依赖它触发页面回调。不要删除用户书签、布局或媒体。

将常驻监听改为随开关创建的 `createPluginScope()`。DOM 监听使用 `scope.signal`，扩展事件用 `scope.listen(event, handler)` 匹配注册和移除。`dispose()` 也会让已排队但尚未进入的事件失效。已开始的异步任务应保留各自的信号，另行清理定时器。参见[书签来源监听](../plugins/bookmarks/sources.js)。下例通过 `const syncNotes = makeSync(event, refresh)` 生成内置模块的 `sync` 回调。没有可用的扩展事件时，`event` 可传 `undefined`。

```js
function makeSync(event, refresh) {
  let scope
  return function sync(on, present) {
    scope?.dispose()
    scope = undefined
    if (!on || !present) return
    scope = createPluginScope()
    const {signal, listen} = scope
    const update = () => refresh(signal)
    listen(event, update)
    window.addEventListener('focus', update, {signal})
  }
}
```

### 配置提供方迁移

原来在可选模块里调用 `Core.adapters.push(...)` 的代码，把钩子移到同一次注册的 `configuration` 中。保留原来的设置和同步函数，去掉重复注册。没有钩子时省略整个 `configuration` 字段。以下为已有模块的接线示意，函数名对应模块内的实现。

```js
const configuration = {restore, exportConfig, previewConfig}
registerPlugin('notes', {settings: notesPage, sync: syncNotes, configuration})
```

- `restore(data,next)` 在验证时同步恢复自有字段。导出先运行 `exportConfig(data,warnings,source)`，再运行 `exportAssets(data,warnings)`。勿导出授权凭证或可执行内容。
- [导入预览](../src/config-transfer.js)使用 `importConfig(next,data)` 整理候选状态，第二个参数可能为空。`previewConfig({data,source,next,ask,notes,paper})` 可声明权限和说明，返回带有 `restore(tx)`、`media(tx)` 或 `after(tx)` 的计划。预览期间禁止写入当前配置、申请权限或修改外部数据。
- [确认导入](../kernel/backup.js)后按用户选择和实际授权执行。暂存阶段用 `restoreSettings(data,tx,paper)` 或计划的 `restore(tx)` 更新 `tx.next`，每次等待后复核 `tx.current()`。附加操作通过 `tx.effects` 提供提交、取消和撤销。主配置写入后才执行 `commit` 和计划的 `after`。具体实现见[书签管理](../plugins/bookmarks/settings.js)与[壁纸引擎](../plugins/wallengine/settings.js)。

### 内置组件的显示与恢复

[Widgets.register](../src/widgets.js) 登记稳定的 `id`、名称 `name`、图标 `symbol`、根节点选择器 `selector` 和可选的可用性函数 `available`。默认由宿主设置节点的 `hidden` 属性。提供 `apply(visible)` 时组件自行处理可见状态。编辑模式可按布局移除和恢复组件。隐藏时释放占位并暂停无用工作，保留开关和用户数据。

## 验收

本地工具包包含本指南、阅读清单示例和构建源文件。下面的自动化测试只在**完整源码仓库**中运行。类型检查首次运行前执行 `npm ci`。浏览器测试需 Python 3.10+、Playwright、Edge 和 Playwright Chromium，使用临时配置和合成数据。

| 验证 | 命令 |
| --- | --- |
| 清单、依赖、注册、监听释放和图标 | `node --test tests/plugin_registry.test.cjs tests/plugin_runtime.test.cjs tests/icon_viewport.test.cjs` |
| 示例桌面启停、切换、重载、移除 | 先执行 `npm run build:example`，再运行 `python -B -X utf8 tests/community.py edge extension` |
| 全部插件组合 | 为新插件补齐 `tests/plugin_profiles.py` 的文件与界面断言，再执行 `python -B -X utf8 tests/plugin_profiles.py --all` |
| 源码、版本和组件 | 依次执行 `npm run check`、`python -B -X utf8 tests/editions.py`、`python -B -X utf8 tests/layout_items.py` |

另测空列表、重复网址、窄屏、键盘、减少动态效果、只装本插件、缺失可选服务、前置移除和恢复。带布局数据时，覆盖旧版本读取、无效版本拒绝覆盖、撤销、跨标签修改和保存失败。涉及浏览器原件时只使用测试书签。
