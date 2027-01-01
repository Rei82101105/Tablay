# Tablay 项目技能

从含有 `build.cjs`、`src/` 和 `kernel/` 的 Tablay 仓库根目录打开 Codex。按[任务表](../AGENTS.md)选择技能，也可以直接点名，例如 `$improve-animations 检查设置打开一半时按 Esc 再重开的表现`。

## 本地准备

这份工作树已安装。新检出时在仓库根目录用 Node.js 22.12 或更高版本运行以下命令。第一行只检查本地文件，可以单独运行。

```sh
node .agents/tools/verify.mjs
npm --prefix .agents/tools ci --ignore-scripts --no-audit --no-fund
npm --prefix .agents/tools test
```

[来源清单](sources.json)记录五个上游仓库、提交、路径和文件数。[许可与署名](licenses/)随技能保存。更新单项时按提交取回整目录，核对同版本许可并审阅脚本。清单的摘要按相对路径排序，对每项依次写入 UTF-8 路径、零字节和统一为 LF 的正文 SHA-256 二进制摘要，再计算总 SHA-256。开发工具单独锁版，根项目无需安装这些依赖。

## 优先检查的场景

**配置和同步**　[随机检查](tools/snapshot.test.mjs)直接调用文件备份、分区和合并实现。三项各生成 16 组输入，固定种子 9101。失败时保留 fast-check 输出的 seed 和 path，在对应测试的 options 中回放。这里验证序列化和合并，不涉及网盘、真实书签或完整恢复界面。需要验证传输层时用 `tests/webdav_server.cjs` 和现有测试。

```sh
node --test tests/config_records.test.cjs tests/dav_snapshot.test.cjs tests/dav_reconcile.test.cjs tests/dav_rate.test.cjs
```

**扩展和内存**　[项目配置](../.codex/config.toml)在受信任的 Tablay 根目录启用 `tablay-devtools`。它使用临时无界面 Chrome，按需启动，关闭使用统计和 CrUX。文件工具的显式范围为 `dist/`。用 `install_extension` 加载 `dist/chrome`，从 `list_pages` 取新标签页的数字编号，避免误选后台 worker。不要将个人配置、真实网盘或含私人数据的快照带入测试。

当前固定的 MCP 1.17.0 要显式开启内存调试。缺少 `get_memory_metrics` 时，复用 `tests/tab_memory.py` 中的 `Runtime.getHeapUsage` 和 `Memory.getDOMCounters`。回到同一界面等待动画结束再采样，区分进程占用和 JS 堆。若基线持续抬高，用 `take_heapsnapshot`、`compare_heapsnapshots` 追踪保留路径，结束后调用 `close_heapsnapshot` 并清理临时文件。

**页面与动效**　`kernel/page-standby.js` 管理后台待机，`plugins/community/tiles/media.js` 和 `live-groups.js` 管理视口内的媒体。分别检查滚出屏幕和切走标签页。调试设置窗口时关注 `kernel/motion.js` 的关闭清理，快速重开后内容应保留。视觉评审优先读 [Impeccable 操作界面指南](skills/impeccable/reference/operate.md) 和 [动效规则](skills/improve-animations/RULES.md)。Impeccable 附带的启动器可另外下载引擎，静态评审无需运行它。

```sh
npm --prefix .agents/tools run guidance -- search "pause background animation"
npm --prefix .agents/tools run guidance -- retrieve efficient-background-processing
python -B -X utf8 tests/ui_motion.py edge
npm run test:tab-memory -- --tabs 2 --seconds 18 --repeat 1
```

后两条为独立的浏览器检查，需要现有项目测试环境和本地构建。小样本适合复现和排查，正式发布仍使用原有质量检查。
