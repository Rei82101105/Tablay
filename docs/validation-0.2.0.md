# Tablay 0.2.0 · 开发验收

## 复现

从仓库根目录运行。构建和单元测试只需 Node.js 22 或更高版本。浏览器测试使用 Python、Playwright、Selenium、相应浏览器和驱动。所有测试均在独立的临时配置中运行。

```sh
node build.cjs
node --test tests/*.test.cjs
python -X utf8 tests/browser.py edge chrome firefox extension
python -X utf8 tests/integration.py edge chrome firefox extension
python -X utf8 tests/install.py
python -X utf8 tests/firefox.py
```

## 覆盖范围

- 九项核心测试覆盖搜索模板、字符编码、递归与去重、失败重试、备份校验、旧配置迁移、新偏好默认值与往返。
- Edge、Chrome、Firefox 本地预览覆盖主页预设、自由拖动、跨布局保留、文件夹批量搜索、导入冲突、键盘访问纯搜索、插件开关、音乐按需加载、播放模式、紧凑唱片、OmniSearch 七页设置和快搜。离线集成测试同时在 Chromium 的真实扩展新标签页运行。
- Edge 和 Chromium 使用独立配置加载扩展。后台开页测试检查编码后的目标，再用空白页验证实际创建的标签数，避免发送关键词。
- Chrome 使用 WebDriver BiDi 临时加载，检查新标签页和桌面。Firefox 临时加载测试副本，通过本机回调核对默认搜索接口、桌面、文件夹、579 个入口与管理中心。测试副本的检查代码不进入分发包。
- 网页侧栏在 Chromium 预授权测试环境中检查启停。没有改动真实用户权限，也没有测试真实授权弹窗。Firefox 不提供网页侧栏。
- 音乐测试检查控件、存储和不自动播放。播放流程使用模拟播放器，没有读取个人曲库或验证真实音频输出。未逐个请求外部平台、测试跨设备同步、真实中文输入法或商店审核。
