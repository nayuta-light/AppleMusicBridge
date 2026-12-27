# AppleMusicBridge

面向**已订阅 Apple Music 用户**的网易云音乐 PC 客户端（BetterNCM）桥接插件：通过系统自带的 Microsoft Edge **WebView2** 加载正版 Apple Music 网页播放器，将任意地区（`TR` / `US` / `JP` / `HK` / `CN` 等）的订阅曲库与网易云客户端播放流无缝整合。

> **免责声明**：本项目仅用于学习交流与个人合法订阅的跨客户端整合体验，**不包含任何 DRM 破解、抓包或音频下载功能**。使用前请自行持有有效的 Apple Music 订阅。本项目与 Apple Inc.、网易公司均无任何隶属或合作关系。

---

## 核心功能

- **灰歌与试听自动接管播放**：在网易云任意歌单播放灰歌或受限 30 秒试听曲目时，自动按「歌名 + 歌手 + 专辑 + 时长」在 Apple Music 曲库中匹配原版音频播放；支持未装解灰插件时直接双击置灰歌行匹配播放，并在设置页手动切换并记忆候选版本。
- **搜索页直搜单曲 / 歌手 / 专辑 / 歌单**：在网易云顶部搜索页自动展示 Apple Music 直搜卡片，支持搜索单曲、歌手（查看热门单曲与专辑）、专辑（浏览完整曲目，含单曲专辑循环）和**歌单**（浏览并整单连播 Apple Music 官方/用户歌单），一键收藏到 Apple Music 资料库。
- **「下一首播放」插队队列**：在搜索结果、专辑/歌单曲目及「我喜欢的音乐」AM 右键菜单支持一键 **`⏭ 下一首播放`**，当前歌曲（无论网易云还是 AM）播完后无缝播放插队曲目，播完自动回到原队列。
- **「我喜欢的音乐」时间轴混排 & 右键菜单**：收藏的 AM 歌曲带红色 `AM` 标签，按收藏时间混排显示在网易云「我喜欢的音乐」歌单中（支持歌单内搜纯 AM 歌曲及右键播放/插队/复制/移除）；左下角控制栏红心与全屏歌词页红心统一联动。
- **底栏快捷换源 & 点击歌手/专辑直达详情**：播解灰歌时底栏自动出现小巧 `[AM]` 徽标，点击就地弹出候选版本切换浮层；直放 AM 歌曲时点击底栏歌手名或全屏页歌手/专辑名直接跳转到对应 Apple Music 详情页。
- **完整控制栏 / 全屏 / 桌面歌词 / Windows 媒体卡片联动**：支持进度拖拽快进、快捷键（`Space` / `Ctrl+←/→` / 媒体键）、混合随机播放（网易云 + AM 一起洗牌）、原生桌面歌词、任务栏缩略图与 **Windows 系统媒体浮层（SMTC）高清封面及控制同步**。
- **双语翻译与罗马音歌词（`[音]` / `[译]`）**：优先解析 Apple Music 官方 TTML 逐字/逐行/纯文本歌词，缺失时回退酷狗 KRC / 网易云 / LRCLIB，自动去除 `(Remastered)` 等版本后缀提升命中率，支持 `RefinedNowPlaying` 原生纯文本滚动概览与防残留校验。
- **双端防重播仲裁、免代理直连与自动热升级**：实时心跳检测 + 音轨归属仲裁，防止 Apple Music 与网易云（含 `LibFrontendPlay` / `crossfade-lfp`）同时发声；桥接端切至国内 CDN 域名 `music.apple.com` + `amp-api.music.apple.com` 并在 API 层无感保持账号地区（支持无代理直连外区订阅，禁用易断流 QUIC 并自动重试）；内置桥接程序自动同步到独立目录启动，避免锁定 `plugins_runtime\` 导致 BetterNCM 报错；`/health` 返回版本号，插件升级后自动热重启旧版桥接进程。
- **配置导出/导入**：支持一键导出/导入收藏列表、手动匹配记忆与混合随机配置 JSON。

---

## 环境要求

1. **系统**：Windows 10 / Windows 11（64 位），已安装 Microsoft Edge **WebView2 Runtime**（系统默认自带）。
2. **网易云音乐 PC 客户端**：建议 **2.10.x** 版本，并已安装 **BetterNCM**。
   - 推荐搭配插件：`LibFrontendPlay`、`RefinedNowPlaying`（全屏歌词，可选）。
   - 目前暂未适配网易云 3.0.x（`ncm3-compatible: false`）。
3. **.NET 10 运行时**（后台桥接服务 `AppleMusicBridge.exe` 依赖）：
   ```powershell
   winget install Microsoft.DotNet.DesktopRuntime.10
   winget install Microsoft.AspNetCore.App.10
   ```

---

## 安装方式

### 方式 A：BetterNCM Plugin Market（推荐）
在网易云音乐顶部打开 BetterNCM 插件商店，搜索 **`AppleMusicBridge`** 点击安装并重启/按 `Ctrl + R` 重载即可（插件内自带由 GitHub Actions 自动编译的 `bridge/AppleMusicBridge.exe`，开箱即用）。

### 方式 B：手动安装（Releases）
1. 前往本仓库 **Releases** 页面下载 `AppleMusicBridge.plugin`。
2. 将其放入 BetterNCM 的 `plugins\` 目录（默认 `C:\betterncm\plugins\`）。
3. 启动网易云音乐（或按 `Ctrl + R` 重载）。

### 方式 C：从源码编译
```powershell
git clone https://github.com/nayuta-light/AppleMusicBridge.git
cd AppleMusicBridge
dotnet build AppleMusicBridge.csproj -c Release
```
将 `bin\Release\net10.0-windows\` 中的运行文件（排除 `*.pdb`、`*.xml`）放入 `<BetterNCM目录>\AppleMusicBridge\` 或 `<插件目录>\bridge\`，并将 `plugin\` 打包为 `AppleMusicBridge.plugin`。

---

## 首次登录

1. 打开网易云音乐 → **BetterNCM 插件设置** → **`AppleMusicBridge`**。
2. 点击 **「打开 Apple Music 窗口（登录 / 手动控制）」**。
3. 在弹出窗口右上角登录你的 Apple ID（完成双重验证）。
4. 顶部状态栏显示 `已连接 · 已登录 (地区代码)` 后，点击 **「隐藏到后台」**（或直接关闭窗口，会自动隐藏常驻）。
5. 登录数据保存在 `%LOCALAPPDATA%\AppleMusicBridge\webview-data\`（商店升级插件不会丢失登录态；手动独立安装若存在 `webview-data\` 则优先沿用原目录）。

---

## 常见问题

- **更新后没生效？** 重载网易云即可。
- **提示桥接服务未连接？** 确认已安装 `.NET 10 Desktop Runtime` 与 `ASP.NET Core Runtime 10`，或点击设置页中的 **「重启桥接服务」**。
- **排查状态**：浏览器访问 `http://127.0.0.1:19688/health` 或 `http://127.0.0.1:19688/debug`（正常应为 `ready: true, authorized: true, previewOnly: false, widevine: "ok"`）。
- **反馈问题**：请到 [GitHub Issues](https://github.com/nayuta-light/AppleMusicBridge/issues) 提交并附上 `/debug` 截图

---

## 📄 开源协议

本项目基于 [MIT License](LICENSE) 开源。
