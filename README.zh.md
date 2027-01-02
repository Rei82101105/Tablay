<p align="center">
  <img src="assets/Tablay-Original.svg" width="76" alt="">
</p>

<h1 align="center">Tablay</h1>

<p align="center">同一批网站，排成图标、目录或磁贴。想专注时，按 <kbd>Alt</kbd> + <kbd>M</kbd> 回到极简搜索。</p>

<p align="center">
  <a href="https://github.com/Rei82101105/Tablay/releases/tag/v0.9.5"><strong>下载 v0.9.5</strong></a> ·
  <a href="#下载与安装">安装</a> ·
  <a href="#磁贴桌面">磁贴</a> ·
  <a href="docs/user-guide.md">手册</a> ·
  <a href="docs/development.md">构建</a> ·
  <a href="README.md">English</a>
</p>

![青岚壁纸上的桌面，时钟和搜索框下方放着两行网站与文件夹](docs/images/phone.png)

Tablay 是 **Edge、Chrome 和 Firefox 的新标签页扩展**，也能作为 Via 安卓主页。电脑版首次打开是极简模式，默认壁纸为「青岚」。要用上图的图标布局，点左下角的设置按钮，选择 **主页外观 → 新标签页打开 → 桌面**。

## 下载与安装

当前版本 **0.9.5** 支持[动态磁贴和分组拼图](docs/dynamic-tiles.md)、多关键词本地书签搜索、Full 浏览器扩展中的[可选 WebDAV 同步](docs/webdav.md)，以及 Windows 和 macOS 上的本地壁纸自动查找。它保留 0.8.x 的本机分区存储、[后台资源回收](docs/performance.md#后台驻留)和[编辑时的图标复用](docs/performance.md#编辑时的图标与输入)。下表提供当前版本的安装包。试用源码构建前请先[导出配置](docs/user-guide.md#数据和权限)。装有插件的桌面扩展会尝试将大型工作区分区保存。退回 0.7.x 前请再次导出配置，该系列无法直接读取新版的本机分区。[升级和回退说明](docs/local-storage.md)

第一次尝试推荐 **Full**。只需要搜索和壁纸，选 **Lite**。两个版本都能解压后直接加载，无需安装 Node.js。

| 版本 | 适合谁 | v0.9.5 安装包 |
| --- | --- | --- |
| **Full** 完整版 | 想切换桌面、摆放组件，或使用书签和搜索组 | [Edge](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Full-0.9.5-edge.zip) · [Chrome](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Full-0.9.5-chrome.zip) · [Firefox](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Full-0.9.5-firefox.zip) |
| **Lite** 精简版 | 只保留基础搜索、联想、壁纸和外观，包内无插件 | [Edge](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Lite-0.9.5-edge.zip) · [Chrome](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Lite-0.9.5-chrome.zip) · [Firefox](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Lite-0.9.5-firefox.zip) |
| **Via** 安卓主页 | 用本地 HTML 作为 Via 主页 | [标准版](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Via-0.9.5.zip) · [精简版](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Core-0.9.5-via.zip) |
| **Local Kit** 本地工具包 | 按需安装插件或从磁盘卸载插件 | [本地工具包](https://github.com/Rei82101105/Tablay/releases/download/v0.9.5/Tablay-Local-Kit-0.9.5.zip) |

- **Edge / Chrome**　把 ZIP 解压到长期保留的目录，打开 `edge://extensions/` 或 `chrome://extensions/`，开启开发者模式，点击「加载解压缩的扩展」。Full 和 Lite 都直接选择包含 `manifest.json` 的解压目录。
- **Firefox**　在 `about:debugging#/runtime/this-firefox` 临时载入解压目录中的 `manifest.json`。浏览器重启后需重新载入。
- **Via**　用 Via 打开 `Tablay.html`，复制地址并设为自定义主页。另附实验性用户脚本。[查看安装和收藏夹说明](via/README.md)
- **本地壁纸**　Windows 和 macOS 上的 Edge 和 Chrome 打开「设置 → 壁纸引擎 → 自动查找壁纸」，按提示授权即可扫描已下载的本地项目。Windows 查找 Steam 库，macOS 查找 Wallpaper Machine 默认库；也可以手动选目录。[自动查找与播放条件](docs/wallpaper-engine.md)
- **自选安装**　准备 Node.js 22 或更高版本。在 Windows 双击 `Tablay-Manager.cmd`，选浏览器和插件，点击「生成扩展」，再加载工具给出的目录。[管理器操作说明](docs/local-plugin-manager.md)
- **界面语言**　默认跟随浏览器语言，可在 **设置 → 主页外观 → 界面语言** 中选择跟随系统、简体中文或 English。

> **升级前**，先在「设置 → 数据与备份」导出配置。将新版 ZIP 解压后的全部内容复制到浏览器已经加载的原目录，在扩展页点「重新加载」。从 v0.7.1 Full 升级时，原目录通常是旧包里的 `Tablay` 子目录。请保持 `manifest.json` 的路径不变，以免扩展 ID 改变。自选版用管理器更新原安装。GitHub 的 Source code 是源码。[查看全部文件和校验值](https://github.com/Rei82101105/Tablay/releases/tag/v0.9.5)

## 磁贴桌面

Full 默认把磁贴作为开始菜单。点左下角的开始图标或按 **Ctrl + Win** 打开，重复操作或按 Esc 收起。点击空白处会保持菜单打开。刷新和新开标签页仍显示原桌面。想让新标签页直接打开磁贴，在 **设置 → 主页外观 → 新标签页打开** 选 **磁贴桌面**。

全新安装的示例里，常用网站用方形图标，文件夹和资料用书签行。升级会保留原来的摆放方式。同一组里可以混排图标、书签行和图片。常用站点看图标就能找到，同一个网站的不同页面可以写上用途。右键网站选 **编辑网站** 填写描述，双行书签把描述放在名称下方，整行书签放在名称右侧。描述留空时，优先显示已补全的简介，没有简介才显示域名。

![混排示例，四组磁贴包含图标、书签、文件夹与一张带链接的风景图](docs/images/tiles-mixed.png)

- **一次修改全部**　点磁贴左栏的「批量调整磁贴」，把所有组中的网站和文件夹改成方形图标、整行书签或双行书签。图片和小组件保持原位，按 Ctrl + Z 可一次撤销。
- **调整单个或整组**　右键磁贴选「调整大小」，或右键组名选「网站布局」。
- **动态磁贴**　拖入图片、GIF、视频或多张图片。可调整取景，选择静音循环或悬停播放，并添加可选链接。也可以右键分组设置闲置时的拼图，移入分组即恢复入口。[操作说明](docs/dynamic-tiles.md)

### 把文件夹铺成分组

新导入的书签副本按一级文件夹分组，保留组内的子文件夹。散放的网站进入「未分类」，按数量分组。每组三列时最多放 12 个，四列时最多放 16 个。长列表只绘制当前屏幕及附近的磁贴。[导入与分组规则](docs/user-guide.md#从收藏夹和文件导入)

![三列磁贴，今天的时钟和周历与开发、研究、影音、设计、阅读、搜索、购物、翻译八个分组并列](docs/images/tiles.png)

这 40 个网站原本放在 **8 个文件夹** 里。在左下角打开 **设置 → 磁贴桌面 → 将文件夹转为分组**，核对数量后确认，网站就会按原文件夹名铺开。桌面仍保留文件夹。转换后两边各自保存排列，再次转换会按桌面重新分组。

- **移动**　拖到组内的空位或磁贴边缘即可插入。满行时把磁贴拖到末行下方，看到新位置再松手。移走磁贴后，整行留空会自动收起。
- **合并**　把一个网站拖到另一个网站或文件夹中央，直接松手。文件夹会就地展开。点「命名文件夹」输入名称。里面的网站可以直接拖到其他文件夹。
- **新建组**　拖到两组间隙的中间或一列下方，看到分组横条后松手。贴着上一组的底边松手可追加一行。
- **分组和文件夹互转**　右键组名选「转为文件夹」，也可右键文件夹选「转为分组」。小组件留在原处，浏览器书签不变。
- **命名**　右键网站磁贴、文件夹或组名即可重命名。磁贴上的名字只在这个桌面生效。小磁贴只显示图标。[大小、分组和快捷键](docs/user-guide.md#磁贴桌面)

### 批量制作磁贴图标（实验性）

**磁贴工坊（实验性）** 可在当前分支的 Full 版中使用。点磁贴左栏的工坊按钮，点图案预览，点名称勾选。选一枚作为样板，取用当前主题色，点「统一底色」就能给整组图标换色。只想改一个网站时，右键它的磁贴就能直接开始。

![磁贴工坊，左侧批量选择网站，右侧预览并调整图标](docs/images/tile-workshop.png)

也可以从 **设置 → 磁贴桌面 → 打开工坊** 进入。改动仅作用于磁贴当前的网站来源，浏览器书签和其他桌面的图标保持原样。[描摹与素材包导入导出](docs/user-guide.md#磁贴工坊)

## 给每个桌面选网站来源

**设置 → 书签管理 → 导入收藏夹栏**。选择更新方式，再勾选一个或多个已安装的桌面，点「预览变化」，核对副本中的新增、修改和删除，再点「确认导入」。也可以直接在 **设置 → 桌面、网页导航或磁贴桌面 → 网站来源** 逐个切换。

| 网站来源 | 什么时候更新 |
| --- | --- |
| 本地网站 | 保留自己整理的内容，随时可以切回来 |
| 跟随浏览器更新 | 在 Tablay 打开时跟随浏览器收藏夹栏的新增、改名、改网址和删除，离开期间的变化会在下次打开时补齐 |
| 手动副本 | 点「检查更新」查看差异，点「应用更新」后才更新 |
| 文件副本 | 每个桌面各自保存，只在你从本机书签库复制时添加网站 |

| 左侧管理书签，右侧选择来源 | 先检查，再导入 |
| --- | --- |
| ![书签管理中三个桌面各自的网站来源](docs/images/bookmarks.png) | ![导入收藏夹栏时多选目标并预览更改](docs/images/bookmark-sources.png) |

**换浏览器或重装后**，在「设置 → 数据与备份」导入配置，允许读取书签即可接上当前收藏夹栏。旧版提示来源变化时，自动同步会在新标签页重新匹配，手动副本可点「检查更新」。未匹配的旧项目会留在桌面。

**在桌面整理副本不会改动浏览器收藏。** 想直接编辑浏览器里的书签，请用「浏览器原件」。[了解权限和更新规则](docs/user-guide.md#书签管理)

### 用别人分享的书签

在 **设置 → 书签管理 → 导入文件** 选择或拖入文件。默认只存入本机书签库，不需要收藏夹权限。开启 WebDAV 同步后，独立书签库也会同步到网盘。可以让整份书签库参与主页搜索，也能只挑几个文件夹，分别复制到桌面、网页导航或磁贴。每个桌面的文件副本都能单独编辑。

![在本机书签库中选择常用的文件夹](docs/images/book-files.png)

支持 HTML、JSON、CSV、TSV、Markdown 和网址列表。书签很多时，用 **搜索与桌面入口** 在指定的桌面打开整份库，原来的排列会保留。[导入、切换来源与备份](docs/user-guide.md#导入分享的书签)

## 同一批网站，分别摆放

**桌面**有两种风格，在 **设置 → 桌面 → 桌面风格** 中切换。网站、文件夹和小组件可以继续使用。

- **Windows 桌面**的网格水平居中，图标从左上角向下排。拖到另一个网站上会预览交换，移开复位，松手确认。文件夹封面显示前四个图标，拖入即可收纳。拖动空白处框选，右键可按名称、类型或域名排序。放满一屏后向下滚动，点击底部编号切换桌面。[查看操作和快捷键](docs/user-guide.md#windows-桌面)
- **手机桌面**保留翻页、长按编辑、大文件夹和图标风格。把网站拖到另一个网站中央松手即可合并为文件夹。[查看编辑方法](docs/user-guide.md#手机桌面)

| 编辑手机桌面 | 添加小组件 |
| --- | --- |
| ![编辑状态下的主屏、相邻页面与底部工具栏](docs/images/phone-edit.png) | ![小组件市场里的时钟、周历、月历、搜索框和品牌标志](docs/images/widgets.png) |

**网页导航**适合收藏较多时按分类查找。输入名称或网址可筛选当前页。右上角能切换经典横排、分组平铺、双栏卡片和图标平铺，无需再建一层文件夹。

![网页导航的经典横排布局，按文件夹列出编程开发、中文论文与购物比价](docs/images/navigation.png)

**移动、排序、隐藏和取消固定只影响所在布局。** 使用同一来源的桌面共享网站名称和网址，删除一条网站记录会同步移除这些桌面里的同一条记录。想暂时收起图标，请用「隐藏」。

**极简模式**可以只留下搜索框，也可以添加时间和日期。下图使用「深海」壁纸。切换桌面以后想统一字号和字体，打开 **设置 → 时钟与日期 → 统一字号和字体**，各桌面的时钟位置仍可单独调。

![使用深海渐变的极简模式，白色时钟和日期下方是搜索框](docs/images/minimal.png)

## 一次输入，搜索多个网站

新装 Full 默认启用 **OmniSearch**。试着输入 `CSS Grid`，切到「搜索组」，选择「编程开发」。这次只勾选 GitHub 和 Stack Overflow，点「搜索这 2 个网站」即可分别打开结果。下次使用时，预设里的掘金还在。

| 选择搜索组 | 确认本次搜索的网站 |
| --- | --- |
| ![在联想面板选择编程开发搜索组](docs/images/search-groups.png) | ![勾选 GitHub 和 Stack Overflow 后的搜索确认窗口](docs/images/search-sites.png) |

新装浏览器扩展默认使用 **Bing 在线联想**。输入中的关键词会发给 Bing，回车搜索仍用你选定的引擎。只想在本地生成联想，可在 **设置 → 基础搜索 → 联想词来源** 选择「仅本地」。关闭搜索联想后仍可查找本机书签。[搜索面板和快捷键](docs/user-guide.md#搜索面板)

## 插件由你选择

![插件管理中的八个插件](docs/images/plugins.png)

新装 Full 默认开启全部八个插件。读取浏览器书签、自动查找本机壁纸时分别请求授权。已有设置会保留。

**网站缺图时**，打开「设置 → 书签管理 → 批量补全图标」，选择当前的网站来源。普通补全尝试向网站请求图标。Edge 和 Chrome Full 还可以临时授权读取网页声明的图标，第三方补全默认关闭。[图标获取、隐私和离线缓存](docs/user-guide.md#网站图标)

| 想做什么 | 怎么做 |
| --- | --- |
| 暂时不用某项功能 | 在「插件管理」关闭开关，保留设置 |
| 让插件不再加载 | 点「⋯ → 移除插件」，之后可在「已移除」恢复。恢复后仍停用，点「启用并打开」即可使用 |
| 真正删除插件文件 | 在本地管理器取消勾选并应用，重新加载扩展。选「纯内核」可移除全部插件 |

**壁纸库**提供在线图库和必应每日图片。**壁纸引擎**是独立插件，随 Full 提供。Windows 和 macOS 上的 Edge 和 Chrome 经授权后可自动列出本机壁纸：Windows 查找 Steam 库，macOS 查找 Wallpaper Machine 默认库。点击缩略图即可切换。可收藏轮播和单独调整每张壁纸的原声音量。视频按需读取。

只有桌面扩展的普通空间可用内置的 [WebWallGL](https://github.com/oneincase/webwallgl) 实时渲染兼容场景。在「调整壁纸」中可设置兼容场景的昼夜变化、鼠标互动和音乐响应。网页、应用和不兼容的场景可以使用项目封面。[播放范围与目录管理](docs/wallpaper-engine.md)

<details>
<summary><strong>查看更多设置截图</strong> · 外观、时钟、桌面来源与搜索预设</summary>

| Tablay 界面风格 | Windows 界面风格 |
| --- | --- |
| ![青岚排在浅色壁纸首位](docs/images/appearance.png) | ![相同主页外观设置的 Windows 风格](docs/images/appearance-windows.png) |
| **统一时钟字号和字体** | **独立切换磁贴网站来源** |
| ![统一时钟样式和预览](docs/images/clock.png) | ![磁贴桌面顶部的网站来源和检查更新按钮](docs/images/tile-source.png) |

在 **设置 → 主页外观** 中选择 **界面风格** 和 **主题色**。Tablay 使用实色，Windows 透出柔化的壁纸，两种风格共用布局。主题色可以跟随浏览器或壁纸，也可以自己选色。磁贴分组短线、选中标记、框选区域、开关和主操作使用主题色，普通文字保持中性。

![OmniSearch 预设中心里的搜索组和添加操作](docs/images/omnisearch.png)

</details>

<details>
<summary><strong>查看 Via 安卓主页</strong> · 桌面、小组件与导航</summary>

| 桌面 | 小组件市场 | 网页导航 |
| --- | --- | --- |
| ![Via 主页的四列图标](docs/images/via-home.png) | ![Via 小组件选择页](docs/images/via-widgets.png) | ![Via 导航的分类列表](docs/images/via-navigation.png) |

以上是 Via 单文件主页在 390 像素宽触屏视口中的预览。

</details>

## 更多说明

- [使用手册](docs/user-guide.md) · [本地插件管理器](docs/local-plugin-manager.md) · [本地壁纸项目](docs/wallpaper-engine.md)
- [数据、权限与备份范围](docs/user-guide.md#数据和权限) · [Via 安卓版](via/README.md)
- [本地构建与测试](docs/development.md) · [插件开发规范](docs/plugin-development.md) · [图标与资源来源](docs/development.md#资源与历史记录)

界面截图来自 v0.7.0、v0.7.1、v0.7.21、v0.7.22、v0.7.26 和 v0.7.28 预览版的独立演示配置。网站图标和品牌标志归各自权利人所有。
