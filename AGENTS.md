# Tablay 开发指引

按改动范围从 `.agents/skills/<名称>/SKILL.md` 选读。优先使用现有模块、测试和本地固定版本的工具。具体命令见 [.agents/README.md](.agents/README.md)。

| 任务 | 优先使用 | 在 Tablay 里先看什么 |
| --- | --- | --- |
| 导入导出、WebDAV、迁移 | fast-check-testing | 文件备份和同步快照分别往返。两端改同一组数据时保留冲突，检查缺失附件、设备字段和旧配置。用合成数据和本地模拟服务。 |
| 扩展权限、后台与发版 | chrome-extensions | 对比 Full 和 Lite 的实际清单、可选权限与降级路径，检查后台重启后的行为。分别验证目标浏览器。 |
| 卡顿、离屏视频、后台常驻 | modern-web-guidance、chrome-devtools、memory-leak-debugging | 分开测前台、短暂切走、进入待机和唤醒。先比同一界面的堆、节点和监听器，再查堆快照。调试时用临时配置。 |
| 磁贴、桌面、设置与搜索 | improve-animations、impeccable | 保持实色与玻璃风格布局一致。主题色突出选中、焦点和主要操作。检查键盘、窄屏、减少动效，以及开合中途反向操作。拖动反馈跟随指针。 |

网页 API 建议要结合各目标浏览器的能力和项目已有回退路径。发布输入以 `tools/kit-inputs.txt` 和各构建入口为准，开发技能、调试数据和测试依赖不随扩展分发。
