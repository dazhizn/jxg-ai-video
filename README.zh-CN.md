# JXG AI Video（中文说明）

[English](./README.md) | 简体中文

独立开发的 Obsidian AI 视频生成插件：**文生视频**、**图生视频**、**首尾帧生视频**。不依赖第三方插件、作者托管服务或账号积分体系，不包含图片生成、聊天、知识库、工作流编辑器等无关功能。使用本插件需自备所选视频服务商的 API Key，详见「网络与隐私」。

## 功能

- 右侧边栏视频生成面板：生成方式切换、Vault 图片选择与预览、提示词、模型与参数、状态、结果视频预览。界面按主流商业 AI 视频工具重做：自绘模型选择列表（能力摘要）、胶囊参数选项、卡片化素材区、带进度的任务状态，适配 300–700px 侧栏宽度与深浅主题。
- 首尾帧生视频：首帧和尾帧分别读取、校验并真实传给服务商（不同服务商使用各自的上传/字段）。
- 多服务商、多模型：按模型能力动态显示参数，不支持的模型/参数在提交前直接报错。
- 设置页：API Key、服务地址、连接测试、默认模型与默认参数、保存目录、日志与错误记录（Key 自动脱敏）。
- 生成成功后自动保存到 Vault 指定目录。

## 当前内置模型

| 服务商 | 模型 | 模式 | 说明 |
| --- | --- | --- | --- |
| 智谱 BigModel | `cogvideox-flash` | 文生 | **官方免费模型（0 元/次）**；5/10s，720p/1080p，16:9 或 9:16，提示词 ≤512 字符 |
| 智谱 BigModel | `cogvideox-flash`（图生） | 图生 | **官方免费**；首帧 Base64 传入（PNG/JPG ≤5MB）；仅首帧，不支持尾帧 |
| MiniMax 开放平台 | `MiniMax-Hailuo-02` | 文生 / 图生 / 首尾帧 | 768P（6/10s）、1080P（6s）；图片以 Data URL 传入 |
| fal.ai | `kling/v4.5-preview/text-to-video` | 文生 | 3–45s，480p/1080p，7 种画幅 |
| fal.ai | `kling/v4.5-preview/image-to-video` | 图生 / 首尾帧 | 3–45s，480p/1080p；尾帧需提示词 |
| fal.ai | `fal-ai/kling-video/v3/pro/image-to-video` | 图生 / 首尾帧 | 3–15s，可开关原生音频 |

模型清单与参数约束在 `src/core/models.ts` 中集中管理；API 字段依据见 `docs/VIDEO_PLUGIN_ARCHITECTURE.md`。

## 网络与隐私

- **需自备服务商 API Key**：本插件不内置密钥、额度或代理服务，需自行在所选服务商注册账号并配置 API Key。部分服务商/模型收费（如 MiniMax、fal.ai），智谱 BigModel 的 `cogvideox-flash` 为官方免费模型；实际价格、额度与可用性以服务商为准，本插件不收取任何费用。
- **网络使用**：仅在生成任务（以及点击「测试连接」）时向所选服务商发起 HTTPS 请求：
  - 智谱 BigModel（`https://open.bigmodel.cn/api/paas/v4`）：提交文生/图生任务、查询任务状态、获取生成结果。提交内容包含提示词、参数及所选图片。
  - MiniMax（`https://api.minimax.io`、`https://api.minimax.cn`）：提交文生/图生/首尾帧任务、查询任务状态、获取生成结果。提交内容包含提示词、参数及所选图片。
  - fal.ai（`https://queue.fal.run`、`https://rest.fal.ai` 及服务商返回的结果下载地址）：上传所选图片、提交文生/图生/首尾帧任务、查询任务状态、下载生成视频。
- **一键安装器（可选，仅桌面端）**：安装器会从 CNB 镜像（`https://cnb.cool/dazhizn.ocg/jxg-ai-video`）下载发布文件后复制到 Vault；插件本体不会向 CNB 发起请求。
- **无遥测**：插件不包含统计、追踪、广告、自动更新或远程代码加载，不会向上述服务商以外的第三方发送数据。
- **本地保存**：设置、API Key、默认参数、脱敏后的运行日志与结果历史保存在 Vault 的插件配置数据中（`.obsidian/plugins/jxg-ai-video/data.json`）。API Key 在本地明文保存，请勿分享该文件；生成的视频保存在 Vault 的保存目录内。卸载插件不会自动删除已生成的视频文件。

## 开发

```bash
npm install
npm run typecheck
npm test          # vitest 单测：请求组装 / 校验 / 编排 / 脱敏
npm run build     # 生成 main.js
```

## 安装到 Obsidian

### 方式一：社区市场（需能访问 GitHub）

在 Obsidian 中打开「设置 → 第三方插件 → 浏览」，搜索 **JXG AI Video** 并安装。

### 方式二：一键安装器（无代理 / 国内网络推荐）

无需访问 GitHub。安装器从 CNB 镜像下载并校验 SHA256，自动定位 Vault、安装并启用插件：

- **Windows**：下载 [install-windows.bat](https://cnb.cool/dazhizn.ocg/jxg-ai-video/-/releases/download/2.0.7/install-windows.bat)，退出 Obsidian 后双击运行（如出现「Windows 已保护你的电脑」，点「更多信息 → 仍要运行」）。
- **macOS**：下载 [jxg-installer-macos.zip](https://cnb.cool/dazhizn.ocg/jxg-ai-video/-/releases/download/2.0.7/jxg-installer-macos.zip)，解压后双击 `install-macos.command`（如提示未验证，右键 → 打开）。

> 插件本体使用不需要 GitHub，只需能访问所配置的服务商 API。Obsidian 自带的社区市场安装与自动更新走 GitHub；无代理环境更新时重新运行新版安装器即可（保留插件设置）。安装器仅支持桌面端；iOS 请使用社区市场（需访问 GitHub）。

### 方式三：手动安装

1. 从 [CNB 镜像离线包](https://cnb.cool/dazhizn.ocg/jxg-ai-video/-/releases/download/2.0.7/jxg-ai-video.zip) 或 [2.0.7 Release](https://github.com/dazhizn/jxg-ai-video/releases/tag/2.0.7) 下载。
2. 将 `main.js`、`manifest.json`、`styles.css` 复制到你的 Vault 目录：

```
<Vault>/.obsidian/plugins/jxg-ai-video/
```

3. 重启 Obsidian，在「设置 → 第三方插件」中启用 **JXG AI Video**。详细步骤见 `docs/LOCAL_INSTALLATION_GUIDE.md`。

## 使用

1. 打开设置 → JXG AI Video，填写智谱 BigModel（免费）、MiniMax 或 fal.ai 的 API Key，点击「测试连接」。
2. 点击左侧功能区视频图标，或命令面板搜索「打开视频生成面板」。
3. 选择生成方式与模型，填写提示词/选择图片，点击「生成视频」。
4. 完成后视频自动保存到 Vault 的保存目录（默认 `JXG-AI-Video`），面板内可直接播放。

## 文档

- `docs/VIDEO_PLUGIN_AUDIT.md` — 独立开发评估与能力边界说明
- `docs/VIDEO_PLUGIN_ARCHITECTURE.md` — 架构与 API 接入方案
- `docs/VIDEO_PLUGIN_TEST_REPORT.md` — 测试报告
- `docs/LOCAL_INSTALLATION_GUIDE.md` — 本地安装与验收指南

## 许可

MIT。本项目由 JxgAI 独立开发与维护，版权归 JxgAI 所有，详见 `LICENSE` 与 `NOTICE`。

作者主页：[GitHub](https://github.com/dazhizn) · [CNB](https://cnb.cool/u/vens)
