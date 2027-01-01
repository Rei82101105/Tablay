# WebDAV 同步协议

Tablay Full 0.9.0 的网络入口为 [WebDavEngine.connect](../src/webdav-engine.js)。同一组设备应使用相同的父目录和发布模式。两种模式共用内容块，各自维护版本入口。切换模式不会自动迁移历史。

## 版本与数据

| 层次 | 当前格式 | 校验与扩展边界 |
| --- | --- | --- |
| 版本入口 | 标准模式 `head.json` v1，历史模式使用提交文件名 | `revision` 为清单原始字节的 SHA-256 小写十六进制值。入口另含上一版、毫秒时间、资源数和去重字节数。 |
| 快照清单 | 写 v2，读 v1、v2 | `data` 为键排序的 JSON 对象，`assets` 按 ID 排序，记录 `id / type / size / parts`。v2 增加 `bundles` 和 `inline`。下载先校验清单摘要，再校验条目和资源。 |
| 应用数据 | `tablay.config` v1，分区索引 v1 | [配置分区](../src/config-index.js)按键、字节数、摘要校验。分区存为 `record:<key>`，书签库、磁贴素材和本地壁纸分别使用 `book:<id>`、`tile:<id>`、`paper:active`。 |

各层独立演进。更改序列化、分块或命名规则时保留对应的旧版读取器和固定样例。未知清单或应用版本须在应用到本机前拒绝。摘要用于校验完整性。云端配置和媒体未做端到端加密。

[打包器](../src/webdav-pack.js)按 8 MiB 切分资源，同一内容跨 ID 复用。物理文件为 `part-<sha256>.bin`，最多 24 MiB。`bundles` 记录物理摘要、大小及有序的逻辑摘要与偏移，读取时检查边界、重复、重叠和两层摘要。未变的内容沿用已有偏移，碎片超过 40 份时尝试合并。可内联的小 JSON 分区合计不超过 8 KiB 时，以摘要和 Base64 字节对随清单保存。媒体不内联。

传输层限制为 `data` 32 MiB、清单 35 MiB、最多 2,048 项资源、单项 100 MiB。配置和资源合计最多 512 MiB，别名按逻辑大小计入上限。资源 ID 为 1–192 个允许的 ASCII 字符，媒体类型采用白名单。应用层还会执行分区、书签和媒体自身的校验。

## 发布与冲突

[传输层](../src/webdav-transport.js)仅访问指定目录下的 `Tablay/`。父目录需已存在。使用 HTTPS 和 UTF-8 Basic，本机回环测试可用 HTTP。禁止跟随重定向和服务器返回的 URL。请求串行，遇到限流立即停止，由上层按 `retryAt` 暂停。登录凭据用于请求认证，不写入同步清单。

- **标准模式**先用专用的 `write-check.txt` 检查强 ETag 和两种条件写。先写资源和 `revision-<sha256>.json`，再用 `If-None-Match: *` 创建入口或用 `If-Match` 更新入口。缺少可靠前置条件时仅允许下载。遇到 412 不自动覆盖。
- **历史模式**通过一次 `Depth: 1` 的 PROPFIND 读取 `history/`，要求完整的 207 XML，包含目录本身。连接测试只用 `history-check.txt` 探测写权限。提交文件本身即清单，名称为 `commit-<revision>-<time>.<bytes>.<count>[-<parent>…].json`，三个数用小写 36 进制表示。父标识取相对路径 `history/<文件名>` 的 UTF-8 SHA-256 前 24 个十六进制字符。[历史解析器](../src/webdav-history.js)拒绝缺失父节点、环、重复标识或分页。并发提交保留为不同分支，最多支持五个末端。目录达到 650 项时暂停写入，仍可下载。列表达到 750 条响应或超过 4 MiB 时拒绝处理。请勿自行改名或清理历史链。
- **同步决策**由[同步协调器](../src/webdav-sync.js)比较本机和远端各自的基线。首次双边有数据时确认方向。独立改动按[分区族](../src/webdav-snapshot.js)合并，同一区域冲突须用户选择。历史分叉通过 `download(head,{revision})` 选取，解决时显式传入 `resolve:true`。恢复上一版使用 `previous:true`，只更新本机。

上传必须传入已检查的 `expected`，空目录传 `null`。资源完成后复查远端和本机 `check`，发布后再读取入口。中断可能留下未引用的内容块，重试先核验并复用。客户端不会移动或删除云端文件。

## 同步边界

- [启动入口](../src/webdav-boot.js)只处理状态、按钮和调度。未连接时不加载传输和媒体逻辑。各页对同一配置使用互斥锁，[请求记录](../src/webdav-rate.js)按源共享。首次使用或更换地址时只请求当前站点。
- [本地适配](../src/webdav-local.js)先导出配置分区和独立库目录，确有变化时才加载正文、磁贴和壁纸附件。[资源适配](../src/webdav-resources.js)不读取浏览器原生书签。恢复时已有独立库保留设备上的命名和搜索授权，缺失的正文可从已验证副本补回。独立库目录和 `book:` 文件同属 `libraries`，与工作区的可编辑副本分开比较。
- [凭据存储](../src/webdav-vault.js)默认只保留在扩展的会话存储。用户选择持久保存时，在设备的 IndexedDB 中存放不可导出的 AES-GCM 密钥和密文，绑定本机连接标识、用户名和目录。此机制没有隔离同源代码的能力。网盘上的配置和素材可由服务器读取。
- [同步决策](../src/webdav-sync.js)将本机和远端的分区摘要分别作为基线。两端内容相同时只更新版本记录。自动同步使用已有授权，遇到需要新权限或选择的分支时暂停。配置提交、撤销与文件导入共用 [ConfigBackup](../kernel/backup.js)。

## 离线验证

```sh
npm run typecheck
node --test tests/webdav_transport.test.cjs tests/webdav_engine.test.cjs tests/webdav_history.test.cjs tests/webdav_pack.test.cjs
```

构建 Full 后可执行 `npm run test:storage`。其中 [双设备测试](../tests/dav_browser.py) 在本机回环地址运行临时 WebDAV 服务，浏览器测试配置只预授此回环地址并压缩等待间隔。[调度测试](../tests/dav_auto.py) 验证搜索、设置、后台、并发和凭据到期。[大量书签测试](../tests/dav_large.py) 还检查两端布局一致性、恢复与撤销、增量写入和空检查读取次数。上述浏览器测试不验证真实网盘限额和首次站点授权弹窗。

协议单测使用替代的 fetch 与[内存服务器](../tests/webdav_server.cjs)，覆盖认证、超时、限流、条件写、断线恢复、分叉、仿坚果云目录响应、分块去重和损坏数据。真实服务的兼容性需另行验证。
