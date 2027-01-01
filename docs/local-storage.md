# 本机配置、恢复与可携带备份

Tablay 0.9.0 保留 0.8.x 的本机分区和导出格式。旧版本不识别动态磁贴新增字段，使用过这些功能后请先保留新版备份和媒体原件。排查启动或保存问题时，先看 `tablay.config.v1` 的 `schemaVersion`。键名保留了旧版本的名字。值为 v2 时，仅复制这个键会漏掉网站库和桌面等分区。跨设备迁移请通过「数据与备份」导出 `Tablay.json`，并单独保存独立书签库的原始 HTML 和本地壁纸文件。

| 用途 | 格式 | 能否单独还原 |
| --- | --- | --- |
| 小配置、原有配置 | 本机内联 v1 | 配置内容在一个 JSON 中。它引用的媒体、权限和浏览器数据另行保存。 |
| 大型工作区 | 本机分区 v2 | 同一浏览器配置空间内的记录头、暂存日志和 IndexedDB 共同组成快照。 |
| 用户导入和导出 | 可携带的 v1 JSON | 网站和设置直接存在文件内。附加校验信息可省略。外部资源和权限受目标设备限制。 |

## 本机数据放在哪里

[记录头](../kernel/config-store.js)、[分区模型](../kernel/config-blocks.js)、[读写流程](../kernel/config-repository.js) 和 [数据库](../kernel/config-database.js) 由 Full 和 Lite 共用。[Full 的分区定义](../src/config-storage.js) 决定哪些字段拆分。

| 位置 | 内容 |
| --- | --- |
| `localStorage` 的 `tablay.config.v1` | 当前记录。成功替换这个值才算发布。 |
| `tablay.config.v1.previous` | 上一份恢复记录。可能是 v1 或 v2，也可能不存在。 |
| `tablay.config.v1.pending.<id>` | 单个不可变块的文本。只有当前或上一代索引引用它时，读取配置才会使用它。 |
| `tablay.config.v1.lastSweepDay` | 最近一次成功空闲清扫的 UTC 天数，用于限制执行频率。 |
| IndexedDB `tablay.config.parts`，版本 1，表 `blocks` | 键为块 ID，值为文本。数据库按需打开，写入请求使用严格持久性选项。 |

v2 在顶层保留启动偏好等内联字段，另含 `schemaVersion: 2` 和 `tablayStorage`。其中索引协议的 `version` 当前为 1，与外层版本分别演进。

- `shape` 描述独立字段、按子键拆分的分组和直接保存文本的分组。Full 将 `pages`、`otherDesktop`、`bookRows`、`placements`、`widgetPages`、`siteStamp`、`fileSources` 各自拆块。`desktopData` 和 `siteLibraries` 按子键拆块，头中保留空对象。桌面布局保留原字符串，其余块使用 JSON 文本。
- `revision` 是本次发布的 32 位十六进制标识。`parent` 指向前一分区版本，首次拆分时为 `null`。`changed`、`removed` 记录有变化的分区名，不能据此判断所有内联偏好是否相同。
- 大部分网站库和布局按来源单独保存。每类分组可用的行数由索引剩余容量均分。超过时只把过大的那类按原顺序分页，每页通常容纳 32 项，键名为 `分组名:#页码`。超大集合自动增大页容量，保留所有数据。修改其中一个值只替换该页，增删或调整顺序可能影响后续页。
- `parts` 最多包含 512 行。每行是 `[分区名, 块 ID, 文本长度, 校验值]`。块 ID 由创建它的版本标识和序号组成，复用旧块时保留原 ID。长度按 JavaScript 字符串的 UTF-16 编码单元计。分区名或 ID 重复、路径非法、引用不完整会使索引失效。
- 块校验使用分区名和文本计算 32 位 FNV-1a 值。索引的 `check` 另行覆盖版本标识、父版本、分区定义、引用目录及变更清单。它们用于发现意外损坏，不能证明来源可信，也不覆盖所有内联设置。读取后仍须通过当前版本的业务模型校验。

同一块可以由两代记录共同引用。若共享块损坏，两代都可能读不出来。浏览器清除站点或扩展数据也可能同时清掉两代。重要资料应另存一份导出文件。

## 启动、迁移和保存

1. [Full 启动](../src/app.js) 和 [Lite 启动](../kernel/app.js) 只把缺失的主键视为首次安装。空字符串进入解析失败流程。读取 v2 时逐块核对长度和校验值。有效暂存可直接用于重开，暂存损坏时查找同 ID 的持久副本。副本通过验证后才清除内容仍未变化的损坏日志。
2. Full 在首次打开经验证的内联 v1 时尝试迁移。默认门槛为序列化文本超过 16,384 个 UTF-16 编码单元，且有可拆分内容。迁移从原始记录重新拆块，先写 IndexedDB，再逐字回读比较，最后复核主记录仍未改变。验证失败或另一页已提交时保留可用的旧记录。
3. 迁移只改变存放方式。已有 `.previous` 会保留。没有旧备份时，空间允许则保留 v1 原文。若重复原文会超额，经过持久化回读验证后可以只替换主记录。随后的正常编辑仍按两代轮换，不能将这种例外用于内容变更。
4. 普通编辑只分配有变化的块。先同步写入新增的暂存日志，复核期望版本，保存恢复点，再发布新头。主记录写入失败时尝试恢复仍归本次操作控制的旧备份，并清理未发布的新日志。发布后才异步把块转入 IndexedDB，等待事务完成后删除日志。事务失败或标签页提前退出时，后续启动仍可从已发布头引用的日志重试。
5. 大型导入可以先写入并核验候选块，确认应用时只复用内容完全一致的候选项。预写失败可以回到同步暂存路径。两种存储都空间不足时，保存会失败，界面应提示用户。预写成功本身不会切换当前配置。

Lite 没有自己的工作区拆分定义，可以按已有记录携带的定义读取分区，保留不参与编辑的字段。Via 不启用分区写入。隐私桌面使用自己的会话读写接口，跳过公共配置迁移和清扫。公共配置中的网站、标题和布局可能以明文存在，普通存储不提供隐私空间的隔离。

### 调用约定

界面通过 `configRepository` 读写配置。`configStore` 只管理记录头，单独调用它无法写入、核验或回收分区。

| 接口 | 调用方需要保证的条件 |
| --- | --- |
| `configStore.read()`、`configStore.previous()` | 读取当前和上一代的记录原文。只有 `null` 表示键不存在。 |
| `configStore.publish(expected, next)`、`configStore.migrate(expected, next)` | 普通发布会轮换恢复点。迁移仅供已验证的等价内容使用。两者在发现主记录过期时返回 `false`，存储错误可能抛出。 |
| `configStore.probe(units, nonce)` | [创建书签副本](../plugins/bookmarks/file-ui.js)时可用一次性临时键试写预计的额外空间。传入唯一标识并处理异常。测试通过不代表后续写入必定成功。 |
| `open(raw, parsed?)`、`accept(snapshot)` | 前者恢复本次候选内容。调用方完成模型验证和版本检查后才采用快照。后者也会安排有效日志的转存。 |
| `startup(raw, restore)` | Full 与 Lite 的公共启动入口。仅把已验证的恢复点发布到仍匹配的主记录。其他标签页已发布时追上最新一代。返回值表示本页是否发布了恢复点。 |
| `preserveOnBoot(raw)` | 已接受的分区快照、延迟或失败的大配置迁移仅需绘制界面。不要在首次绘制时重新打包并写入数据。 |
| `upgrade(snapshot)` | 仅在已验证的旧版快照上尝试迁移。使用返回的 `raw` 和修订信息继续启动。 |
| `commit(expected, project, change?, external?, stage?)` | 同步提交。成功返回已发布的字符串，无变化时可返回原值。版本不符返回 `false`，存储异常可能抛出。布局快速路径需要完整的前后布局映射，无法确认时再调用 `project` 生成完整配置。 |
| `withStaged(expected, data, apply)` | 预写候选块后调用 `apply`。令牌仅在此次同步应用期间有效。应用前还要复核对话框、来源和当前版本。 |
| `value(raw)`、`capture(raw)`、`layouts(raw)` | 前两者使用已采用的版本，还原编辑或撤销所需内容。`capture` 返回延迟还原函数。任意磁盘版本应通过 `open` 读取。Full 可用 `layouts` 只加载布局引用。 |
| `flush()` | 等待当前已排队的转存与定向清理结束。后台失败可能留下日志，测试持久性还需独立读库核实。 |
| `recover(failed, previous)`、`recovered(failed)` | 前者属于记录头，要求两份原文仍与验证时一致。只有恢复成功后，才调用仓库的后者释放可识别的过期块。 |
| `forgetPrevious()` | 由仓库清除恢复点并安排不再被引用的块退出。删除恢复点会失去对应的回退机会。 |

## 恢复边界和并发

启动期间尚未注册跨页监听。读取完成时若另一页连续提交，原来读取的内容可能已经退出两代保留范围。启动流程会重新读取最新值，最多尝试四次。如果版本持续变化，会保留本机记录并提示稍后重开。先检查本机和内核版本，再读取任何可能已经改变格式的字段或数据库分区。

主键存在但记录损坏时，启动流程先尝试完整读取并验证上一代，再复核磁盘状态。回退成功后，主记录与恢复点暂时是同一份内容。主键完全缺失时走首次安装流程，不自动查找孤立的恢复点。请勿通过删除主键触发恢复。

无法验证恢复点或版本已经改变时，不应使用默认值覆盖原记录。新版协议或 Full 无法识别的新增分区定义走 `NEWER_CONFIG`，数据库暂不可用或启动所需站点资源加载失败走 `CONFIG_IO`。这两类情况保留主记录并提示重试或升级，避免把临时故障误判为数据损坏。

标签页依据保存时的完整记录字符串检查过期，并通过 `storage` 事件追赶其他页的更新。编辑对话框、拖放和草稿可能延后同步。发现过期时，普通提交会拒绝写入。**多键 localStorage 操作没有原子比较交换保证**。两个标签页极接近地写入仍可能相互覆盖。Web Locks 用于协调候选块与清扫，不能把全部编辑变成跨页事务。备份恢复、配置撤销和多页同步也各有独立的版本条件。

### 清理时机

- 正常提交只检查已退役记录给出的块 ID。删除前重新读取当前和上一代的引用。确认两代都不再使用的暂存日志会同步清理，避免移入隐私空间后马上关页留下旧的公开副本。数据库中的块在异步队列中复核后清理。延迟转存可能在另一页已经清理后才完成，因此还会复核其发布版本。恢复成功、切回内联和放弃候选导入也会安排定向清理。
- 已采用分区快照的页面，在具备 Web Locks 时可于约 30 秒后等待空闲机会。成功清扫之间至少相隔 7 个 UTC 日序。普通拖动不会扫描数据库。导入和迁移预写期间持共享锁，清扫只尝试立即可用的排他锁。
- 清扫先从持久存储核实主备引用。只有头未变化、引用可读且校验通过，才枚举数据库键并清理不可达的已知格式 ID。异常、争用和无法识别的情况均保守处理。未知格式键会保留。
- 异常关页可能留下从未发布且只存在于 `localStorage` 的暂存键。另一页正在同步提交时也会出现相同状态，空闲清扫不会凭“尚未被引用”删除这类日志。缺少锁能力或长期没有空闲窗口时，也可能保留更多数据。
- 壁纸文件、磁贴图片和图标缓存有自己的存储与生命周期。本地配置块的清扫不会遍历这些媒体库。

## 导出、导入与权限

[备份入口](../kernel/backup.js) 和 [可携带封装](../kernel/config-records.js) 处理 v1 文件。Full 由 [配置转换层](../src/config-transfer.js) 和已安装的提供方准备可导出内容。备份包含可读的网址、设置，按具体配置还可能包含书签副本、图片磁贴和插件数据。应按敏感文件保管。

- v1 文件上限为 **8,000,000 个 UTF-8 字节**。导出会尝试紧凑 JSON。可选索引生成失败或加入索引后超限时，允许退回不带索引的 v1。基础内容仍超限则报错。Full 对未标明 `schemaVersion` 的旧搜索组迁移文件另设 3,000,000 字节上限。
- `tablayRecords` 是可选的一致性信息。版本 1 使用规范化 JSON 和 SHA-256。Full 可附带分区摘要，Lite 可只保留整体核验能力。缺少摘要的旧文件仍可预览。信息不匹配、不支持或无法核实时会提示用户，后续仍需模型与权限检查。摘要不能证明文件作者身份。
- 导出会排除安装令牌、内联背景和本机文件定位信息。壁纸按类型保留预设或匹配信息，本地媒体原件应另行保存。导入无法匹配时可能退回默认壁纸。浏览器目录授权和媒体访问能力不会随 JSON 转移。
- 预览阶段读取已具备的权限。只有用户确认后，才由当前安装的组件为选中的选项发出浏览器授权请求。拒绝一项时，依赖它的选项也会跳过或降级。导入文件本身不能声明任意权限，也不会安装插件。来自 Lite 的纯基础配置只更新基础字段。
- 主配置提交成功后再发布已准备好的附加效果。个别附加设置可能失败并产生提示。撤销配置受保存版本限制，不撤销浏览器已经授予的权限。

旧版程序不能据此假定能直接打开本机 v2。验证降级或换机兼容性时应使用导出的 v1 文件和独立浏览器配置，保留原环境与外部资源。

## 未来的 WebDAV 接入边界

**当前没有 WebDAV 客户端、配套账号、后台同步或服务器服务。** [Full 的索引工具](../src/config-index.js) 可以在本地生成、比较和组装可携带分区。它不保存远端凭据，也不执行网络传输。

1. `snapshot` 和 `partition` 对已清理的备份内容分组。分组包括设置、外观、壁纸、搜索、工作区、图片及各 `layout.<id>`。可携带索引最多 256 项。布局数量过多时，按 ID 排序组成 `layouts.<页码>`，使仅有枚举顺序差异的两份文件保持相同摘要。页与独立布局共享工作区冲突规则。字节预算与本机分区的 512 块限制各自独立。
2. `diff` 描述差异，`plan(base, local, remote)` 依据共同祖先列出上传、下载、删除和冲突候选。布局、工作区和图片按同一依赖组判断冲突，不自动决定哪边覆盖另一边。
3. 若以后接入 WebDAV，应由独立传输层处理授权、连接、远端版本条件和失败重试。传输的内容应取自可携带快照，避免上传原始本机记录头、暂存日志或整个浏览器数据库。
4. `assemble(index, read)` 通过调用方提供的读取函数核对分区标识、预算、内容和摘要。组装后的数据仍须经过正常导入预览、权限判断和版本复核，再由本机仓库提交。冲突处理与服务端提交策略还需要单独实现。

## 复现与验收

在完整源码的根目录执行。类型检查使用项目锁定的开发依赖。浏览器用例需要 Python、Playwright、Edge 和 Chromium，测试使用临时配置与合成数据。请勿将日常浏览器配置目录作为测试输入。

```sh
npm run typecheck
node --test tests/config_*.test.cjs
node build.cjs --full
node build.cjs --lite
python -B -X utf8 tests/config_quota.py edge chrome --dist dist
python -B -X utf8 tests/config_database.py edge chrome --dist dist
python -B -X utf8 tests/store_recovery.py edge lite-edge --dist dist
python -B -X utf8 tests/portable_compat.py dist
python -B -X utf8 tests/partition_libraries.py dist
python -B -X utf8 tests/partition_media_recovery.py dist
python -B -X utf8 tests/partition_startup_race.py dist --targets edge extension
python -B -X utf8 tests/partition_start_guards.py
python -B -X utf8 tests/partition_transactions.py
python -B -X utf8 tests/privacy_partition.py
python -B -X utf8 tests/partition_private_bookmarks.py
```

| 用例 | 核验重点 |
| --- | --- |
| [config_quota.py](../tests/config_quota.py) | 生成四份各含 80 万个汉字的布局字符串。先实际验证浏览器能存一份却不能重复写两份，再分别测试已有备份和没有备份时的迁移。检查原备份、单字段修改、块 ID 复用与重开。若浏览器配额未触发，测试会明确报告夹具不适用。 |
| [config_database.py](../tests/config_database.py) | 5,000 个站点、两个标签页、暂存或主键写入失败、模拟事务中断后关页、重开重放、读取被拒和块损坏恢复。 |
| [store_recovery.py](../tests/store_recovery.py) | Full 与 Lite 的旧版读取、异常恢复、过期提交和备份写入失败。 |
| [config_retention.test.cjs](../tests/config_retention.test.cjs) | 用可控时钟、锁和延迟写入复现清扫竞争、迟到写入、切回内联、损坏恢复后的释放及未知日志保留。 |
| [partition_libraries.py](../tests/partition_libraries.py) | 513 份网站副本和各自的磁贴布局，覆盖从旧版升级和从旧文件导入，再编辑和重开。 |
| [partition_media_recovery.py](../tests/partition_media_recovery.py) | 撤销导入后，用恢复副本打开三套网站库，核对磁贴引用及图片字节。 |
| [partition_startup_race.py](../tests/partition_startup_race.py) | 暂缓一页读取，另一页提交两次并清理初始记录。慢页应追上最新记录，且不改变主记录和恢复点。 |
| [partition_sync_recovery.py](../tests/partition_sync_recovery.py) | 首次读取失败后通过其他页恢复可写。同步读取期间打开编辑窗时，旧列表无法覆盖新版本。 |
| [partition_start_guards.py](../tests/partition_start_guards.py) | 打开数据库、写入或回读失败时保留原文与备份。较新的格式即使出现未知字段或缺块也不会被降级。 |
| [partition_transactions.py](../tests/partition_transactions.py) | 浏览器中交错执行预写、清扫与提交。模拟请求成功后整笔事务中止，验证重新打开时可重放日志。 |
| [privacy_partition.py](../tests/privacy_partition.py)、[partition_private_bookmarks.py](../tests/partition_private_bookmarks.py) | 验证隐私空间、媒体转移、普通备份、移入后的同步排除和浏览器原件边界。 |
| [portable_compat.py](../tests/portable_compat.py) | Full 与 Lite 的导出、导入、摘要及授权边界。另有 0.7.29.1 独立构建时，可追加 `--legacy <旧构建目录>` 验证文件往返。 |

这些测试不能模拟所有浏览器的磁盘故障、强制断电或跨进程写入时序。配额测试验证的是实际浏览器的本机存储容量，不代表同体积内容一定符合 JSON 导出上限。
