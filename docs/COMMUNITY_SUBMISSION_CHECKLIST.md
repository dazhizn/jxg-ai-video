# JXG AI Video 上架 Obsidian 社区插件市场合规排查清单

排查与整改日期：2026-12-27
排查对象：JXG AI Video `2.0.6`（`manifest.id = jxg-ai-video`）
当前结论：**已提交 `community.obsidian.md` 并完成自动审核（`Completed`，无可阻断错误）；草稿状态，待点击 Publish 公开**。2.0.6 审核中的源码/README 警告已在 `2.0.7` 修复并复核，剩余仅为自定义设置页的声明式 API 提示与非阻断建议（详见第六节）。

作者主页（用户确认，2026-12-27）：

- GitHub：`https://github.com/dazhizn`（`manifest.authorUrl`；社区目录提交时绑定的 GitHub 账号，已上架 JXG 插件均在此账号下）
- CNB：`https://cnb.cool/u/vens`

官方依据（2026-12-27 在线核对）：

- [Submit your plugin](https://docs.obsidian.md/plugins/releasing/submit-plugin)
- [Submission requirements for plugins](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins)
- [Developer policies](https://docs.obsidian.md/community-directory/developer-policies)
- [Plugin guidelines](https://docs.obsidian.md/plugins/releasing/guidelines)
- [Manifest reference](https://docs.obsidian.md/Reference/Manifest)

---

## 一、阻断项（B1 仅剩目录提交一步）

| 编号 | 状态 | 处理结果 |
| --- | --- | --- |
| B1 | **GitHub 部分已完成（17:53），目录提交待用户操作** | 已创建公开仓库 `https://github.com/dazhizn/jxg-ai-video`（`main` 分支初始提交 `dee0cc8`，仅源码/文档入库，`main.js`、`node_modules/`、`.workbuddy/`、`.obsidian-test-profile/`、`data.json` 均未入库）；已推送 tag `2.0.6` 并创建 Release `https://github.com/dazhizn/jxg-ai-video/releases/tag/2.0.6`，附件 `main.js`（82,678B）、`manifest.json`（337B）、`styles.css`（50,101B）均为 `uploaded`，下载校验 `main.js` SHA-256 与本地一致。剩余：在 `community.obsidian.md` 用 Obsidian 账号登录、绑定 GitHub 账号 `dazhizn`、添加插件并处理自动审核反馈 |
| B2 | **已完成（17:39）** | `manifest.authorUrl` 由不存在的 `https://github.com/JxgAI` 改为 `https://github.com/dazhizn`；README 作者信息同时列出 GitHub 与 CNB 主页 |
| B3 | **已完成** | README 新增「网络与隐私」：说明需自备服务商账号/API Key、部分服务商收费；列出智谱 BigModel、MiniMax、fal.ai 的请求地址与用途；说明提示词、参数与所选图片会提交给所选服务商；声明无遥测、无广告、无自动更新；说明配置/API Key/脱敏日志存于本地 `.obsidian/plugins/jxg-ai-video/data.json`（Key 明文）及生成视频的保存位置 |
| B4 | **已完成** | `.gitignore` 新增 `.workbuddy/`、`data.json` 并去除重复行；`docs/LOCAL_INSTALLATION_GUIDE.md`、`docs/VIDEO_PLUGIN_TEST_REPORT.md` 中的本机绝对路径、个人 Vault 名全部替换为 `<Vault 路径>`、`<Vault>`、`<项目目录>`、`<Obsidian 安装目录>` 等占位符，仓库第一方文件中私有路径 0 命中 |
| B5 | **已完成** | `manifest.description` 改为动作开头的英文描述：`Generate AI videos from text, images, or start and end frames with your own API keys, and save the results to your vault.`（121 字符、半角句点结尾、无 emoji/特殊字符），与同作者已上架插件风格一致 |

## 二、审核高风险项（Plugin guidelines，已全部整改）

| 编号 | 状态 | 处理结果 |
| --- | --- | --- |
| H1 | **已完成** | 删除 `src/main.ts` 中 `onunload` 的 `detachLeavesOfType`；保留监听清理，视图 `onClose()` 负责中断生成、释放 Blob URL、取消订阅 |
| H2 | **已完成（视觉布局保持不变）** | Hero 插件名改用同类的 `div.jxg-settings-hero-title`；三个分区标题改用 `new Setting(containerEl).setName(...).setHeading()` 并加 `jxg-settings-section-heading` 类，用 CSS 还原原 `h3` 样式；`h4` 改为同类的 `div`（`jxg-provider-name`、`jxg-settings-subheading`）并保持原样式；「默认生成设置」按「Avoid "settings" in settings headings」改为「默认生成」。设置页内已无 `h1–h6` 标签 |
| H3 | **已完成** | `src/ui/VideoView.ts` 两处 `cancelBtn.style.display` 改为 `toggleClass("is-hidden", !this.running)`；`styles.css` 增加 `.jxg-video-view .jxg-actions .jxg-secondary-btn.is-hidden { display: none; }`；取消按钮显示/隐藏行为不变 |
| H4 | **已完成** | 根目录新增 `versions.json`：`{ "2.0.6": "1.7.2" }` |

## 三、建议优化项（非阻断，逐步完善）

| 编号 | 状态 | 说明 |
| --- | --- | --- |
| L1 | 保留 | `src/main.ts` 保留 1 处错误级 `console.error`（配置监听器异常）；指南仅禁止不必要的 debug 输出，默认 console 只显示 error，可接受 |
| L2 | 保留（设计固定值） | CSS 中独立十六进制颜色仅用于品牌渐变（`#5b21b6`/`#4f46e5`/`#2563eb`）与视频黑边/遮罩/白字；其余颜色使用 Obsidian CSS 变量；无 `!important`、无全局元素覆盖 |
| L3 | 待验证 | `isDesktopOnly: false`，无 Node/Electron API；`color-mix()`、`@container` 需在现代 WebView 验证（旧版 iOS/Android 可能缺失部分颜色或单列回退） |
| L4 | 待验证 | `minAppVersion: 1.7.2`，本轮隔离实例验证环境为 Obsidian 1.16.2（2026-12-27 实际安装版本）；1.7.2 尚未实测，同作者已上架插件使用同一最低版本 |
| L5 | 待验证 | 真实视频生成链路仍未用真实 API Key 实测；提交审核前建议完成一次端到端生成并记录 |
| L6 | 已披露 | API Key 本地明文存于 `data.json` 已在 README 如实说明；后续可评估更高版本 SecretStorage 迁移 |
| L7 | **已完成** | `.gitignore` 去重并补充 `.workbuddy/`、`data.json` |
| L8 | 可选 | 可后续补充 GitHub Actions 自动发布流水线（非必需） |
| L9 | **已完成** | `docs/` 两个文件已脱敏；是否随公开仓库保留由用户决定 |

## 四、已核查通过项

| 检查项 | 结果与依据 |
| --- | --- |
| 根目录必备文件 | `README.md`、`LICENSE`（MIT，Copyright 2026 JxgAI）、`manifest.json`、`versions.json` 均存在 |
| `manifest.json` 字段 | `id: jxg-ai-video`（仅小写字母和连字符、不含 `obsidian`、不以 `plugin` 结尾）；`name: JXG AI Video`（不含 `Obsidian`、`Plugin`、无 emoji/特殊字符）；`version: 2.0.6`（SemVer `x.y.z`）；`description` 121 字符、动作开头、半角句点结尾；`author: JxgAI`；`authorUrl: https://github.com/dazhizn`；`isDesktopOnly: false` 且无 Node/Electron API；未填 `fundingUrl` |
| 名称与 ID 唯一性 | 2026-12-27 `community-plugins.json`（12,253 条）：无 `jxg-ai-video`、无 `JXG AI Video`；同作者已有 `jxgai-image-creator`、`jxg-image-manager` |
| 源码与构建 | 完整 TypeScript 源码公开可审查；`main.js` 为 esbuild production 构建（与官方模板一致，不构成混淆）；`main.js` 仅 `require("obsidian")`；版本横幅 `2.0.6` |
| 安全 API 检查 | 源码 0 处 `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`eval`/`new Function`；未使用全局 `app`、Node 内置模块、`process`、`child_process`、`localStorage`、`fetch`、`XMLHttpRequest`；网络统一 `requestUrl` |
| 文件与 Vault API | `app.vault.readBinary/createBinary/createFolder/getAbstractFileByPath`、`normalizePath`、`fileManager.trashFile`；无硬编码 `.obsidian` 访问；仅用 `vault.adapter.getResourcePath` 取 Vault 内资源 URL |
| 资源释放 | `registerView`、`registerDomEvent` 管理生命周期；`VideoView.onClose()` 中断 `AbortController`、恢复 Blob URL、取消设置订阅；`onunload` 已不再卸载视图 |
| 禁用政策 | 无广告、无遥测、无自更新/自动安装、无网络加载主题资产、无混淆代码；MIT 开源；非 fork；无 Obsidian 商标混淆；第一方文件中无原作者/Sample 代码残留 |
| 样式与 UI 合规 | 源码 0 处 `.style.`；设置页 0 个 `h1–h6` 标签；取消按钮用类切换；无全局样式覆盖 |
| 产物与单测 | `npx tsc --noEmit -skipLibCheck` 通过；`npx vitest run`：7 个测试文件、62 项全部通过；生产构建产出 `main.js` 82,678 字节、`styles.css` 50,101 字节、`manifest.json` 337 字节、`versions.json` 22 字节 |
| 隔离实例验证 | Obsidian 1.16.2 隔离 Vault 实测：插件加载版本 `2.0.6`、`authorUrl` 生效、设置页打开正常；Hero/分区标题/子标题/服务商名计算样式与原字号字重边距一致，设置页无 `h1–h6`；面板打开正常，取消按钮空闲 `display:none` + `is-hidden`、运行态显示、均无内联 style；已清理测试 Vault |
| 已安装 Vault | 已覆盖 `<Vault>` 插件目录的 `main.js` / `manifest.json` / `styles.css`（与构建产物 SHA-256 一致），未改动 `data.json`；重启或停用再启用后生效 |

## 五、剩余步骤（发布操作）

1. ~~在 `dazhizn` 下创建公开仓库并推送源码~~ —— 已完成（`https://github.com/dazhizn/jxg-ai-video`，`main` 分支）。
2. ~~创建 tag `2.0.6` 的 GitHub Release 并上传三个附件~~ —— 已完成；后续 `2.0.7` 修订版已发布：`https://github.com/dazhizn/jxg-ai-video/releases/tag/2.0.7`。
3. ~~在 `community.obsidian.md` 登录 Obsidian 账号并绑定 GitHub 账号 `dazhizn`，添加插件~~ —— 已提交，自动审核 `Completed`；草稿条目 `https://community.obsidian.md/account/plugins/jxg-ai-video`，待点击 **Publish** 公开。

## 六、社区目录审核结果与 2.0.7 处理（2026-12-27 18:07–18:45）

| 审核项 | 级别 | 处理 |
| --- | --- | --- |
| README 不含英文 | Warning | 已修复：`README.md` 改为英文主体，中文说明移至 `README.zh-CN.md` 并互链；分支预览扫描已无此警告 |
| `setTimeout` / `clearTimeout`（`src/core/http.ts:60,65`） | Warning | 已修复：改为 `window.setTimeout` / `window.clearTimeout` |
| `listModels` 已定义但未使用（`src/ui/VideoView.ts:8`） | Recommendation | 已修复：删除未使用导入 |
| `SettingsTab` 未实现 `getSettingDefinitions()`（`src/ui/SettingsTab.ts:8`） | Warning | 保留：自定义设置页依赖 `display()`，迁移声明式 API 会改变现有排版与功能命名；非阻断 |
| `display()` 自 1.13.0 弃用（`SettingsTab.ts:195,290`） | Recommendation | 保留：同上 |
| Release 资产缺少 GitHub artifact attestations | Recommendation | 保留：需新增 CI 工作流与构建证明，非阻断，可后续评估 |
| Vault 枚举（`vault.getFiles()` 扫描历史视频） | Recommendation | 保留：历史视频扫描功能所需，仅本地读取 |
| 剪贴板访问 | Recommendation | 保留：复制路径功能所需，由用户点击触发 |

复核结果：`2.0.7`（commit `1210c50`）自动审核 `Completed`；`main` 分支预览扫描（commit `bc3c93d`）`Completed`。当前条目为草稿状态，未公开。

可选：上架前在移动端和 Obsidian 1.7.2 各做一次实际打开验证；用真实 API Key 完成一次端到端生成。

---

### 改动范围记录

- 2026-12-27 首次排查：新增本清单文件，未改代码。
- 2026-12-27 17:39：`manifest.json` 的 `authorUrl` 改为 `https://github.com/dazhizn`。
- 2026-12-27 17:43–17:50 合规整改：修改 `manifest.json`（`description`）、新增 `versions.json`、`README.md`（披露与作者主页）、`.gitignore`、`src/main.ts`、`src/ui/SettingsTab.ts`、`src/ui/VideoView.ts`、`styles.css`、`docs/LOCAL_INSTALLATION_GUIDE.md`、`docs/VIDEO_PLUGIN_TEST_REPORT.md`；未改核心功能、参数约束、模型/服务商命名、设置项/按钮/命令/视图命名与页面排版结构；已重新构建并同步到 Vault。
- 2026-12-27 18:07–18:45 目录审核与 2.0.7：按审核反馈修改 `src/core/http.ts`（`window.setTimeout/clearTimeout`）、`src/ui/VideoView.ts`（删未用导入）、`README.md`（英文主体）+ 新增 `README.zh-CN.md`、版本号 `2.0.7`（manifest/package/package-lock/esbuild/versions.json）；构建、测试通过，发布 `2.0.7` Release 并同步 Vault；社区目录草稿审核与分支预览扫描均 `Completed`，待 Publish。
- 2026-12-27 17:53 GitHub 发布：`git init -b main` → 初始提交 `dee0cc8` → tag `2.0.6` → 推送 `dazhizn/jxg-ai-video` → 创建 Release 并上传 `main.js`/`manifest.json`/`styles.css`（下载校验通过）。
