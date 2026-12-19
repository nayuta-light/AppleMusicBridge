# 发布到 GitHub 与 BetterNCM Plugin Market 清单

项目已按**方案 A**（GitHub Actions 自动编译并推送干净的 `release` 分支）准备好全部文件。只需完成下面 3 步即可发布：

## 第 1 步：替换 GitHub 用户名占位符
全局搜索并将 `YOUR_GITHUB_USERNAME` 替换为你的实际 GitHub 用户名（共涉及 5 个文件）：
- `plugin/manifest.json`
- `plugin/index.js`
- `README.md`
- `LICENSE`
- `docs/plugin-market-submission/AppleMusicBridge.json`

> PowerShell 一键替换示例（在仓库根目录执行，把 `你的用户名` 换成真实用户名）：
> ```powershell
> $u = "你的用户名"
> foreach ($f in @("plugin/manifest.json","plugin/index.js","README.md","LICENSE","docs/plugin-market-submission/AppleMusicBridge.json")) {
>   $c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)
>   $c = $c.Replace("YOUR_GITHUB_USERNAME", $u)
>   [System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding($false)))
> }
> ```

## 第 2 步：推送到 GitHub 并触发自动构建
1. 在 GitHub 新建公开仓库 `AppleMusicBridge`（不要勾选初始化 README / LICENSE）。
2. 安装 Git 后（如 `winget install Git.Git`），在仓库根目录执行：
   ```powershell
   git init -b main
   git add -A
   git commit -m "feat: initial open-source release"
   git remote add origin https://github.com/你的用户名/AppleMusicBridge.git
   git push -u origin main
   ```
3. 打开仓库的 **Actions** 页面，等待 `Build & Publish BetterNCM Plugin` 执行完成（绿勾）。
   - 执行成功后会自动生成干净的 `release` 分支，内含 `manifest.json`、`index.js`、`preview.jpg` 与 `bridge/AppleMusicBridge.exe` 等运行文件。
   - 如需同时生成 GitHub Release 下载包，再推一个标签：`git tag v1.0.0; git push origin v1.0.0`。

## 第 3 步：向 BetterNCM 官方插件商店提 PR
1. Fork [`BetterNCM/BetterNCM-Plugins`](https://github.com/BetterNCM/BetterNCM-Plugins)。
2. 将本仓库中的 `docs/plugin-market-submission/AppleMusicBridge.json` 复制到 Fork 仓库的 `plugins-list/AppleMusicBridge.json`。
3. 提交 Commit 并向 `BetterNCM/BetterNCM-Plugins` 发起 **Pull Request**。
   - 可以在 PR 描述里注明：本插件桥接程序由 GitHub Actions 在 `windows-latest` 从开源代码自动构建，使用需自备正版 Apple Music 订阅与 .NET 10 Runtime。
4. PR 合并后，官方自动脚本会抓取 `release` 分支并上架到 Plugin Market。
