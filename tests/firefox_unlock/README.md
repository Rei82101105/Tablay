# Tablay · Firefox 安卓解锁测试 0.1

此包供当前 Tablay 开发电脑使用。它不替换正式扩展，不会读取桌面或隐私空间。手机不用装额外的服务。测试页只在内存中加密随机数据，刷新页面会清空测试进度。安卓的凭据提供方可能保存或同步名为 Tablay Test 的通行密钥。仅在自己的设备和可信电脑上测试。

## 扩展测试

1. 手机使用 Firefox 安卓正式版 150 或更高版本，已录入指纹并开启锁屏。保存 Firefox 中未提交的内容，启动和停止扩展调试会重启手机 Firefox。
2. 打开安卓「开发者选项 → USB 调试」和 Firefox 设置里的「通过 USB 远程调试」。接上能传输数据的 USB 线，解锁并允许本机调试。只连接一台设备。
3. 在 Windows 上双击 1-Firefox-Android.cmd，按回车，按手机提示允许调试。保持命令窗口开启。测试页应自动打开，也可从 Firefox 的扩展菜单点击 Tablay · 解锁测试。
4. 双指在指纹图标附近向外张开，或点「创建测试密钥」。按系统提示确认，再点「继续验证」或「验证解锁」，直到显示「解锁成功」或错误信息。请留意自己是用了指纹、面部还是锁屏密码，网页只能判断系统验证是否成功。
5. 记录右上角模式、三行结果和底部浏览器版本。如果失败，截图测试页面即可，不要分享系统密码管理器画面。

## 网页对照

扩展失败时，先用 Ctrl+C 结束第一次测试，再双击 2-Local-Control.cmd。通过 USB 把手机的 localhost:18763 转到本机仅监听回环地址的测试页，并在手机上打开 Firefox。若未自动打开，手动在手机 Firefox 输入 http://localhost:18763/ 。不需要安装手机本地服务器。网页使用 localhost，扩展使用预留的 tablay-probe.test 测试域名，两个环境需要分别创建密钥，不能互相解锁。两者的结果可辅助排查，不能单独断定失败原因。

## 结果

- 系统验证「已通过」且本地「解锁成功」代表同一凭据在不同操作中生成了可用于解密的 PRF 结果。只有实际用指纹完成验证才代表本机支持指纹流程。
- 「未返回 PRF」代表此次系统验证没有提供本地解密所需的结果。
- NotAllowedError 可能是取消、超时或当前环境不支持。SecurityError 通常与来源、域名或权限有关。

## 清理

按 Ctrl+C 停止测试，关闭安卓和 Firefox 的 USB 调试，按需撤销电脑授权。可在手机凭据管理器中删除本次测试的 Tablay Test（tablay-probe.test 或 localhost）。无需删除 Tablay 中的任何数据。

## 开发环境

Windows 脚本使用该电脑已配置的 Python 3、Android SDK Platform Tools 和本地缓存的 web-ext 10.10.0。扩展模式调用 Mozilla web-ext 临时安装，未签名，不能在 Firefox 正式版上点开压缩包直接安装。只使用专用测试域名权限，不需要读取浏览历史和书签。

Mozilla 文档 https://extensionworkshop.com/documentation/develop/developing-extensions-for-firefox-for-android/
