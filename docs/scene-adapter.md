# 维护 WebWallGL 场景适配

日常构建和本地安装工具只需要 [离线成品](../plugins/wallengine/runtime/) 中的渲染器与许可。桌面扩展选入壁纸引擎时，[打包入口](../tools/scene-adapter.cjs) 核验两份文件的 SHA-256，将它们原样写到扩展的 `plugins/wallengine/vendor/`。文件缺失或字节发生变化会中止打包。没有选入该插件的扩展不加载这些文件。

[Via 单页](../via-build.cjs) 可选配本地壁纸引擎，但不打包 WebWallGL 播放器。[场景播放入口](../plugins/wallengine/browser.js) 只在扩展环境的普通空间启用。能否读取项目内的图片或视频由相应媒体处理逻辑决定。

以下开发步骤仅供维护者在完整源码中使用。本地安装工具包保留 Tablay 的打包脚本和上述两份成品。安装工具包和扩展均不携带 WebWallGL 的源码编译工具、开发缓存或第二份渲染器。

## 从源码复现

基线为 [webwallgl@3.5.1 的发布记录](https://registry.npmjs.org/webwallgl/3.5.1) 对应的 [固定提交](https://github.com/oneincase/webwallgl/tree/faf6a29b4b2cbdb5d95b03ff13e225314f426806/renderer)。仓库的 `plugins/wallengine/vendor/` 保存原始发行文件和授权，仅供对照。

[输入清单](../tools/webwallgl/sources.json) 分别保存两种摘要。`npmIntegrity` 是整个 npm 压缩包的完整性记录，升级时由维护者核验。`npmBundle` 是原版 UMD 播放器的 SHA-256，离线重建和项目单元测试都会核验。离线验证不需要原始 npm 压缩包。清单还逐一锁定上游输入和五个补丁目标的预期内容。

在项目根目录执行以下命令。验证环境为 Node.js 24.11.1 与 npm 11.6.2。首次安装和获取源码需要访问 npm 与 GitHub，之后可离线运行 `npm run verify`。

```sh
cd tools/webwallgl
npm ci --ignore-scripts --no-audit --no-fund
npm run sources
npm run verify
```

- `sources` 只取固定提交中列出的文件，逐个核验并缓存在 `upstream/<commit>/`。已有文件摘要不符会报错，需先检查该缓存文件。
- `verify` 先运行补丁契约测试，再把已核验的输入复制到新的临时目录。按上游 [播放器构建](https://github.com/oneincase/webwallgl/blob/faf6a29b4b2cbdb5d95b03ff13e225314f426806/scripts/build-lib.mjs) 和 [UMD 压缩](https://github.com/oneincase/webwallgl/blob/faf6a29b4b2cbdb5d95b03ff13e225314f426806/scripts/assemble-lib.mjs) 的参数重建原版播放器。原版与发布件的 SHA-256 必须完全一致。
- 仅在原版核对通过后，应用 [独立源码补丁](../tools/webwallgl/tablay.patch)，逐个核对修改后的 TypeScript 文件，并使用 [场景接口声明](../tools/webwallgl/tablay.d.ts) 做严格类型检查。再次编译，核对最终单文件播放器及许可与仓库内离线成品完全一致。
- `npm run stage` 可将候选文件写到开发目录的 `candidate/` 并输出摘要，供人工复核。它仍要求原版和补丁后源码通过校验，不会更新产品或自动接受新的摘要。

### 第三方说明

构建时从固定输入合并 WebWallGL 和 `we-scene` 的 MIT 许可、AMD FidelityFX 的改编说明与许可，以及锁定版本 Mediabunny 的版权和 MPL 2.0 全文。[随附许可](../plugins/wallengine/runtime/webwallgl-license.txt) 列出上游提交和 Mediabunny 对应 npm 包内的 `src/` 源码位置。更新依赖时需同时核对文件内的版权信息和源码位置，重新检查实际进入浏览器播放器的模块。编译工具的依赖版本和分发摘要见[开发依赖锁](../tools/webwallgl/package-lock.json)。

## 保留的行为

挂载、读取本地包、声音输入、暂停和销毁使用 [scene.js](../plugins/wallengine/scene.js) 中的公开接口。其余改动限定在上游 `renderer/src/` 下的五个文件。

| 源码位置 | 升级时需复核 |
| --- | --- |
| `api/index.ts` | 复用内置贴图解码器，保留 `bank.js` 所需的 `parseTex`、`lz4Decompress` 和 `decodePixels`。 |
| `scene/assets.ts` | 在图层解析完成后只绑定一次时钟和动作，保留可见性重算回调。 |
| `scene/loop.ts` | 移除仅供诊断的延迟探测，避免另建 WebGL 上下文、编码大图或启动 Worker。 |
| `scene/scripts.ts` | 使用限幅后的动画步长和脚本变换集合。保留真实输入与声音图层的频谱，无输入时保持静音。 |
| `scene/textures.ts` | 图片属性只接收当前隔离页面中的用户图片令牌。图层实例优先，全部上传结束后提交替换图。未知令牌不发起请求。 |

## 升级、验收和回退

1. 在独立目录核对新版 npm 发布包的完整性、提交、上游构建参数、依赖和许可。确认固定提交与原始浏览器发行件一致，保留原始换行和字节。核实新版公开接口能否替代现有改动。
2. 手工审查源码差异，更新开发目录的依赖锁、输入清单、补丁、接口声明与契约检查。只能根据已审查的源码登记新摘要。检查 `WebWallGL`、`we-scene`、AMD FidelityFX 和 [Mediabunny](https://github.com/Vanilagy/mediabunny) 的归属、许可与对应源码地址。离线成品的 `webwallgl-license.txt` 汇总这些内容。
3. 生成候选件并在独立构建中验证。保持 `scriptTrust: 'off'`、`scripts: false`、`localAssets: 'off'`，禁止新增外部请求或权限。比较相同浏览器、合成场景、分辨率下的首次挂载和多次重开耗时。
4. 复核后将两份候选文件一同替换到 `plugins/wallengine/runtime/`。同步更新 `tools/scene-adapter.cjs`、`tests/scene-adapter.test.cjs` 和 `tests/store_package.py` 的独立预期，重新执行 `npm run verify`。从项目根目录运行下列检查。浏览器用例需要 Playwright、Edge、Chromium 与 FFmpeg，使用临时配置和生成的素材。

```sh
node --test tests/scene-adapter.test.cjs tests/profiles.test.cjs tests/wallpaper_*.test.cjs
node build.cjs --full
python -B -X utf8 tests/scene_renderer.py
python -B -X utf8 tests/wallpaper_local.py
python -B -X utf8 tests/wallpaper_controls.py edge chrome
npm run build:store
python -B -X utf8 tests/store_package.py
```

若出现不兼容，从上一个已验证的 Git 版本一并恢复输入清单、工具链、补丁、离线成品、许可和校验预期。重新构建并复测，不更改用户设置或已保存的壁纸。
