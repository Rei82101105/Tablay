# Tablay 本地插件管理器

Windows 上双击项目根目录的 **Tablay-Manager.cmd**。选中浏览器正在使用的目录，取消勾选想卸载的插件，点击「应用更改」并确认。到浏览器的扩展管理页点击 **重新加载**，再打开新标签页。以后重新勾选就能装回来。

可将 `Tablay-Local-Kit-版本号.zip` 解压到长期保留的目录，或直接使用本地项目。准备 [Node.js 长期支持版](https://nodejs.org/zh-cn/download)（22 或更高版本）。无需安装 npm 依赖。工具只使用项目自带的插件，不联网、不启动常驻服务。

## Windows 图形窗口

1. 选择浏览器和安装位置，核对下方显示的完整路径。可以用「复制路径」把位置复制到剪贴板。
2. **勾选要保留的插件**，取消勾选会显示「待卸载」。点「纯内核」一次取消全部插件，点「全部插件」全部勾选。「还原选择」可撤销本次尚未应用的选择。
3. 查看底部列出的增删项。新目录点击「生成扩展」，已有目录点击「应用更改」。没有增删时，「更新扩展」会按当前选择重新生成。
4. 在确认窗口再次核对目录与最终清单。确认前不会改动扩展。完成后按窗口下方的提示首次加载或重新加载。

切换浏览器时，如果只有原目录有完整校验记录，窗口会优先选中它。已有两份安装或还没有安装时，默认选独立版。**工具无法知道浏览器实际加载了哪个目录**，请在应用前核对。手动切换目标会重新读取所选目录，已导入但还未手动修改的清单会继续用于预览。

图形窗口使用 Windows 自带的 PowerShell 5.1 和 WPF。如果系统限制脚本运行或无法打开窗口，启动器会自动切换到 **Tablay-Plugins.cmd** 文字菜单，无需修改系统执行策略。其他系统可在项目根目录运行 `node tools/plugin-manager.cjs` 使用同一文字菜单。

## 目录和文字菜单编号

| 浏览器 | 新安装或使用独立版 | 已经从标准目录加载 |
| --- | --- | --- |
| Edge | 1 · `dist/installed/edge`（默认） | 4 · `dist/edge` |
| Chrome | 2 · `dist/installed/chrome` | 5 · `dist/chrome` |
| Firefox | 3 · `dist/installed/firefox` | 6 · `dist/firefox` |

### 已经从本项目的标准目录加载

**原来用 `dist/edge` 就在图形窗口选择 Edge 和「沿用原目录」，或在文字菜单选 4。** 切换到 `dist/installed/edge` 可能改变扩展 ID。请保留原来的浏览器配置和项目位置，升级前先备份个人设置。

1. 选择「沿用原目录」或上表右栏的编号。如果提示「原目录尚无完整校验记录」，在项目根目录运行一次 `node build.cjs --full`，完成后重新打开工具。这会为三种浏览器的标准目录生成或更新校验记录。
2. 在图形窗口勾选要保留的插件，或在文字菜单选择「卸载」「安装」「应用 JSON 清单」。核对目标目录和增删项，图形窗口点击确认，文字菜单按回车确认或输入 `n` 取消。**只查看列表或预览不会改变后续构建行为。**
3. 在浏览器扩展管理页重新加载原来的 Tablay。已经加载过这个目录时，无需重新选择目录或移除扩展。

第一次确认后，这个浏览器的标准目录将保留你的插件选择。后续运行 `node build.cjs` 或 `node build.cjs --full` 也会按这份选择更新，包括纯内核。想装回所有插件，请点「全部插件」并应用，或在文字菜单选择「安装全部」。还没确认过选择的标准目录会继续按全量版本构建。

若首次构建遇到可识别、内容有差异的旧版，工具会将原目录完整备份到提示的位置，例如 `dist/edge.before-tablay-XXXXXX/original`，并保留未登记的个人文件。旧版曾经加载的脚本、样式和被替换的同名文件可从这份备份中找回。旧版 OmniSearch 的站点图标和语言资源目录会整组更新，放在这些目录里的其他文件也请从备份找回。如果无法确认原目录来自 Tablay，工具会停止，请先备份并核对目录。

### 首次安装独立版

1. 在图形窗口选择「独立版」，或在文字菜单选择上表中间一栏的编号。「纯内核」可从零开始，「全部插件」可直接勾选所有插件。文字菜单选择「只安装指定项」时，按屏幕上的编号输入，例如 `1 3`。
2. 核对目标路径、自动加入的依赖、即将移除的插件和最终清单，在窗口中确认生成。文字菜单按回车确认，输入 `n` 取消。
3. 按下表加载生成的目录，此后保持项目位置不变。

| 浏览器 | 首次加载 | 以后修改插件 |
| --- | --- | --- |
| [Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading) | 在 `edge://extensions/` 开启开发人员模式，加载解压缩的扩展，选择 `dist/installed/edge` | 点击 Tablay 卡片上的「重新加载」 |
| [Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world) | 在 `chrome://extensions/` 开启开发者模式，加载已解压的扩展程序，选择 `dist/installed/chrome` | 点击 Tablay 卡片上的重新加载图标 |
| [Firefox](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/) | 在 `about:debugging#/runtime/this-firefox` 临时载入 `dist/installed/firefox/manifest.json` | 点击「重新加载」。重启 Firefox 后需再次临时载入 |

**请勿先移除浏览器中的扩展。** 重新加载后再打开新标签页。已打开的页面可能仍保留旧脚本，涉及网页侧栏时也请刷新对应网页。

### 已经从其他目录或商店装过 Tablay

**从 `dist/edge` 切到 `dist/installed/edge` 不能保证保留原扩展 ID 和数据。** 未指定固定密钥时，[Chromium 会根据目录路径生成扩展 ID](https://chromium.googlesource.com/chromium/src/+/main/extensions/common/extension.cc#181)。切换目录后，浏览器可能把它识别为另一个扩展。点击旧版卡片上的「重新加载」只会重新读取旧目录。

1. 先在旧版导出个人设置备份。隐私空间等仅保存在本机的内容不包含在普通设置备份中，请单独确认。
2. 保留旧版安装和原目录，可先停用旧版。按上表加载本工具生成的新目录，导入个人设置备份并核对数据。本工具不会在不同扩展 ID 之间迁移数据。
3. 此后都在同一目录更新，并重新加载对应的扩展。各浏览器的本地版本互相独立。

## 从扩展导入插件选择

1. 打开 **设置 → 插件管理**。点击要移除的插件右侧的「⋯」，确认「移除插件」。此时插件已停止加载，安装文件仍在，可以在「已移除」里点「恢复插件」。
2. 在插件管理页面点击 **导出安装清单**，保存 `Tablay-plugins.json`。
3. 把这个文件拖到 **Tablay-Manager.cmd** 上或已打开的图形窗口中，也可点击「导入清单」。核对目标目录和增删项，再应用并确认。文字菜单可将文件拖到 **Tablay-Plugins.cmd** 上，或选择「应用 JSON 清单」并粘贴文件路径。
4. 到浏览器扩展管理页重新加载 Tablay，打开新标签页。磁盘上已移除的插件不会再出现在本地版本的插件列表里。
5. 要恢复插件，重新勾选并应用，或在 **Tablay-Plugins.cmd** 中选「安装」，再重新加载扩展。若浏览器里的插件开关仍关闭，可再按需启用。纯内核没有插件管理页面，也可以通过这个工具装回插件。

清单描述**最终要保留的插件**。未列出的插件会被卸载，必需的依赖会自动补齐。空数组 `[]` 表示只保留纯内核。下面的清单选择手机桌面和磁贴桌面。

```json
{
  "format": "tablay-plugin-selection",
  "version": 1,
  "plugins": ["full", "tiles"]
}
```

请选择本地 JSON 文件，最大 1 MiB。工具只接受目录中已知的插件 ID，不执行清单内的命令，也不使用清单指定的安装位置。Tablay 个人设置备份不能用作插件清单。

## 更新与卸载范围

- 「安装」将新插件加入当前版本。「卸载」会列出所有依赖该插件、必须同时移除的插件。卸载最后一个插件后得到纯内核。重新安装 OmniSearch 需要手动重新开启网页侧栏。普通更新保留侧栏选择。
- 「原地更新」按现有选择，用当前项目源码重新生成扩展。更新项目时请同时保留正在使用的扩展目录和旁边的管理记录。
- 重建会移除所选版本不再需要的代码、样式、资源及扩展清单中的权限声明。其他功能仍需要的共享内容会保留。浏览器管理已授权的权限，工具不会操作浏览器配置或删除浏览器中的书签、个人设置和本地数据。
- 菜单操作只更新选中的目录。项目源码、其他浏览器的目录、独立版或标准版的另一份安装均保留。工具不会改动商店安装的版本。

## 本机壁纸连接

「壁纸库」（`wallpaper`）负责在线图库和必应每日图片。「壁纸引擎」（`wallengine`）单独管理本地 Wallpaper Engine 项目。可任选其一，也可一起安装。升级自选安装时，若需要本地项目，请在管理器中勾选「壁纸引擎」。

安装「壁纸引擎」不会自动安装 Windows 程序。Windows 版 Edge 和 Chrome 可在 **设置 → 壁纸引擎 → 自动查找壁纸** 授权查找常见 Steam 库。也可手动选择一个目录，直接播放图片、浏览器支持的视频和兼容场景。需要调用原引擎时，再打开 **目录与连接 → 连接本机**。

用管理器移除「壁纸引擎」后，扩展会移除相关代码、视频读取服务、本地文件访问和本机通信权限声明。独立安装的连接程序可用 `Tablay-Wallpaper.cmd remove edge` 移除，其他浏览器请替换最后的参数。参阅[本机壁纸连接说明](wallpaper-engine.md)。

## 命令行

以下命令在项目根目录执行。默认选择独立版 Edge。可在命令前后加 `--browser chrome` 或 `--browser firefox`。沿用标准目录时每次都加 `--in-place`。指定命令会直接执行，先预览可加 `--preview`。例如，沿用 `dist/edge` 卸载背景音乐可以先预览，再执行。

```text
node tools/plugin-manager.cjs uninstall music --in-place --preview
node tools/plugin-manager.cjs uninstall music --in-place
```

以下示例使用独立版目录。

```text
node tools/plugin-manager.cjs list
node tools/plugin-manager.cjs install full music
node tools/plugin-manager.cjs uninstall music
node tools/plugin-manager.cjs set full tiles
node tools/plugin-manager.cjs core
node tools/plugin-manager.cjs all
node tools/plugin-manager.cjs apply "我的插件清单.json" --browser chrome
node tools/plugin-manager.cjs update --browser firefox
```

如果卸载会影响其他插件，命令行会列出受影响项并停止。确认后，在原卸载命令末尾加 `--cascade` 再执行。输入 `node tools/plugin-manager.cjs --help` 可查看全部命令。

## 文件保护与中断恢复

管理记录放在安装目录旁。Edge 独立版对应 `dist/installed/.edge.tablay.json`，原标准目录对应 `dist/.edge.tablay.json`。加载扩展时只选择 `edge`、`chrome` 或 `firefox` 子目录。**备份时请连同管理记录一起保存。**

每次更新先在同一磁盘的临时目录生成并检查扩展，再切换目录并更新管理记录。工具会复制保留未登记的文件，遇到文件冲突、登记过的文件被编辑或缺失、目录与管理记录不匹配、链接或异常路径时会停止。请先备份，再还原相匹配的安装目录和管理记录，或将冲突文件移到扩展目录外。不要手工修改管理记录。

如果更新中断，请先确认其他安装窗口已经退出。打开 **Tablay-Plugins.cmd** 文字菜单，选择同一个目录，在中断提示下输入 `R`。独立版可运行 `node tools/plugin-manager.cjs recover --browser edge`，原标准目录运行 `node tools/plugin-manager.cjs recover --browser edge --in-place`，按需替换浏览器名。

恢复时，尚未完成切换的版本会回到上一次安装。管理记录已更新的版本会保留。中断时的临时文件会另存到提示的备份位置，检查后再自行处理。若完整性验证失败，请保留现场和备份，避免手工删除临时目录。
