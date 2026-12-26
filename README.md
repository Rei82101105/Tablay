<p align="center">
  <img src="assets/Tablay-Original.svg" width="76" alt="">
</p>

<h1 align="center">Tablay</h1>

<p align="center">同一批网站，排成图标、目录或磁贴。想专注时，按 <kbd>Alt</kbd> + <kbd>M</kbd> 回到极简搜索。</p>

<p align="center">
  <a href="https://github.com/Rei82101105/Tablay/releases/tag/v0.7.4"><strong>下载 v0.7.4</strong></a> ·
  <a href="#下载与安装">安装</a> ·
  <a href="#磁贴桌面">磁贴</a> ·
  <a href="docs/user-guide.md">手册</a> ·
  <a href="docs/development.md">构建</a>
</p>

![青岚壁纸上的手机桌面，时钟和搜索框下方放着两行网站与文件夹](docs/images/phone.png)

Tablay 是 **Edge、Chrome 和 Firefox 的新标签页扩展**，也能作为 Via 安卓主页。电脑版首次打开是极简模式，默认壁纸为「青岚」。要用上图的图标布局，右键空白处，选择 **设置 → 主页外观 → 手机桌面**。

## 下载与安装

第一次尝试推荐 **Full**。只需要搜索和壁纸，选 **Lite**。两个版本都能解压后直接加载，无需安装 Node.js。

| 版本 | 适合谁 | v0.7.4 安装包 |
| --- | --- | --- |
| **Full** 完整版 | 想切换桌面、摆放组件，或使用书签和搜索组 | [Edge](https://github.com/Rei82101105/Tablay/releases/download/v0.7.4/Tablay-Full-0.7.4-edge.zip) · [Chrome](https://github.com/Rei82101105/Tablay/releases/download/v0.7.4/Tablay-Full-0.7.4-chrome.zip) · [Firefox](https://github.com/Rei82101105/Tablay/releases/download/v0.7.4/Tablay-Full-0.7.4-firefox.zip) |
| **Lite** 精简版 | 只保留基础搜索、联想、壁纸和外观，包内无插件 | [Edge](https://github.com/Rei82101105/Tablay/releases/download/v0.7.4/Tablay-Lite-0.7.4-edge.zip) · [Chrome](https://github.com/Rei82101105/Tablay/releases/download/v0.7.4/Tablay-Lite-0.7.4-chrome.zip) · [Firefox](https://github.com/Rei82101105/Tablay/releases/download/v0.7.4/Tablay-Lite-0.7.4-firefox.zip) |
| **Via** 安卓主页 | 用本地 HTML 作为 Via 主页 | [标准版](https://github.com/Rei82101105/Tablay/releases/download/v0.7.4/Tablay-Via-0.7.4.zip) · [精简版](https://github.com/Rei82101105/Tablay/releases/download/v0.7.4/Tablay-Core-0.7.4-via.zip) |
| **Local Kit** 本地工具包 | 按需安装插件或从磁盘卸载插件 | [本地工具包](https://github.com/Rei82101105/Tablay/releases/download/v0.7.4/Tablay-Local-Kit-0.7.4.zip) |

- **Edge / Chrome**　把 ZIP 解压到长期保留的目录，打开 `edge://extensions/` 或 `chrome://extensions/`，开启开发者模式，点击「加载解压缩的扩展」。Full 和 Lite 都直接选择包含 `manifest.json` 的解压目录。
- **Firefox**　在 `about:debugging#/runtime/this-firefox` 临时载入解压目录中的 `manifest.json`。浏览器重启后需重新载入。
- **Via**　用 Via 打开 `Tablay.html`，复制地址并设为自定义主页。另附实验性用户脚本。[查看安装和收藏夹说明](via/README.md)
- **本地壁纸**　Windows 版 Edge 和 Chrome 打开「设置 → 壁纸引擎 → 自动查找壁纸」，按提示授权即可扫描常见 Steam 库。也可以手动选目录。[自动查找与播放条件](docs/wallpaper-engine.md)
- **自选安装**　准备 Node.js 22 或更高版本。在 Windows 双击 `Tablay-Manager.cmd`，选浏览器和插件，点击「生成扩展」，再加载工具给出的目录。[管理器操作说明](docs/local-plugin-manager.md)

> **升级前**，先在「设置 → 数据与备份」导出配置。将新版 ZIP 解压后的全部内容复制到浏览器已经加载的原目录，在扩展页点「重新加载」。从 v0.7.1 Full 升级时，原目录通常是旧包里的 `Tablay` 子目录。已有的壁纸连接可以沿用。请保持 `manifest.json` 的路径不变，以免扩展 ID 改变。自选版用管理器更新原安装。GitHub 的 Source code 是源码。[查看全部文件和校验值](https://github.com/Rei82101105/Tablay/releases/tag/v0.7.4)

## 磁贴桌面

新装 Full 默认启用磁贴桌面。点左侧的开始图标，或按 **Ctrl + Win** 打开，再操作一次回到上一个桌面。开始图标可以完全关闭，快捷键可重新录制。

![三列磁贴，今天的时钟和周历与开发、研究、影音、设计、阅读、搜索、购物、翻译八个分组并列](docs/images/tiles.png)

这 40 个网站原本放在 **8 个文件夹** 里。在左下角打开 **设置 → 磁贴桌面 → 将文件夹转为分组**，核对数量后确认，网站就会按原文件夹名铺开。手机桌面仍保留文件夹。转换后两边各自保存排列，再次转换会按手机桌面重新分组。

- **移动**　拖到组内的空位或磁贴边缘即可插入。满行时把磁贴拖到末行下方，看到新位置再松手。移走磁贴后，整行留空会自动收起。
- **合并**　把网站拖到另一块磁贴中央，看到两个图标并排后松手，文件夹会就地展开。点「命名文件夹」输入名称。可以在里面换位置，也可以直接拖回分组。
- **新建组**　把磁贴拖到组间右侧的 **＋** 或列底空白处。
- **命名**　右键网站磁贴、文件夹或组名即可重命名。磁贴上的名字只在这个桌面生效。小磁贴只显示图标。[大小、分组和快捷键](docs/user-guide.md#磁贴桌面)

## 给每个桌面选网站来源

**设置 → 书签管理 → 导入收藏夹栏**。选择更新方式，再勾选一个或多个已安装的桌面，点「检查更新」，核对后确认导入。也可以直接在 **设置 → 手机桌面、网页导航或磁贴桌面 → 网站来源** 逐个切换。

| 网站来源 | 什么时候更新 |
| --- | --- |
| 本地网站 | 保留自己整理的内容，随时可以切回来 |
| 自动同步 | 在 Tablay 打开时跟随浏览器收藏夹栏的新增、改名、改网址和删除，离开期间的变化会在下次打开时补齐 |
| 手动副本 | 点「检查更新」查看差异，点「应用更新」后才更新 |

| 左侧管理书签，右侧选择来源 | 先检查，再导入 |
| --- | --- |
| ![书签管理中三个桌面各自的网站来源](docs/images/bookmarks.png) | ![导入收藏夹栏时多选目标并预览更改](docs/images/bookmark-sources.png) |

**在桌面整理副本不会改动浏览器收藏。** 想直接编辑浏览器里的书签，请用「浏览器原件」。[了解权限和更新规则](docs/user-guide.md#书签管理)

## 同一批网站，分别摆放

**手机桌面**适合常用入口。拖到图标中央可以合并为文件夹，进入编辑模式后能跨页批量整理。时钟、搜索框、日历可以放在不同的屏幕上。

| 编辑桌面 | 添加小组件 |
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

基础搜索和本地联想可以独立使用。开启在线联想后，输入内容会发给所选服务。[搜索组、引擎管理和站内搜索](docs/user-guide.md#搜索面板)

## 插件由你选择

![插件管理中的九个插件和各自的启用开关](docs/images/plugins.png)

新装 Full 默认开启除背景音乐以外的八个插件。书签和本机连接仍需授权。缺少清晰图标时会尝试向网站域名请求图标，可在「书签管理」关闭「自动补全网站图标」。已有设置会保留。

| 想做什么 | 怎么做 |
| --- | --- |
| 暂时不用某项功能 | 在「插件管理」关闭开关，保留设置 |
| 让插件不再加载 | 点「⋯ → 移除插件」，之后可在「已移除」恢复 |
| 真正删除插件文件 | 在本地管理器取消勾选并应用，重新加载扩展。选「纯内核」可移除全部插件 |

**壁纸库**提供在线图库和必应每日图片。**壁纸引擎**是独立插件，随 Full 提供。授权后可自动列出本机 Steam 壁纸，点击缩略图切换。视频按需读取，兼容场景用内置的 [WebWallGL](https://github.com/oneincase/webwallgl) 渲染。网页、应用和部分特殊效果需要连接 Windows 助手和原引擎。[播放条件与卸载](docs/wallpaper-engine.md)

<details>
<summary><strong>查看更多设置截图</strong> · 外观、时钟、桌面来源与搜索预设</summary>

| Tablay 设置风格 | Windows 设置风格 |
| --- | --- |
| ![青岚排在浅色壁纸首位](docs/images/appearance.png) | ![相同主页外观设置的 Windows 风格](docs/images/appearance-windows.png) |
| **统一时钟字号和字体** | **独立切换磁贴网站来源** |
| ![统一时钟样式和预览](docs/images/clock.png) | ![磁贴桌面顶部的网站来源和检查更新按钮](docs/images/tile-source.png) |

设置风格可以在「主页外观 → 界面与操作」单独选择，切换桌面时保持不变。

![OmniSearch 预设中心里的搜索组和添加操作](docs/images/omnisearch.png)

</details>

<details>
<summary><strong>查看 Via 安卓主页</strong> · 手机桌面、小组件与导航</summary>

| 手机桌面 | 小组件市场 | 网页导航 |
| --- | --- | --- |
| ![Via 主页的四列图标](docs/images/via-home.png) | ![Via 小组件选择页](docs/images/via-widgets.png) | ![Via 导航的分类列表](docs/images/via-navigation.png) |

以上是 Via 单文件主页在 390 像素宽触屏视口中的预览。

</details>

## 更多说明

- [使用手册](docs/user-guide.md) · [本地插件管理器](docs/local-plugin-manager.md) · [本机壁纸连接](docs/wallpaper-engine.md)
- [数据、权限与备份范围](docs/user-guide.md#数据和权限) · [Via 安卓版](via/README.md)
- [本地构建与测试](docs/development.md) · [插件开发规范](docs/plugin-development.md) · [图标与资源来源](docs/development.md#资源与历史记录)

界面截图来自 v0.7.0 和 v0.7.1 的独立演示配置。网站图标和品牌标志归各自权利人所有。
