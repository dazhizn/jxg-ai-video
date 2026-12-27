# JXG AI Video — 本地安装与使用指南

确认的安装 Vault：`<Vault 路径>`
插件目录：`<Vault 路径>/.obsidian/plugins/jxg-ai-video/`

## 1. 安装状态

已复制以下文件到上述插件目录：

| 文件 | 说明 |
| --- | --- |
| `main.js` | 打包后的插件代码（82,692 字节，版本 2.0.7） |
| `manifest.json` | 插件清单（id：`jxg-ai-video`，版本 2.0.7，作者 JxgAI） |
| `styles.css` | 面板与设置页样式 |

同时已把 `jxg-ai-video` 追加到 `<Vault 路径>/.obsidian/community-plugins.json` 的启用列表。

### 学员/课程一键安装（无需访问 GitHub）

从 CNB 镜像 Release 下载对应系统安装器，退出 Obsidian 后双击运行即可（自动定位 Vault、校验 SHA256、安装并启用插件，保留已有 `data.json`）：

- Windows：`install-windows.bat`
- macOS：`jxg-installer-macos.zip` 解压后运行 `install-macos.command`

下载链接见 `README.zh-CN.md`「安装到 Obsidian」章节。CNB Release 与 GitHub Release 由 `scripts/render-installers.mjs` + `.cnb.yml` 自动对齐。

### 激活步骤

1. 完全退出并重新打开 Obsidian（安装时你的 Obsidian 正在运行，新插件需要重启后加载）。
2. 打开该 Vault，进入「设置 → 第三方插件」，确认 **JXG AI Video** 在已启用插件列表中；若未启用，手动打开开关。
3. 如出现“是否信任该仓库/插件”的提示，确认信任。
4. 点击左侧功能区视频图标（或 `Ctrl+P` 搜索「打开视频生成面板」），右侧边栏出现 **JXG AI Video** 面板。

## 2. 配置 API Key

进入「设置 → JXG AI Video 设置」：

1. **MiniMax 开放平台**
   - API Key：在 MiniMax 开放平台「账户管理 → API Keys」创建，粘贴到密码框（自动保存）。
   - 服务地址：国际站默认 `https://api.minimax.io`；国内站可改为 `https://api.minimax.cn`。
2. **fal.ai**
   - API Key：在 fal.ai 控制台创建的 `FAL_KEY`，粘贴到密码框。
   - 服务地址：默认 `https://queue.fal.run`（图片上传固定使用 `https://rest.fal.ai`）。
3. 点击对应「测试连接」：
   - MiniMax：调用一次任务状态查询接口（不创建生成任务）；返回“连接成功”即 Key 通过鉴权。
   - fal：调用一次 `storage/upload/initiate`（不上传文件、不创建生成任务）；返回“连接成功”即 FAL_KEY 有效。
   - 失败时会显示 HTTP 状态或服务端错误信息，便于排查 Key 错误、余额不足或网络问题。
4. 其余设置：
   - 默认模型：打开面板或切换模式时优先使用。
   - 视频保存目录：默认 `JXG-AI-Video`（Vault 内相对路径，自动创建）。
   - 默认生成参数：按默认模型显示其支持的比例/分辨率/时长/音频。
   - 日志与错误记录：最近 200 条，Key 已脱敏为 `***`。

> 配置保存在 `<Vault 路径>/.obsidian/plugins/jxg-ai-video/data.json`，重启 Obsidian 后仍保留。请勿把该文件或 API Key 分享给他人。

## 3. 生成视频

1. 顶部选择生成方式：**文生视频** / **图生视频** / **首尾帧视频**。
2. 图生/首尾帧：点击「选择图片」，在弹窗中按路径筛选并点选 Vault 内的 PNG / JPG / WebP 图片；面板内显示缩略预览与文件路径；可更换或清除。
3. 填写提示词（右上角显示字数与模型上限）。
4. 在「模型与参数」：
   - 选择服务商与模型（只列出支持当前模式的模型）。
   - 参数按模型能力显示：画幅比例、分辨率、视频时长（下拉或数字输入）、生成原生音频。
   - 界面下方列出当前模型的限制说明。
5. 点击「生成视频」：
   - 状态区依次显示：提交中 → 排队中/生成中（附任务 ID）→ 下载中 → 保存中 → 已保存路径。
   - 可点击「取消」中止本地等待（已提交到上游的任务可能仍在执行）。
   - 成功后结果区出现可播放的视频预览与保存路径，文件位于读取的保存目录下，文件名形如 `jxg-video-20261227-004500-ab12.mp4`。

## 4. 当前模型与限制速查

| 服务商 | 模型 | 模式 | 画幅 | 分辨率 | 时长 | 音频 |
| --- | --- | --- | --- | --- | --- | --- |
| 智谱 BigModel（免费） | CogVideoX-Flash · 文生视频 | 文生 | 16:9、9:16 | 1080p / 720p | 5 或 10 秒 | 无开关 |
| 智谱 BigModel（免费） | CogVideoX-Flash · 图生视频 | 图生（仅首帧） | 不支持（跟随首帧） | 不支持 | 5 或 10 秒 | 无开关 |
| MiniMax | MiniMax Hailuo 02 | 文生 / 图生 / 首尾帧 | 不支持（由首帧或模型决定） | 768P / 1080P | 768P：6 或 10 秒；1080P：仅 6 秒 | 无开关 |
| fal.ai | Kling 4.5 Preview · 文生视频 | 文生 | 16:9、9:16、1:1、4:3、3:4、21:9、auto | 1080p / 480p | 3–45 秒 | 无开关 |
| fal.ai | Kling 4.5 Preview · 图生视频 | 图生 / 首尾帧 | 不支持（跟随首帧） | 1080p / 480p | 3–45 秒 | 无开关 |
| fal.ai | Kling V3 Pro · 图生视频 | 图生 / 首尾帧 | 不支持（跟随首帧） | 不支持 | 3–15 秒（默认 5） | 可开关，默认开 |

通用要求（提交前自动校验）：
- 图片格式 PNG / JPG / WebP（智谱 CogVideoX-Flash 仅接受 PNG / JPG）；短边 > 300px；宽高比 2:5–5:2。
- 图片大小：智谱 ≤ 5MB；MiniMax ≤ 20MB；Kling 4.5 图生 ≤ 30MB；Kling V3 Pro ≤ 20MB。
- 提示词长度：智谱 ≤ 512 字符；MiniMax ≤ 2000 字符；Kling 4.5 文生 ≤ 52000；Kling 4.5 图生 ≤ 8000；Kling V3 Pro ≤ 2500。
- Kling 4.5 图生视频：使用尾帧时必须填写提示词；提示词可用 `@image_1`、`@image_2` 指代首帧、尾帧。
- 不支持的组合会在点击生成时直接提示，不会静默丢弃参数。

## 5. 常见问题

| 现象 | 处理 |
| --- | --- |
| 面板提示“尚未配置 … API Key” | 到设置页填写对应服务商 Key，然后返回面板重试 |
| 连接测试返回 401/403 | Key 错误或无权限，重新生成 Key |
| 生成失败提示 HTTP 402 / 余额不足 | 服务商账户余额不足，充值后重试 |
| 提示“请求超时”或“等待超时” | 检查网络；超时信息会带任务 ID，可在服务商控制台查看任务状态 |
| 生成成功但未找到视频 | 检查设置页「视频保存目录」；路径显示在结果区与状态区 |
| 面板没有出现 | 确认插件已启用、Obsidian 已重启；或在命令面板搜索「打开视频生成面板」 |
| 图片选不到 | 仅列出 Vault 内 PNG/JPG/WebP；确认图片在 Vault 目录中 |

## 6. 从源码构建 / 更新

```bash
cd <项目目录>
npm install
npm run typecheck
npm test
npm run build
```

构建完成后，把根目录的 `main.js`、`manifest.json`、`styles.css` 重新复制到：

```
<Vault 路径>/.obsidian/plugins/jxg-ai-video/
```

然后重启 Obsidian 或在第三方插件页关闭再启用插件。

## 7. 卸载

1. 在 Obsidian 第三方插件页关闭 **JXG AI Video**。
2. 删除 `<Vault 路径>/.obsidian/plugins/jxg-ai-video/` 文件夹。
3. 从 `community-plugins.json` 中移除 `"jxg-ai-video"`（可选）。
4. Vault 中已生成的视频文件不会自动删除，按需清理保存目录。

## 8. 开发验证（可选）

- `docs/VIDEO_PLUGIN_TEST_REPORT.md` 记录已完成的单测与隔离 Obsidian 运行时验收。
- `scripts/cdp-eval.mjs` 可在调试模式启动的 Obsidian 实例上执行检查脚本（用法：`node scripts/cdp-eval.mjs <debug-port> < expression.js`）。
- 本项目由 JxgAI 独立开发，`.obsidian-test-profile/` 为本地验证残留配置（已加入 `.gitignore`），可忽略或删除。
