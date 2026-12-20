# Adolescence

Windows 桌面 Emby 播放器，目前处于 Phase 1 实机验收阶段。**接手开发请先读 [开发交接](./docs/handoff.md)**，其中包含真实播放记录、待复测问题和下一步工作。

## 在这台电脑上启动

双击 [Adolescence.cmd](./Adolescence.cmd)。也可以在项目根目录运行 `pnpm.cmd start`。这两个入口都使用上一次构建的桌面应用。修改源代码后运行 `pnpm.cmd build`，或使用 `pnpm.cmd dev` 开发。

本机 Emby 已验证可用，登录地址填 `http://localhost:8096`。在其他电脑上运行时，请填写实际服务器地址。

- 还没有服务器时，点击「打开本地视频」即可使用 mpv。
- 已有 Emby 时，输入服务器完整地址、用户名和密码。反向代理有子路径时应一并填写。建议使用 HTTPS，HTTP 会明文传输登录信息。
- 如挂载服务要求特定请求头，展开「网络设置」填写 User-Agent 和 Referer。点击「测试连接」仅检查服务器公开信息，登录后才能访问片库。
- 点击横版卡片开始播放。mpv 在独立窗口播放，主窗口底部可以暂停、跳转、切换音轨或字幕、全屏和停止。
- 左下角可以添加和切换账号。移除操作只删除本地配置，不会删除服务器账号或影片。

## 恢复开发环境

需要 Windows x64、D 盘、Node.js 24 和 pnpm 9.15.9。在项目根目录的 PowerShell 运行以下命令。

```powershell
. .\scripts\env.ps1
.\scripts\setup.ps1
pnpm.cmd test
pnpm.cmd start
```

安装脚本使用锁文件，禁用依赖生命周期脚本，下载时校验 Electron 与 mpv 的 SHA-256。Electron 位于 `D:\Program\Adolescence-Runtime\electron-v45.8.2`，mpv 位于 `resources/mpv`。如需指定其他 Electron 路径，可将 `ELECTRON_EXEC_PATH` 设置为相同版本的可执行文件完整路径。

在项目中执行命令前加载 `scripts/env.ps1`，使依赖、下载和临时文件使用项目下的 D 盘缓存。账号保存在 `userdata/servers.bin`，由系统加密。请勿分享或提交 `userdata/`、`.cache/` 或带访问令牌的 URL。

## 桌面测试

需要可在命令行调用的 FFmpeg，带 libx264 和 libx265。运行时会打开 Electron 与 mpv 测试窗口，使用本机回环服务和独立测试数据目录。

```powershell
. .\scripts\env.ps1
pnpm.cmd build
pnpm.cmd smoke
$env:TEST_HDR = '1'
pnpm.cmd smoke
Remove-Item Env:TEST_HDR
```

验收范围和未完成项目见 [开发基线与验收记录](./docs/phase-01.md)。视觉原型可从 [prototype/index.html](./prototype/index.html) 打开。
