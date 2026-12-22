<div align="center">
  <img src="./prototype/assets/adolescence-128.png" width="96" height="96" alt="Adolescence Icon" />
  <h1>Adolescence</h1>
  <p><strong>macOS Liquid Glass 风格的 Windows 桌面 Emby 播放器</strong></p>
  <p>基于 Electron 45 · React 19 · TypeScript · Tailwind CSS v4 · mpv (<code>gpu-next</code>)</p>
  <p>
    <img alt="Platform" src="https://img.shields.io/badge/Platform-Windows%20x64-0078D4?style=flat-square" />
    <img alt="Electron" src="https://img.shields.io/badge/Electron-45.8.2-47848F?style=flat-square" />
    <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logoColor=white" />
    <img alt="mpv" src="https://img.shields.io/badge/Engine-mpv%20gpu--next-5C2D91?style=flat-square" />
    <img alt="Tests" src="https://img.shields.io/badge/Unit%20Tests-71%20passed-22C55E?style=flat-square" />
  </p>
</div>

---

## 界面预览

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/home-light.png" alt="浅色首页 · 图文并排" />
      <br /><sub><b>浅色首页</b> · 90% 通透水晶 Liquid Glass 与几何双字标</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/home-dark.png" alt="深色首页" />
      <br /><sub><b>深色首页</b> · 默认随系统自动切换深浅模式</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/series-detail.png" alt="剧集详情页" />
      <br /><sub><b>剧集详情页</b> · 目录媒体信息、音轨/字幕预选与分集浏览</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/settings-appearance.png" alt="设置 · 外观" />
      <br /><sub><b>外观定制中心</b> · 毛玻璃通透度、主题色与排版实时预览</sub>
    </td>
  </tr>
</table>

---

## 核心特性

### 1. macOS Liquid Glass 视觉与高度可定制外观
- **光学液态玻璃体系**：默认启用接近透明的 `90%`「通透水晶」毛玻璃质感，支持 `通透水晶 / 平衡柔雾 / 厚润磨砂` 三档预设与 `0–100%` 连续滑块，提供「减少透明度」无障碍纯色兜底与背景氛围光强度调节。
- **双模式与主题色**：默认跟随系统深浅色切换，支持 5 套主题强调色（活力橙 / 海蔚蓝 / 靛蓝 / 翡翠绿 / 玫瑰红）、3 档卡片圆角及「减弱界面动效」。
- **排版与品牌字标**：对齐原型字体栈（`Inter` + `Segoe UI Variable Text` + `PingFang SC` + `Noto Sans SC`），关闭合成加粗；定制几何黑体「首页」与配套现代无衬线 `Adolescence` 双矢量字标。
- **极简侧栏布局**：设置入口收拢至左下角账号切换旁的图标按钮（`Ctrl + ,`），「打开本地视频」默认收纳至设置「外观」页，可按需开关是否常驻侧栏。

### 2. 高性能 `mpv` 内核与 PotPlayer 级本地缩略图预览
- **原生内嵌玻璃播放器**：采用透明 DirectComposition 宿主窗口 + `mpv --wid`（`vo=gpu-next`）与 JSON IPC 通信，保留无边框拖窗、置顶小窗、全屏自动加宽进度条与右键玻璃菜单。
- **零回退续播 & 丝滑定位**：起播直接通过 `start=+resume` 定位断点，大跨度拖动优先关键帧（按住 `Shift` 松开精确定位），长按方向键 `350ms` 临时 `2×` 倍速并在松手/失焦后自动恢复。
- **本地缩略图瞬时预览**：本地视频获取时长后在后台执行二分法粗到细 **48 帧预热**（600 帧 LRU 缓存，用户悬停即刻让位），结合 `fast_bilinear`、`skiploopfilter=all`、`skipframe=nonkey`、异步 `readFile` 与渲染端/工作进程 **Latest-Wins 单槽调度**，快速扫过进度条无卡顿闪烁。
- **硬解渲染与音视频工具**：
  - 2×2 场景预设（默认 / 影院 / 动画 / 夜间）与渲染质量预设
  - 零拷贝 `d3d11va` / 回拷 `d3d11va-copy` 硬解、HDR 直通与色调映射、`display-resample` 帧同步插帧、GLSL 外挂着色器插槽（最多 8 个）
  - WASAPI 独占与响度标准化互斥、「画面与工具」弹窗（画质 EQ、音画/字幕延迟、双字幕、A-B 循环、原分辨率截图、睡眠定时、时间点书签）
  - `I` 键实时诊断浮层（解码路径、编码与帧率、视频码率、实际读取速率、延迟帧、掉帧与网络压力）

### 3. Emby 片库体验与媒体维护
- **多形态片库浏览**：首页支持「沉浸大图 / 图文并排 / 仅片架」三种布局，全局支持竖版海报 / 横版剧照一键切换、类型/年份/状态筛选、排序与虚拟滚动连续加载（已验证 2048 项大库）。
- **剧集聚合与详情页**：自动按系列聚合电视剧，支持分季切换、分集预览、演职人员按需加载（缺失头像优雅回退）、音轨/字幕起播预选与多版本切换；**电影、单集与整剧详情页均展示文件夹/文件路径媒体信息**。
- **三范围已看标记**：剧集详情页点击「标为已看 ⌄」可分别标记 **当前集 / 当前季 / 整部剧集**；片库卡片与详情页右上角 `...` 菜单支持元数据编辑、在线海报/背景图替换与影片识别。
- **内置媒体库管理中心（管理员）**：侧栏「媒体库管理」提供服务器概览与全库扫描、目录浏览、创建/改名/路径维护、确认删除虚拟媒体库（保留物理文件）以及批量元数据刷新重试。

### 4. 网盘挂载与网络优化（OpenList / RaiDrive）
- **自定义请求头**：连接设置内支持填写 `User-Agent` 与 `Referer`，适配百度网盘等需要特定请求头的挂载场景。
- **5 档缓存预设**：内置均衡 / 快速起播 / 高码率 / 弱网 / 自定义配置，支持 D 盘着色器、ICC 与可选磁盘缓存，规避无效 `reconnect` 参数并采用 `libcurl` 兼容超时与起播稳缓冲。
- **远端预览保护**：远端 Emby / 网盘视频优先读取服务器 BIF 时间轴缩略图；无 BIF 时仅在指针落定且网络缓冲健康时按需抽帧（可在设置中切换为「仅 BIF」或「关闭」）。
- **安全账号管理**：使用 Windows 系统加密存储保存 Emby 访问令牌（不保存明文密码），支持多服务器/多账号快速切换与确认移除。

---

## 快捷键速查

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl + K` | 聚焦全局搜索 |
| `Ctrl + ,` | 打开设置中心 |
| `Alt + ←` / `Alt + →` | 浏览历史后退 / 前进 |
| `Esc` | 返回详情页 / 关闭弹窗或菜单 |
| `Space` | 播放 / 暂停 |
| `←` / `→` | 点按快退 / 快进 10 秒；长按 350ms 临时 `2×` 倍速 |
| `Ctrl + ←` / `Ctrl + →` | 上一集 / 下一集 |
| `F` / 双击画面 | 切换全屏 |
| `I` | 显示 / 隐藏实时播放诊断信息 |
| `Shift` + 松开进度条 | 精确帧定位（关闭关键帧吸附） |

---

## 技术栈与 Windows 架构约束

- **桌面壳层**：Electron `45.8.2`（`electron-vite` 构建，主进程与渲染进程严格隔离）
- **前端界面**：React `19` + TypeScript + Tailwind CSS `v4` + TanStack Query + Zustand + Lucide Icons
- **播放内核**：Windows 预编译 `mpv v0.42.0-dev`（`vo=gpu-next` + Named Pipe JSON IPC + `resources/arrows.lua` 按键状态机）
- **两项关键架构设计**：
  1. **中完整性双运行时隔离**：工作区目录可能继承 Windows `Low Mandatory Level` 标签，`scripts/setup.ps1` 会将 Electron 与 `mpv` 安装到 `D:\Program\Adolescence-Runtime\`，避免启动即退（`0x80000003`）与 `mpv --wid` 嵌窗被 UIPI 拦截。
  2. **透明宿主铁律**：播放器宿主窗口保持 `transparent: true`（`#00000000`），避免 Chromium DirectComposition 图层遮挡底层 `mpv` 视频画面；起播黑底与加载条由上层 HUD 的 `.hud-black` 接管至 `playback-restart` 与 `vo-configured` 到位。

---

## 快速开始

### 环境要求
- Windows x64（建议预留 D 盘缓存空间）
- Node.js `24+`、pnpm `9.15.9`
- 可选：系统 PATH 中安装带 `libx264` / `libx265` 的 `ffmpeg`（用于运行桌面自动化冒烟测试）

### 恢复环境并启动

```powershell
# 1. 加载项目环境变量（将依赖、缓存与临时文件定向至 D 盘）
. .\scripts\env.ps1

# 2. 安装依赖、下载并校验 Electron 与 mpv（SHA-256），生成开发快捷方式 Adolescence.lnk
.\scripts\setup.ps1

# 3. 开发模式 / 构建并启动
pnpm.cmd dev
# 或：
pnpm.cmd build
pnpm.cmd start
```

> 本机也可直接双击根目录的 `Adolescence.lnk` 或运行 `Adolescence.cmd` 启动。目录迁移、升级 Electron 或更换图标后，退出播放器执行 `pnpm.cmd icon` 即可重建图标与快捷方式。

### 常用命令与测试

```powershell
. .\scripts\env.ps1
pnpm.cmd check    # TypeScript 类型检查（tsc --noEmit）
pnpm.cmd test     # Vitest 单元测试（7 个测试文件 / 71 项断言）
pnpm.cmd build    # 类型检查 + 生产构建（更新 out/）
pnpm.cmd smoke    # 解锁桌面下的完整 Electron + mpv 端到端冒烟回归
```

如需单独验证 HDR10（BT.2020 + PQ）流程：

```powershell
$env:TEST_HDR = '1'
pnpm.cmd smoke
Remove-Item Env:TEST_HDR
```

---

## 文档导航

- [开发交接与当前状态 (`docs/handoff.md`)](./docs/handoff.md)
- [Phase 6：媒体库管理中心与深色模式 (`docs/phase-06.md`)](./docs/phase-06.md)
- [Phase 5：播放器性能引擎与观影工具 (`docs/phase-05.md`)](./docs/phase-05.md)
- [Phase 4：设置中心与流选择体验 (`docs/phase-04.md`)](./docs/phase-04.md)
- [Phase 3：播放队列、故障恢复与验收项 (`docs/phase-03.md`)](./docs/phase-03.md)
- [Emby API 参考手册 (`docs/emby-api-guide.md`)](./docs/emby-api-guide.md)
- [视觉原型主稿 (`prototype/index.html`)](./prototype/index.html)

---

## 隐私与安全边界

- 所有本地加密账号凭据（`userdata/servers.bin`）、运行缓存（`.cache/`）、构建产物（`out/`）、`resources/mpv/` 与快捷方式（`/Adolescence.lnk`）均已写入 `.gitignore`，不会进入仓库。
- README 中的预览截图均来自本地模拟 Emby 服务与合成测试素材，不包含任何真实服务器地址、账号、令牌或私有媒体路径。
- 建议使用 HTTPS 连接 Emby 服务器；HTTP 仅适用于本机或可信内网环境。
