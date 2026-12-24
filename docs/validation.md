# Tablay 0.1.0 · 开发验收

2026-12-24，Windows，临时浏览器配置。版本号与产品文档的版次独立。

## 起点和实现范围

OmniSearch 当前提交与规划基线 6be949c 一致。原构建校验和 22 项 Node 测试通过。本项目从本地蓝格 0.2.1 复用桌面手势、壁纸、书签管理与占位图标，单独管理版本、入口、数据与构建。旧侧栏和蓝格不随本次构建更新。

- 8 项 Node 测试覆盖内置目标和组引用、特殊字符、临时选择、嵌套与去重、失败重试、无效数据、配置往返、旧数据迁移。脱敏样本见 tests 下的 full.json、group.json 和 conflict.json。
- Edge 159.0.4402.78、Chrome 159.0.8154.113、Firefox 测试版 150.0.2 均通过页面交互测试。测试覆盖预设、布局切换、自由拖动和重载、移出组、关闭增强搜索、旧配置导入、冲突拒绝和纯搜索。
- Edge 与 Chromium 从临时配置加载解压包。在调用浏览器接口时记录目标 URL 和 active 参数，将实际标签内容改为空白页。核对本次只选 GitHub 和 Stack Overflow 的编码结果、后台开页数量和保留的原关键词。
- Chrome 159.0.8154.113 通过 WebDriver BiDi 的扩展安装接口加载。打开新标签页，检查 Tablay 搜索框与桌面。常规命令行加载未成功，复测使用 tests/install.py。
- Firefox 162.0.2 临时加载测试副本。直接读取扩展标题受限，使用 tests/firefox.py 让浏览器新建标签页，临时脚本仅向本机返回检查结果。确认搜索框、搜索接口、桌面图标和文件夹。构建产物不含检查脚本。
- 已验证的是模板结构与开页行为。尚未逐站验证登录限制、网络区域或实际搜索结果。没有测试真实输入法、双设备恢复、商店审核或长期使用。不能以本次测试证明跨设备同步。

## 复现

在仓库根目录运行。基础构建只用 Node，界面测试另需 Python、Playwright、Selenium 4.44、相应浏览器和驱动。录制 MP4 还需 FFmpeg。

```sh
node build.cjs
node --test tests/*.test.cjs
python -X utf8 tests/browser.py edge chrome firefox extension
python -X utf8 tests/install.py
python -X utf8 tests/firefox.py
python -X utf8 tests/demo.py
```

首个版本使用本地配置与 JSON 迁移。后续优先验证常用站点、同浏览器同步、权限拒绝和回滚，再扩大布局范围。
