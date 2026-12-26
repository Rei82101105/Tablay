# Tablay 本地工具包

**第一次安装**，先把整个 Tablay 文件夹放在长期保留的位置。准备好 [Node.js 22 或更高版本](https://nodejs.org/zh-cn/download)，无需安装 npm 依赖。

1. Windows 双击 `Tablay-Manager.cmd`。其他系统可在 Tablay 目录运行 `node tools/plugin-manager.cjs`。
2. 选择浏览器和安装位置，勾选要保留的插件，点击「生成扩展」。选择「纯内核」可以只安装极简模式。
3. 在 Edge 的 `edge://extensions/` 或 Chrome 的 `chrome://extensions/` 打开开发者模式，加载工具显示的扩展目录。Firefox 使用 `about:debugging#/runtime/this-firefox` 临时载入生成的 `manifest.json`。

**更新和卸载**，先在设置的「数据与备份」导出配置。管理器中选中原来的安装目录，确认增删项并应用，再到浏览器扩展页重新加载。切换安装目录可能导致扩展 ID 改变。

- 图形界面不可用时可双击 `Tablay-Plugins.cmd` 使用文字菜单。
- 本地插件操作、备份、修复和卸载说明见 `docs/local-plugin-manager.md`。
- 使用本机 Wallpaper Engine 时，连接与卸载说明见 `docs/wallpaper-engine.md`。
- [图文导览与使用手册](https://github.com/Rei82101105/Tablay#readme) · [下载预构建版本](https://github.com/Rei82101105/Tablay/releases/latest)
