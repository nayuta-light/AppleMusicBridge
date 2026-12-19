# AppleMusicBridge

面向**已订阅 Apple Music 用户**的网易云音乐 PC 客户端（BetterNCM）桥接插件：通过系统自带的 Microsoft Edge **WebView2** 加载正版 Apple Music 网页播放器，将任意地区（`TR` / `US` / `JP` / `HK` / `CN` 等）的订阅曲库与网易云客户端播放流无缝整合。

> **免责声明**：本项目仅用于学习交流与个人合法订阅的跨客户端整合体验，**不包含任何 DRM 破解、抓包或音频下载功能**。使用前请自行持有有效的 Apple Music 订阅。本项目与 Apple Inc.、网易公司均无任何隶属或合作关系。

---

## ✨ 核心功能

- **灰歌自动接管播放**：在网易云任意歌单播放灰歌时，自动按「歌名 + 歌手 + 专辑 + 时长」在 Apple Music 曲库中匹配原版音频播放；支持在设置页手动切换并记忆候选版本，未收录时自动回退原有解灰音源。
- **任意地区自动锁定与记忆**：首次未登录默认打开 `/us/home`（避免被 GeoIP 自动跳去国区），登录后自动调用 `/v1/me/storefront` 识别并记住账号真实地区（`webview-data/storefront.txt`），后续启动一步直达账号所属曲库。
- **搜索页直搜 Apple Music 曲库**：在网易云顶部搜索页自动展示 Apple Music 直搜卡片，支持搜索网易云完全没有的曲目并一键收藏到 Apple Music 资料库。
- **「我喜欢的音乐」时间轴混排 & 红心联动**：收藏的 AM 歌曲带红色 `AM` 标签，按收藏时间混排显示在网易云「我喜欢的音乐」歌单中；左下角控制栏红心与全屏歌词页红心统一联动。
- **完整控制栏 / 全屏 / 桌面歌词 / 任务栏联动**：支持进度拖拽快进、快捷键（`Space` / `Ctrl+←/→` / 媒体键）、混合随机播放（网易云 + AM 一起洗牌）、原生桌面歌词与任务栏缩略图控制。
- **双语翻译与罗马音歌词（`[音]` / `[译]`）**：优先解析 Apple Music 官方 TTML 逐字/逐行歌词，缺失时回退酷狗 KRC / LRCLIB，自动对齐时间轴偏移并补全翻译与拉丁罗马音（自动过滤汉字空耳，韩语按音节分隔并支持连音规则）。
- **双端防重播仲裁 & 插件兼容**：实时心跳检测 + 音轨归属仲裁，防止 Apple Music 与网易云（含 `LibFrontendPlay` / `crossfade-lfp`）同时发声；关闭网易云时立即停播并自动退出后台服务。
- **配置导出/导入**：支持一键导出/导入收藏列表、手动匹配记忆与混合随机配置 JSON。

---

## 📦 环境要求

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

## 🚀 安装方式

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

## 🔐 首次登录

1. 打开网易云音乐 → **BetterNCM 插件设置** → **`AppleMusicBridge`**。
2. 点击 **「打开 Apple Music 窗口（登录 / 手动控制）」**。
3. 在弹出窗口右上角登录你的 Apple ID（完成双重验证）。
4. 顶部状态栏显示 `已连接 · 已登录 (地区代码)` 后，点击 **「隐藏到后台」**（或直接关闭窗口，会自动隐藏常驻）。
5. 登录数据保存在 `%LOCALAPPDATA%\AppleMusicBridge\webview-data\`（商店升级插件不会丢失登录态；手动独立安装若存在 `webview-data\` 则优先沿用原目录）。

---

## ❓ 常见问题

- **更新后没生效？** 在网易云主窗口按 `Ctrl + R` 热重载即可。
- **提示桥接服务未连接？** 确认已安装 `.NET 10 Desktop Runtime` 与 `ASP.NET Core Runtime 10`，或点击设置页中的 **「重启桥接服务」**。
- **排查状态**：浏览器访问 `http://127.0.0.1:19688/health` 或 `http://127.0.0.1:19688/debug`（正常应为 `ready: true, authorized: true, previewOnly: false, widevine: "ok"`）。
- **反馈问题**：请到 [GitHub Issues](https://github.com/nayuta-light/AppleMusicBridge/issues) 提交并附上 `/debug` 截图（注意不要泄露个人账号信息）。

---

## 📄 开源协议

本项目基于 [MIT License](LICENSE) 开源。
