# Adolescence

Windows 桌面 Emby 播放器，Git 已在 `main` 分支建立基线（`71d911c`），目前处于 Phase 1 实机验收收尾阶段。**接手开发请先读 [开发交接](./docs/handoff.md)**，其中包含已验证进度、Windows 运行时约束、待复测问题和下一步工作。

## 在这台电脑上启动

先彻底退出旧窗口，再双击 [Adolescence.cmd](./Adolescence.cmd)，也可以在项目根目录运行 `pnpm.cmd start`。修改源代码后先运行 `pnpm.cmd build`，或使用 `pnpm.cmd dev` 开发。

本机 Emby 已验证可用，登录地址填 `http://localhost:8096`。在其他电脑上运行时，请填写实际服务器地址。

- 还没有服务器时，点击「打开本地视频」即可使用内嵌玻璃播放器。
- 已有 Emby 时，输入服务器完整地址、用户名和密码。反向代理有子路径时应一并填写。建议使用 HTTPS，HTTP 会明文传输登录信息。
- 如挂载服务要求特定请求头，展开「网络设置」填写 User-Agent 和 Referer。点击「测试连接」仅检查服务器公开信息，登录后才能访问片库。
- 电视剧按系列聚合展示并显示未看集数角标；点击卡片进入详情页（支持分季切换、分集列表、媒体规格与演职人员），悬停卡片左上/右下角按钮可直接播放或一键切换「已看 / 未看」。
- 播放使用内嵌透明玻璃 HUD 窗口（自动隐藏、悬停常驻，支持 `Space`、`F` / 双击全屏、±10 秒、倍速、音轨/字幕菜单与播放信息 `I`），不暴露直链 URL 或访问令牌；主窗口底部保留迷你控制条与「回到播放器」按钮。
- 左下角可以添加和切换账号。移除操作只删除本地配置，不会删除服务器账号或影片。

## 恢复开发环境

需要 Windows x64、D 盘、Node.js 24 和 pnpm 9.15.9。在项目根目录的 PowerShell 运行以下命令。

```powershell
. .\scripts\env.ps1
.\scripts\setup.ps1
pnpm.cmd test
pnpm.cmd start
```

安装脚本使用锁文件，禁用依赖生命周期脚本，下载时校验 Electron 与 mpv 的 SHA-256。为避免继承工作区低完整性标签导致启动异常或 `--wid` 嵌窗被 UIPI 拦截，Electron 位于 `D:\Program\Adolescence-Runtime\electron-v45.8.2`，mpv 位于 `D:\Program\Adolescence-Runtime\mpv`（原始下载保留在 `resources/mpv`）。如需指定其他路径，可设置 `ELECTRON_EXEC_PATH` 或 `MPV_EXEC_PATH`。

在项目中执行命令前加载 `scripts/env.ps1`，使依赖、下载和临时文件使用项目下的 D 盘缓存。账号保存在 `userdata/servers.bin`，由系统加密。请勿分享或提交 `userdata/`、`.cache/` 或带访问令牌的 URL。

## 桌面测试

需要可在命令行调用的 FFmpeg，带 libx264 和 libx265。运行时会打开真实 Electron 与内嵌 `mpv` 窗口，校验真实桌面像素输出、全屏切换、剧集聚合、详情页、已看/未看切换、HUD 无 `api_key` 泄露及续播无 `0` 秒跳回。

```powershell
. .\scripts\env.ps1
pnpm.cmd build
pnpm.cmd smoke
$env:TEST_HDR = '1'
pnpm.cmd smoke
Remove-Item Env:TEST_HDR
```

验收范围和未完成项目见 [开发基线与验收记录](./docs/phase-01.md)。视觉原型可从 [prototype/index.html](./prototype/index.html) 打开。
