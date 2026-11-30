# 知我 · Windows 公开预览

用本机面板管理任务、日程和日记。桌面版使用本地数据库，首次打开使用合成初始数据。

- 公开预览使用独立的应用标识与存档目录，可与原知我并存。
- 公开预览保留日用面板，个人课程资料、旧神通档案、模型和真实存档未随包分发。清醒时光和健身家庭联动未在此公开版本启用。
- Windows 安装包在 GitHub Releases。更新前可从应用备份自己的记录。

## 构建

Windows 需要 Node.js、Rust、Visual Studio C++ 构建工具以及 WebView2。在 PowerShell 运行：

```powershell
cd desktop-lab
npm ci
npm run test:core
npm run build:installer
```

反馈问题或提交 PR 时，请附具体步骤和合成示例。
