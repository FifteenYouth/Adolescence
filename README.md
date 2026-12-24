<div align="center">
  <img src="./prototype/assets/adolescence-128.png" width="96" height="96" alt="Adolescence Icon" />
  <h1>Adolescence</h1>
  <p><strong>macOS Liquid Glass 风格的 Windows 桌面 Emby 与本地媒体播放器</strong></p>
  <p>基于 Electron 45 · React 19 · TypeScript · Tailwind CSS v4 · mpv (<code>gpu-next</code>)</p>
  <p>
    <img alt="Platform" src="https://img.shields.io/badge/Platform-Windows%20x64-0078D4?style=flat-square" />
    <img alt="Electron" src="https://img.shields.io/badge/Electron-45.8.2-47848F?style=flat-square" />
    <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logoColor=white" />
    <img alt="mpv" src="https://img.shields.io/badge/Engine-mpv%20gpu--next-5C2D91?style=flat-square" />
    <img alt="Tests" src="https://img.shields.io/badge/Unit%20Tests-98%20passed-22C55E?style=flat-square" />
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
- **双模并存与极简侧栏**：登录页提供「连接 Emby 服务器」与「进入本地媒体库」双入口，侧栏左下角可无缝切换本地媒体库与多个 Emby 服务器，设置入口收拢在左下角（`Ctrl + ,`）；Emby 与本地模式按模式独立呈现专属侧栏与设置分组。

### 2. 高性能 `mpv` 内核与 PotPlayer 级本地缩略图预览
- **原生内嵌玻璃播放器**：采用透明 DirectComposition 宿主窗口 + `mpv --wid`（`vo=gpu-next`）与 JSON IPC 通信，保留无边框拖窗、置顶小窗、全屏自动加宽进度条与右键玻璃菜单。
- **零回退续播 & 丝滑定位**：起播直接通过 `start=+resume` 定位断点，大跨度拖动优先关键帧（按住 `Shift` 松开精确定位）。播放速度可选至 `4×`；长按方向键会显示设置中的临时倍速（默认 `2×`），松手或失焦后恢复原速，不主动唤起控制栏。
- **本地缩略图瞬时预览**：本地视频获取时长后在后台执行二分法粗到细 **48 帧预热**（600 帧 LRU 缓存，用户悬停即刻让位），结合 `fast_bilinear`、`skiploopfilter=all`、`skipframe=nonkey`、异步 `readFile` 与渲染端/工作进程 **Latest-Wins 单槽调度**，快速扫过进度条无卡顿闪烁。
- **即拖即播与网络直链**：支持全局拖入视频/文件夹、`Ctrl + O` 打开文件、命令行/单双实例策略打开（自动自然排序生成同目录连播队列），以及 `Ctrl + U` 打开 HTTP/HTTPS 直链（自动读取剪贴板并支持可选 `User-Agent` / `Referer`）。
- **硬解渲染与音视频工具**：
  - 2×2 场景预设（默认 / 影院 / 动画 / 夜间）与渲染质量预设
  - 零拷贝 `d3d11va` / 回拷 `d3d11va-copy` 硬解、HDR 直通与色调映射、`display-resample` 帧同步插帧、GLSL 外挂着色器插槽（最多 8 个）
  - 独立缩放算法（`bilinear / spline36 / mitchell / ewa_lanczossharp`）、反交错、ICC 色彩管理、音频源码直通、声道下混、倍速变调校正、字幕模糊匹配与编码探测
  - 实时音频输出设备切换、逐帧步进（`.` / `,`）、画面缩放与水平/垂直镜像翻转
  - WASAPI 独占与响度标准化互斥、「画面与工具」弹窗（画质 EQ、音画/字幕延迟、双字幕、A-B 循环、原分辨率截图、睡眠定时、时间点书签）
  - `I` 键实时诊断浮层（解码路径、编码与帧率、视频码率、实际读取速率、延迟帧、掉帧与网络压力）
- **自动配置档与高级管理**：内置条件自动配置档引擎（动画增强 / 4K HDR 稳流畅 / 网盘防断流，默认关闭可按需启用），提供安全专家 `mpv` 参数黑名单拦截、脱敏 JSON 配置导入导出以及免管理员 HKCU 文件关联脚本（`scripts/file-assoc.ps1`）。

### 3. 本地媒体库与 TMDB 刮削（`node:sqlite`）
- **零原生依赖索引与卷识别**：基于 Electron 内置 Node `node:sqlite` 存储本地片库、播放进度与收藏；通过 Windows 卷 GUID / 序列号 / 卷标追踪移动硬盘，拔出离线不丢进度与收藏，换盘符自动恢复；自动区分本机盘、移动硬盘与网盘挂载目录。
- **子文件夹树与片库分层**：「文件夹」分组自动展示递归子文件夹树（空目录不干扰、单电影包装目录自动折叠），右侧提供面包屑与快捷胶囊筛选；「全部影片」片库视图保持扁平纯视频展示。
- **本地 `.nfo` + TMDB 刮削**：支持自带 TMDB API Key（Electron `safeStorage` 加密存至 `userdata/tmdb.bin`）、自定义反代域名与系统代理；默认仅写入私有缓存目录（`write_nfo` 默认关闭，网盘挂载强制保护）；演职人员头像自动缓存并在缺失时按需懒加载 `w185` 头像；电影/剧集主图与背景图优先级与 Emby 对齐（优先 `Backdrop`，竖版海报墙读取 `posterId`）。
- **真实文件管理（仅本地模式）**：影片卡片与详情页右上角 `...` 菜单新增「重命名文件」（保留原扩展名并同步伴生 `.nfo` / 字幕，剧集目录重命名级联更新子集路径）与「删除本地文件」（校验目录边界后移入系统回收站，可恢复）。

### 4. Emby 片库体验与媒体维护
- **多形态片库浏览**：首页支持「沉浸大图 / 图文并排 / 仅片架」三种布局，全局支持竖版海报 / 横版剧照一键切换、类型/年份/状态筛选、排序与虚拟滚动连续加载（已验证 2048 项大库）。
- **剧集聚合与详情页**：自动按系列聚合电视剧，支持分季切换、分集预览、演职人员按需加载（缺失头像优雅回退）、音轨/字幕起播预选与多版本切换；**电影、单集与整剧详情页均展示文件夹/文件路径媒体信息**。
- **三范围已看标记**：剧集详情页点击「标为已看 ⌄」可分别标记 **当前集 / 当前季 / 整部剧集**；片库卡片与详情页右上角 `...` 菜单支持元数据编辑、在线海报/背景图替换与影片识别。
- **内置媒体库管理中心（管理员）**：侧栏「媒体库管理」提供服务器概览与全库扫描、目录浏览、创建/改名/路径维护、确认删除虚拟媒体库（保留物理文件）以及批量元数据刷新重试。

### 5. 网盘挂载与网络优化（OpenList / RaiDrive）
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
| `Ctrl + O` | 打开本地视频文件 |
| `Ctrl + U` | 打开网络视频直链（支持剪贴板自动识别） |
| `Alt + ←` / `Alt + →` | 浏览历史后退 / 前进 |
| `Esc` | 返回详情页 / 关闭弹窗或菜单 |
| `Space` | 播放 / 暂停 |
| `←` / `→` | 点按快退 / 快进（默认 10 秒）；长按切换临时倍速（默认 350ms、`2×`，可在设置中调整） |
| `X` / `C` / `Z` | 降低 / 提高一个菜单档位（最高 4×） / 恢复 1× |
| `Ctrl + E` / `Ctrl + Alt + E` | 保存 PNG 原画（无字幕） / 含字幕画面；均为保存文件，不会覆盖剪贴板 |
| `W` / `E`，`R` / `T`，`Y` / `U` | 降低 / 提高亮度、对比度、饱和度；每按一次调整 1 |
| `Alt + W` / `Alt + E`，`Q` | 降低 / 提高 Gamma（本应用扩展），还原全部画面调色 |
| `Alt + K`，`Ctrl + Z` / `Ctrl + P` | 顺时针旋转 90°，水平镜像 / 垂直翻转 |
| `↑` / `↓`，`M` | 调高 / 调低 5% 音量，静音 / 取消静音 |
| `.` / `,` | 逐帧前进 / 后退 |
| `Ctrl + ←` / `Ctrl + →` | 上一集 / 下一集 |
| `F` / 双击画面 | 切换全屏 |
| `I` | 显示 / 隐藏实时播放诊断信息 |
| `Shift` + 松开进度条 | 精确帧定位（关闭关键帧吸附） |

---

**设置即时保存**：修改选项后立即应用并写入本机，设置面板、当前分类和滚动位置不会因此关闭或重置；地址和数字在回车或离开输入框时提交，高级参数在离开输入框或按 Ctrl+Enter 时提交。GPU、解码和部分启动参数仍在下次起播时加载。只有「本地媒体库 → 设置 → 元数据刮削」里的 TMDB API Key 需要点击输入框右侧的「保存」。切换其他选项、测试连接或关闭设置均不会保存未提交的密钥。

**本地片库文字语言**：在「本地媒体库 → 设置 → 元数据刮削」分别选择默认的标题和剧情简介语言，还可以按电影、整剧、季、单集单独覆盖。提供常用语言、原始语言和自定义 TMDB 语言代码（如 `ar`、`nl-NL`）；语言列表不代表该作品一定已有对应译文。例：中文标题配日文剧情，整季沿用默认，单集另选原始语言标题。来源是 TMDB 已有的本地化资料，不是机器翻译；无译文时按字段回退，空白不会抹掉已有文本。旧版本的单一语言会迁移为两个默认值。修改设置不会自动联网重刮全库；对已有识别记录，在电影 / 整剧详情的「… → 按刮削语言刷新文字」只更新文本，保留识别 ID、观看进度、收藏、图片和手工 / NFO 元数据。整剧刷新包含季简介与已有分集，季 0 特别篇单独匹配。此功能不改 Emby 服务器的资料。

**播放器右键菜单**：在画面上右键，悬停或点击一级项目展开下一层；↑ / ↓ 选择、→ / ← 进入或返回、Enter 执行、Esc 逐层收起。显示实际播放状态和可用轨道，包含打开文件 / 文件夹 / 网络地址、队列、时间点书签、画面、声音、字幕、截图、窗口和设置。在「视频」中可从像素着色器（GLSL）、HDR 色调映射、硬件解码和反交错分别直达对应设置控件，并查看已配置值；修改立即保存，重新打开影片启动新的播放内核后生效，不会打断当前播放。关闭播放器不会退出片库。保留按钮、快捷键与设置入口，不在菜单中添加当前播放内核没有的功能。

**按播放来源显示菜单**：在本地影片上右键，一级菜单「本地文件夹」会在第二级列出已添加的实际目录；点击一个在线目录即可播放其中已索引的影片，离线目录不可选。Emby 或独立网络流播放时不会显示这些目录或「打开本地文件」，加载外挂字幕仍然可用。

**从资源管理器打开**：双击或使用「打开方式」选中视频时，冷启动只显示播放器；已有实例会接手新文件。只把显式选中的文件加入本地索引，不扫描同目录的视频，也不切换你正在浏览的 Emby 片库。独立文件可在本地「单独打开的视频」找到，之后显式添加该目录进行扫描，会沿用原有条目与观看记录。

**合并多个本地目录**：本地模式的「设置 → 文件夹」支持新建命名媒体库，将已有或新增的目录归入同一个库。在海报墙能看聚合内容，也能进入每个物理根。归组、移动和重命名不重扫；解散分组保留目录、索引、收藏和观看记录。移除单个物理目录是不同操作，会解除该目录索引，不删除磁盘文件。Emby 管理员可以在管理中心概览或对应库的配置中点击「扫描此库」，不会启动全库扫描。

**小窗与极简控制栏**：拖动小窗的任意边或角来调整大小，或 Tab 聚焦右下角后用方向键调整；小窗保持进入时的画面比例，退出后恢复原窗口尺寸和置顶状态。极简样式只缩小传输控件，文字按钮不会一起被缩窄。很小的窗口会为「画面与工具」提供可滚动、可关闭的面板。

**播放器玻璃面板**：播放器可独立选择浅色、深色或跟随应用。默认控制条不透明度 62%、菜单面板不透明度 86%，两者可分别调整，包括右键子菜单。边缘柔和暗幕默认关闭；默认不因控件出现而抬高字幕。

**外挂字幕**：文件选择与拖放共用格式检查。除 SRT、ASS/SSA 和 WebVTT，也支持 PGS 图形字幕（`.sup` / `.pgs`）、VobSub（同名 `.idx` + `.sub` 必须放在一起）和 SAMI、MPL2、LRC 等有时间轴的文本字幕。`.txt` 仅手动添加：须有可识别的时间轴（如 SRT 时间码、MicroDVD 帧号或 VPlayer 时间行），且 mpv 确认能加载；不会把影片旁边的笔记自动当作字幕。

起播、续播和自动切集时默认不显示控制栏。移动播放器内的鼠标即可唤出，键盘用户可按 Tab 导航。后台的缓冲、跳转和按键提示不再反复唤醒整条控制栏；暂停时遵循已有的暂停隐藏设置，打开的菜单仍会保持可操作。首页与详情的“继续播放”会显示上次保存的位置（如“已播 01:23:45”），不是剩余时间或续播回退后的起点。

## 技术栈与 Windows 架构约束

- **桌面壳层**：Electron `45.8.2`（`electron-vite` 构建，主进程与渲染进程严格隔离）
- **前端界面**：React `19` + TypeScript + Tailwind CSS `v4` + TanStack Query + Zustand + Lucide Icons
- **播放内核**：Windows 预编译 `mpv v0.42.0-dev`（`vo=gpu-next` + Named Pipe JSON IPC + `resources/arrows.lua` 按键状态机）
- **两项关键架构设计**：
  1. **中完整性双运行时隔离**：工作区目录可能继承 Windows `Low Mandatory Level` 标签，`scripts/setup.ps1` 会将 Electron 与 `mpv` 安装到 `D:\Program\Adolescence-Runtime\`，避免启动即退（`0x80000003`）与 `mpv --wid` 嵌窗被 UIPI 拦截。
  2. **透明宿主铁律**：播放器宿主窗口保持 `transparent: true`（`#00000000`），避免 Chromium DirectComposition 图层遮挡底层 `mpv` 视频画面；起播黑底与加载条由上层 HUD 的 `.hud-black` 接管至 `playback-restart` 与 `vo-configured` 到位。

---

## 快速开始

### 下载安装（Windows x64）

前往 [GitHub Releases](https://github.com/FifteenYouth/Adolescence/releases) 下载最新的 `Adolescence-Setup-<version>.exe`，双击安装即可使用——安装包已内置 Electron、mpv 与全部运行资源，无需安装 Node.js，也不需要管理员权限。

- 安装时可自定义安装位置：启动安装程序后直接进入「选定安装位置」页面，可直接修改路径，或点击「浏览(B)...」选择任意文件夹（默认 `%LOCALAPPDATA%\Programs\Adolescence`）。
- 按当前用户安装，全程无需管理员权限；安装完成后创建桌面与开始菜单快捷方式，应用数据与配置保存在 `%APPDATA%\Adolescence`（卸载时默认保留）。
- **应用内检查与更新**：安装版可在「设置 → 关于与更新」中检查 GitHub Releases 最新版本，直接下载、校验（SHA-256 / SHA-512）并静默重启更新，无需前往浏览器重新下载。
- 同一 Release 页面还提供免安装的 `win-x64-portable.zip`，解压后运行 `win-unpacked/Adolescence.exe` 即可。

### 环境要求（源码开发 / 打包）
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
pnpm.cmd test     # Vitest 单元与集成测试
pnpm.cmd build    # 类型检查 + 生产构建（更新 out/）
pnpm.cmd smoke    # 解锁桌面下的完整 Electron + mpv 端到端冒烟回归
node tests/association-desktop.mjs  # Windows 冷/热资源管理器文件关联回归（需 ffmpeg.exe）
pnpm.cmd release:win  # 类型检查 + 构建 + 打包 Windows NSIS 安装包（输出到 dist/）
pnpm.cmd pack         # 仅打包 NSIS 安装包（假定已完成 pnpm.cmd build）
pnpm.cmd pack:dir     # 仅生成免安装目录 dist/win-unpacked/
```

如需单独验证 HDR10（BT.2020 + PQ）流程：

```powershell
$env:TEST_HDR = '1'
pnpm.cmd smoke
Remove-Item Env:TEST_HDR
```

---

## 隐私与安全边界

- 所有本地加密凭据（`userdata/servers.bin`、`userdata/tmdb.bin`）、本地片库与缓存（`userdata/local-library/`）、运行缓存（`.cache/`）、构建产物（`out/`）、`resources/mpv/` 与快捷方式（`/Adolescence.lnk`）均已写入 `.gitignore`，不会进入仓库。
- 配置 JSON 导出时自动剔除 TMDB Key、API Key、令牌、密码与服务器列表；专家 `mpv` 参数内置黑名单拦截危险或冲突选项。
- README 中的预览截图均来自本地模拟 Emby 服务与合成测试素材，不包含任何真实服务器地址、账号、令牌或私有媒体路径。
- 建议使用 HTTPS 连接 Emby 服务器；HTTP 仅适用于本机或可信内网环境。
