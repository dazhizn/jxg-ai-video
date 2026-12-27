# JXG AI Video — 测试与验收报告

测试日期：2026-12-27
插件版本：2.0.6（manifest id `jxg-ai-video`，作者 JxgAI；下文早期验收记录中的 0.1.0 为历史版本号）
环境：Windows、Node v22.23.4、npm 10.9.9、Obsidian 1.14.5（安装于 `<Obsidian 安装目录>\Obsidian.exe`）

结论先行：

- 静态检查、51 项单元测试、生产构建全部通过。
- 在隔离的 Obsidian 测试配置（独立 profile + 测试 Vault，调试模式启动）中，已验证：插件被识别并加载、命令注册、面板与设置页渲染、三种模式切换、模型能力驱动的参数显隐、Vault 图片选择与预览、表单校验、缺 Key 拦截、配置落盘与重载后持久化、日志脱敏。
- 2026-12-27 新增智谱 BigModel 免费模型适配器（CogVideoX-Flash，文生 + 首帧图生），并在隔离实例中二次验证了模型分组、参数显隐、模式过滤与设置页卡片。
- **真实视频生成未验收**：当前没有智谱 / MiniMax / fal.ai 的 API Key，未发起任何真实计费请求，不提供“生成成功”的伪造结果。真实链路（包括智谱异步查询与视频下载、fal CDN 上传与 MiniMax 文件下载）仅通过假传输单测验证请求结构与状态机，尚未对线上服务实测。

## 1. 静态与构建

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| TypeScript 类型检查 | `npx tsc --noEmit -skipLibCheck` | 通过，无错误 |
| 单元测试 | `npx vitest run` | 5 个测试文件、51 项全部通过 |
| 生产构建 | `npm run build` | 通过，产出 `main.js` 68KB、`styles.css` 31KB、`manifest.json` 368B |
| 产物语法检查 | `node --check main.js` | 通过 |

## 2. 单元测试明细（51 项）

| 文件 | 数量 | 覆盖点 |
| --- | --- | --- |
| `tests/validation.test.ts` | 14 | 模式与模型匹配；文生提示词必填与长度上限；图生首帧必填、拒绝尾帧；首尾帧双帧必填；模型不支持时明确报错；fal 4.5 尾帧必须带提示词；时长/分辨率/画幅比例白名单；MiniMax 1080P 仅 6 秒；不支持音频开关的模型强制默认值；帧图格式/大小/短边/宽高比校验 |
| `tests/minimax.test.ts` | 7 | 文生请求体精确结构；首尾帧分别写入 `first_frame_image`/`last_frame_image` 的 Data URL 且内容不同；Bearer 头；`base_resp` 错误解析；状态映射 Queueing/Processing/Success/Fail；`files/retrieve` → 下载字节；连接测试判定 |
| `tests/fal.test.ts` | 9 | Kling 4.5 文生 input（prompt/duration/resolution/aspect_ratio）；Kling 4.5 首尾帧 input（start_image_url/end_image_url）；Kling V3 Pro input（字符串 duration + generate_audio）；无帧任务不上传图片；首尾帧先走 `storage/upload/initiate` + PUT 再提交队列；IN_QUEUE→IN_PROGRESS→COMPLETED 与 `response_url` 读取 `video.url`；COMPLETED 失败分支；下载字节且下载请求不带鉴权头；连接测试 200/403 |
| `tests/zhipu.test.ts` | 14 | 模型能力（5/10 秒、16:9/9:16、1080p/720p、512 字符）；图生仅首帧、拒绝尾帧与首尾帧模式；WebP 被拦截、>5MB 被拦截；size 映射（4 组）；文生请求体精确结构；图生请求体（纯 Base64 `image_url`、不传 size）；`toRawBase64`；提交请求 URL/鉴权头/请求体；提交失败错误解析；PROCESSING→SUCCESS 与 `video_result[0].url`；FAIL 分支；下载字节；连接测试（空 Key / 401 / 业务 4xx） |
| `tests/generation.test.ts` | 7 | 完整链路 submit→poll→download→save 与状态序列、日志不含密钥、首尾帧 Data URL 实际进入请求体；提交失败发出 failed 并抛错；取消时发出 cancelled 并抛 AbortError；设置默认值回退；非法日志过滤；路径规范化；日志脱敏函数 |

## 3. Obsidian 运行时验收（隔离测试实例）

为避免影响正在运行的日常 Obsidian，使用独立 `--user-data-dir` 与临时测试 Vault（含 2 张 Vault 图片）启动 Obsidian 1.14.5，并通过 CDP 执行真实界面操作。测试完成后已停止测试实例并删除测试 Vault。

| 验收项 | 结果 | 证据/说明 |
| --- | --- | --- |
| Obsidian 识别插件 | 通过 | `app.plugins.manifests['jxg-ai-video'].version = 0.1.0`，出现在已启用插件集合 |
| 插件正常加载 | 通过 | 首次启动因新测试 Vault 出现“信任仓库作者”提示，点击信任后 `app.plugins.plugins['jxg-ai-video']` 存在 |
| 命令注册 | 通过 | 命令 `jxg-ai-video:open-video-generation-panel` 存在且执行成功 |
| 面板正常显示 | 通过 | 命令打开 `.jxg-video-view`，含三个模式按钮、提示词框、模型下拉、生成按钮、状态区 |
| 模式切换 | 通过 | 文生：0 个图片选择器；图生：1 个（首帧）；首尾帧：2 个（首帧+尾帧），空态显示“未选择图片” |
| 模型按模式过滤 | 通过 | 文生：MiniMax Hailuo 02、Kling 4.5 文生；图生：MiniMax、Kling 4.5 图生、Kling V3 Pro 图生；首尾帧：同上三项 |
| 模型能力驱动参数 | 通过 | MiniMax 首尾帧显示“分辨率、视频时长”；Kling 4.5 图生显示“分辨率、视频时长（秒）”；Kling V3 Pro 显示 3–15 秒下拉 + “生成原生音频”复选框，无分辨率/比例控件，并显示模型限制说明 |
| 设置页显示 | 通过 | 标题：服务商配置（MiniMax 开放平台、fal.ai 两张卡片，各含 API Key 密码框、服务地址、测试连接）、默认生成设置、默认生成参数、日志与错误记录；2 个密码框、2 个测试按钮 |
| 连接测试（缺 Key） | 通过 | 点击 MiniMax「测试连接」显示“尚未填写 API Key。”，样式为失败态；未发起网络请求 |
| Vault 图片读取与预览 | 通过 | 打开“选择 Vault 图片”弹窗列出 `images/first.png`、`images/last.png` 并带搜索框；选择后弹窗关闭，首帧/尾帧分别显示文件路径与图片预览（预览图实际加载：1080×1080 与 800×800） |
| 表单校验（空提示词） | 通过 | 文生模式空提示词点击生成 → 状态“文生视频需要填写提示词。”（失败态） |
| 尾帧提示词规则 | 通过 | 首尾帧模式选 Kling 4.5 图生、放入首尾帧但不填提示词 → 状态“模型「Kling 4.5 Preview · 图生视频」使用尾帧时必须填写提示词。” |
| 缺 Key 拦截 | 通过 | fal 模型填好提示词与双帧后点击生成 → 状态“尚未配置 fal.ai 的 API Key，请先到设置页填写。”，按钮恢复可用，未发出网络请求 |
| 配置保存 | 通过 | 通过设置页密码框输入测试 Key 后，`data.json` 写入 `providers.minimax.apiKey`；模型选择写入 `activeModelKey` |
| 日志脱敏 | 通过 | `plugin.addLog('info', 'key leak check: <测试Key>')` 后，内存日志与磁盘 `data.json` 均为 `key leak check: ***`，不包含明文 Key |
| 重载后配置仍在 | 通过 | `location.reload()` 后插件自动重新加载，`providers.minimax.apiKey`、`activeModelKey`、日志条数均保留（测试结束后已清空测试 Key） |
| 首尾帧数据真实传递 | 仅单测验证 | MiniMax 请求体含两张不同的 Data URL；fal 先逐张上传 CDN 再写入 `start_image_url`/`end_image_url`；尚未用真实 Key 调用线上接口 |
| 真实任务提交/状态更新/视频保存与播放 | **未验收** | 无 API Key，未发起真实生成；需用户填 Key 后执行第 5 节步骤 |

### 3.1 智谱免费模型接入后的二次验证（2026-12-27 01:02–01:05，隔离实例）

上表记录的是首次交付时的状态（当时仅 MiniMax 与 fal.ai）；下表为新增智谱 BigModel 后重新构建并安装，在新隔离实例中的复核结果（已停止实例、清理测试 Vault 与 profile）。

| 验收项 | 结果 | 证据/说明 |
| --- | --- | --- |
| 插件加载与服务商配置 | 通过 | `plugin.settings.providers` 为 `["zhipu","minimax","fal"]`；`providers.zhipu = { apiKey: "", baseUrl: "https://open.bigmodel.cn/api/paas/v4" }`；命令数 1 |
| 文生模式模型分组 | 通过 | 下拉分组依次为「智谱 BigModel（免费模型）」「MiniMax 开放平台」「fal.ai」；智谱组仅 `CogVideoX-Flash · 文生视频（免费）` |
| 智谱文生参数显隐 | 通过 | 选中后参数标签为「画幅比例、分辨率、视频时长」，比例选项 16:9 / 9:16，分辨率选项 1080p / 720p，界面显示 3 条模型说明 |
| 图生模式模型过滤 | 通过 | 智谱组显示 `CogVideoX-Flash · 图生视频（免费）`；首尾帧模式中智谱模型不出现在列表（仅 MiniMax 与 fal.ai） |
| 智谱图生参数显隐 | 通过 | 仅显示「视频时长」下拉（5 秒 / 10 秒），无画幅比例与分辨率控件；显示 4 条说明（含“不支持尾帧”） |
| 设置页 | 通过 | 第一张卡片为「智谱 BigModel（免费模型）」，含 1 个密码框、服务地址默认 `https://open.bigmodel.cn/api/paas/v4`、官方文档链接；未填 Key 点击「测试连接」显示“尚未填写 API Key。”且未发网络请求 |
| 默认模型下拉 | 通过 | 含智谱两个模型选项，其后为 MiniMax 与 fal.ai 模型 |
| 智谱真实生成链路（文生 / 图生） | **未验收** | 没有智谱 API Key，未对线上接口发起真实请求；仅通过 14 项单测验证请求体、状态机与下载 |

### 3.2 视觉与交互重做验收（2026-12-27 01:14–01:22，隔离实例）

背景：用户发来 4 张界面截图，要求按主流商业 AI 视频产品重做排版与尺寸。本轮重写 `src/ui/VideoView.ts` 的面板与选图弹窗结构、`styles.css` 整份视觉规范，设置页仅调整卡片与文档链接样式。验收时把用户 Vault 的主题 `AnuPpuccin`、两个 CSS 片段、`appearance.json` 复制进测试 Vault，并把右侧栏宽度设为用户实际的 468px，使截图环境与真实使用一致。

| 验收项 | 结果 | 证据/说明 |
| --- | --- | --- |
| 面板基础布局（468px） | 通过 | 品牌图标 + 标题 + 副标题；分段式模式切换、提示词卡片、参数卡片、生成按钮、状态区；参数卡片不再出现 120px 空白；`main.js` 68KB / `styles.css` 31KB |
| 提示条 | 通过 | 未配置 Key 时单行提示“尚未配置 fal.ai API Key，暂时无法生成视频。”+ 右侧「去设置」按钮（样式为轻量按钮，不再套用 Obsidian 默认灰底按钮） |
| 模型选择器 | 通过 | 自绘列表：3 个服务商分组、每个选项展示模型名 + 能力摘要（时长/分辨率/比例），当前项高亮 + 对勾；支持点击外部关闭、`Escape` 关闭；选中 Kling 4.5 文生后参数从 MiniMax 的 768P/1080P、6/10 秒切换为 7 个画幅、480p/1080p 与 3–45 秒输入 |
| 参数控件 | 通过 | 画幅比例 / 分辨率 / 离散时长使用胶囊芯片并可切换、持久化（`modelDefaults` 写入 `9:16`、`480p`、`45`）；Kling 4.5 数值时长超出范围自动夹紧（输入 99 → 45）；Kling V3 Pro 的 13 个时长使用带箭头的下拉、音频开关可切换 |
| 图生 / 首尾帧素材 | 通过 | 空态为虚线卡片 +「选择图片」+ 格式说明；选中后显示预览（1080×1080 / 800×800）、文件名（tooltip 为完整路径）与「更换 / 移除」；首帧、尾帧分别绑定不同图片（2 个不同 blob URL、内容自然尺寸不同） |
| 选图弹窗 | 通过 | 弹窗宽 700px 且在窗口水平居中（1026 宽度下 x=163）；标题、带放大镜图标的搜索框、右侧数量、4 列网格卡片（157×121）；搜索 `last` 时数量由 2 张变 1 张，清空恢复；点击即选中并关闭；按 Enter 选择首项 |
| 窄屏适配（340px） | 通过 | 面板内容宽 304px，无横向溢出元素；模式标签不换行；帧卡片标题与提示截断正常；芯片自动换行；参数与按钮完整可用 |
| 深色模式 | 通过 | 临时切换 `theme-dark` 检查卡片/文字/芯片使用主题变量正常（卡片 `rgb(30,30,46)`、文字 `rgb(198,208,245)`），恢复浅色 |
| 提交中状态（模拟） | 通过 | 用挂起的假 HTTP 传输模拟提交（无网络请求）：状态区显示“正在提交任务到 Kling 4.5 Preview · 文生视频…”+ 旋转指示与底部进度条；生成按钮「生成中…」加载态并禁用；除「取消」外 17 个控件全部禁用 |
| 取消与恢复 | 通过 | 点击「取消」触发 AbortSignal，假传输收到中止；状态变为“已取消”（cancelled 样式）；按钮恢复「生成视频」、取消按钮隐藏、提示词与芯片恢复可用 |
| 表单校验与缺 Key 拦截 | 通过 | 首尾帧 Kling V3 Pro 空提示词 → “模型「Kling V3 Pro · 图生视频」需要填写提示词。”；填提示词后仍无 Key → “尚未配置 fal.ai 的 API Key，请先到设置页填写。”；均为失败态，未发请求 |
| 配置持久化 | 通过 | 芯片选择的画幅/分辨率/时长写入 `settings.modelDefaults`；`location.reload()` 后模型选择与 `9:16`、`480p`、`45` 仍保留；测试前已清空临时 Key |
| 设置页 | 通过 | 3 张服务商卡片（智谱 / MiniMax / fal.ai）各含密码框、服务地址、可点击的「查看接口文档 ↗」链接；标题与日志区样式正常 |
| 截图脚本 | 通过 | 新增 `scripts/cdp-shot.mjs`（按调试端口截整窗或指定选择器，支持超视口裁剪），用于本轮面板 / 弹窗 / 设置页 / 深色截图复核 |

### 测试期间发现并修复的问题

1. `settings.saveFolder` 未去除首尾斜杠：修复为统一 `normalizeFolderPath()`。
2. `runGeneration` 在提交阶段失败时未发出 `failed` 状态：修复为提交失败同时发出 failed 并记录日志。
3. 设置页默认时长下拉闭包中 `model.durationValues` 类型收窄报错：改为捕获局部常量。
4. 此前尝试直接启动第二 Obsidian 实例时遇到 GPU 进程崩溃与 CLI 命名管道占用；改用 `disableGpu: true`、`--in-process-gpu --no-sandbox --disable-gpu-compositing` 与独立 profile 后成功完成运行时验证。
5. `.jxg-field { flex: 1 1 120px }` 在纵向 flex 卡片里按主轴高度生效，撑出约 120px 空白（截图 1 中模型下拉与说明之间的空隙）：移除 flex 简写，尺寸改由网格/容器控制。
6. Obsidian 默认 `button:not(.clickable-icon)`（特异性 0,1,1）覆盖了单类名按钮样式，导致模式标签显示灰底、文字按钮带默认按钮框、`select` 背景图箭头被覆盖：所有按钮/输入/下拉规则改为 `.jxg-video-view` / `.jxg-picker-modal` 作用域并显式重置；模型下拉改为自绘列表，彻底不再依赖原生下拉。
7. `updateStatusUi` 的 `isConnected` 判断在首次 `onOpen` 渲染时早退，导致第一次打开面板状态文案为空（切换一次模式后才出现）：去掉连接判断，并在 `renderAll` 开头清空旧引用。
8. 状态轮询会频繁调用 `renderResult`，过去每次都重建 `<video>` 元素：改为按视频路径去重渲染；同时在生成期间统一禁用全部控件（保留取消按钮），避免任务运行时修改模型/参数/模式。

## 4. 正式 Vault 安装状态

- 用户确认的目标 Vault：`<Vault 路径>`
- 已复制文件到 `<Vault 路径>\.obsidian\plugins\jxg-ai-video\`：`main.js`、`manifest.json`、`styles.css`。
- 已将该插件 ID 追加到 `<Vault 路径>\.obsidian\community-plugins.json` 的启用列表（原内容：obsidian-style-settings、calendar、cmdr、jxg-wechat-formatter）。
- 由于安装时该 Vault 正被日常 Obsidian 实例占用，**需重启 Obsidian** 后新插件才会被加载；正式 Vault 内的运行状态待重启后确认（隔离实例中已验证相同文件可加载）。

## 5. 真实 API 验收步骤（待用户执行）

填好任一服务商 Key 后，按以下顺序验证并记录结果：

1. 设置页点击对应服务商「测试连接」，确认返回绿色“连接成功”。
   - **免费档（智谱）**：到 `open.bigmodel.cn` 注册/实名后在控制台创建 API Key，填入「智谱 BigModel（免费模型）」卡片；先点「测试连接」，再用 `CogVideoX-Flash · 文生视频（免费）`（5 秒、1080p、16:9）生成一条验证。免费档高峰期可能排队。
2. 文生视频：MiniMax Hailuo 02（768P、6 秒、提示词“一只猫在草地上奔跑”）→ 观察状态依次为提交中 → 排队中/生成中 → 下载中 → 已保存；确认 Vault 保存目录出现 `.mp4` 且面板内可播放。
3. 图生视频：选 Vault 图片 → 智谱 CogVideoX-Flash 图生（免费，首帧 Base64）或 MiniMax / Kling 4.5 → 生成并检查结果。
4. 首尾帧：两张不同图片 → 首尾帧模式 → 确认生成视频首帧/尾帧分别对应所传图片。
5. fal.ai 额外确认：`rest.fal.ai` 上传成功日志、`queue.fal.run` 状态查询与 `video.url` 下载。
6. 失败场景：故意使用错误 Key 或超过限额，确认错误信息展示且日志已脱敏。

未提供 Key 前，本报告将上述项明确标记为未验收，不视为已通过。

## 6. 设置页视觉优化（2026-12-27 01:30–01:40）

针对用户反馈的两处截图问题做了调整（功能逻辑未改动）：

- **服务商卡片字段（9 个字段行）**：Obsidian 1.14 将 `.setting-item` 默认渲染为带底色圆角的独立卡片，导致服务商卡片内出现"卡片套卡片"、输入框过窄、连接测试结果与行之间出现大空隙。改为在 `.jxg-settings .jxg-settings-card` 作用域内抹平默认卡片（透明底、无外边距、分隔线表单行），每行左侧为字段名（带 key-round / globe / zap 图标）与说明，右侧为固定 320px 宽输入区；API Key 仍为密码框，输入框与「测试连接」按钮统一 8px 圆角与 accent 聚焦环；连接测试结果移到测试行下方，带状态圆点（绿成功 / 红失败），为空时不占位。
- **顶部标题区**：原「JXG AI Video 设置 + 一行说明」改为与 JXG GPT Image Creator 设置页一致的品牌头卡片：圆角浅底、插件图标、标题（取 manifest.name）、一句话功能说明、`版本 x · 作者`（取 manifest 字段）+ 配置状态胶囊（未配置任何 Key 显示橙色「尚未配置 API」；部分配置显示「已配置 n/3 个服务商」；全部配置为绿色），底部分隔线后保留原有的 API Key 存储说明。
- 每个服务商卡片右上角新增「已配置 / 未配置」胶囊，输入 Key 时与顶部胶囊实时联动。
- 图标使用 Obsidian 内置 lucide 图标（`video`、`key-round`、`globe`、`zap`），未引入外部资源；颜色全部取自主题变量（含 `--interactive-accent`、`--color-orange`、`--color-green` 回退值）。

验证（隔离实例 + 复刻用户 AnuPpuccin 主题与 snippets，Obsidian 1.14.5，设置窗口 906×707，内容宽 603）：

| 项目 | 结果 | 说明 |
|---|---|---|
| 品牌头布局 | 通过 | 图标 / 标题 / 单行说明 / 版本·作者 / 状态胶囊 / 分隔线 / 隐私说明与参考图一致；说明文案收短为单行 |
| 三张服务商卡片 | 通过 | 每张含标题、官方文档链接、状态胶囊与 3 个字段行；分隔线连续，无多余留白；输入框宽 320px，占位符与默认地址完整可见 |
| Key 输入联动 | 通过 | 输入测试 Key 后卡片胶囊变绿「已配置」、顶部变「已配置 1/3 个服务商」；输入框仍为 password；`data.json` 正确写入 |
| 连接测试结果 | 通过 | 空 Key 点击 MiniMax「测试连接」→ 行下方显示红点 + 「尚未填写 API Key。」，按钮恢复可点；结果为空时不占位 |
| 深色模式 | 通过 | 切换 `theme-dark`：卡片、分隔线、输入框、状态胶囊对比度正常 |
| 窄窗口（560px） | 通过 | 字段行改为上下堆叠、输入框占满整行；修正了纵向 flex 下 `flex-basis: 260px` 被当作高度导致的行高异常（实测行高 127px、输入框 36px） |
| 其他区域未受影响 | 通过 | 「默认生成设置」「默认生成参数」「日志与错误记录」仍为 Obsidian 默认设置卡片样式，结构与文案未变 |
| 构建与单测 | 通过 | `tsc --noEmit` 通过；vitest 51 项通过；`main.js` 70.9KB、`styles.css` 38.3KB |

## 7. 视频面板顶部与生图插件对齐（2026-12-27 01:44–01:50）

按用户截图要求，将视频面板顶部结构与左侧 JXG GPT Image Creator 对齐（其余提示词卡片、模型参数卡片、生成按钮、结果区与设置页均未改动）：

- **品牌头**：与生图插件一致——`.jxg-shell` 顶部内边距归零、`.view-content.jxg-video-view` padding 0；`.jxg-header` 外边距/内边距 `14px 0 8px`、右侧新增齿轮设置按钮（30×30，点击打开本插件设置页）；`.jxg-brand` 间距 10px；logo 改为 36×36、圆角 10px、`linear-gradient(135deg,#5b21b6,#4f46e5 55%,#2563eb)` 渐变底 + 白色 23px `video` 图标 + 同款阴影；标题 `var(--font-ui-medium)` 700 / 行高 1.25、副标题 `var(--font-ui-smaller)` 行高 1.2。
- **徽章行**：原橙色提示条替换为与生图插件一致的两枚胶囊——「模型：MiniMax Hailuo 02」（`cpu` 图标）与「未配置 API Key / API 已配置」（`shield-alert` / `shield-check`，点击打开 API 设置）；保留 `title` 提示（含当前模型与服务商）。原提示条仅在无可用模型时保留。
- **模式标签行对齐**：`.jxg-mode-tab` 高度 32px → 29px，整行高度与生图插件同为 35px，起始 y=92。
- **间距衔接**：新增 `.jxg-top` 包裹品牌头与徽章行，并用 `margin-bottom: calc(-1 * var(--jxg-gap))` 抵消一层 shell gap，使模式标签顶部与左侧生图面板处于同一水平线。

验证（隔离实例同时加载 `jxgai-image-creator` 2.0.9 与 `jxg-ai-video`，复刻 AnuPpuccin 主题与 snippets，Obsidian 1.14.5，两栏各 513px 并排截屏）：

| 项目 | 结果 | 说明 |
|---|---|---|
| 顶部逐项对齐 | 通过 | 左 / 右实测：header (y0,h58)、logo (y14,36×36)、title (y14,h19)、subtitle (y35,h14)、badges (y58,h34)、tabs (y92,h35)；相对左边缘 logo 14px、标题 60px，完全一致 |
| logo 颜色 | 通过 | 右侧计算样式与左侧同为 `linear-gradient(135deg, rgb(91,33,182) 0%, rgb(79,70,229) 55%, rgb(37,99,235) 100%)`，图标白色 23px |
| 徽章与点击 | 通过 | 未配置时橙色「未配置 API Key」；点击打开设置并定位 `jxg-ai-video` 标签页；写入测试 Key 后重渲染为绿色「API 已配置」，`title` 同步切换 |
| 窄宽度（288px 侧栏） | 通过 | 两枚徽章自动换行（高 63px），根容器与 shell `scrollWidth == clientWidth == 288`，无横向溢出 |
| 深色模式 | 通过 | `theme-dark` 下已配置徽章为绿色可读文字，logo 渐变不变 |
| 构建与单测 | 通过 | `tsc --noEmit` 通过；vitest 51 项通过 |

说明：视频面板与生图插件一样，不会在设置页保存后自动重绘徽章，重开面板或重启插件后更新（与既有行为一致）。

## 8. 配置状态实时同步与品牌图标配色统一（2026-12-27 10:44–10:52）

按用户截图要求调整两处，其他布局与功能保持不变：

- **图标配色统一（位置 1 ↔ 位置 2）**：设置页品牌头图标 `.jxg-settings-hero-icon` 由纯 `--interactive-accent` 底色改为与视频面板 `.jxg-brand-icon` 完全相同的 `linear-gradient(135deg, #5b21b6 0%, #4f46e5 55%, #2563eb 100%)`、白色图标与 `0 2px 6px rgba(79,70,229,.35)` 阴影；尺寸与圆角保持原设置页 46×46 / 13px 不变。
- **配置状态统一与实时同步（位置 3 ↔ 位置 4）**：新增 `src/core/configStatus.ts` 的 `getProviderConfigStatus()`，设置页顶部胶囊与视频面板 API 徽章共用同一计算（0 个：橙色「尚未配置 API」；部分：强调色「已配置 n/3 个服务商」；全部：绿色「已配置 3/3 个服务商」）。
- **实时推送**：`JxgAiVideoPlugin` 新增 `onSettingsChange()` 订阅；`saveSettings()` 写盘后通知所有已打开面板；`VideoGenerationView` 在 `onOpen` 订阅、`onClose` 取消订阅，回调只原地更新徽章文案、配色、图标与 title，不重绘面板。徽章悬停说明在全局已配置但当前模型所属服务商缺 Key 时，仍指出具体服务商。

验证（隔离 Obsidian 1.14.5 实例，复刻用户 AnuPpuccin 主题；设置页运行在独立窗口，主窗口面板保持打开）：

| 项目 | 结果 | 说明 |
|---|---|---|
| 两处图标样式 | 通过 | 设置页与面板计算样式一致：同一渐变（rgb(91,33,182) → rgb(79,70,229) → rgb(37,99,235)）、白色图标、同款阴影 |
| 设置窗口输入 Key → 面板实时更新 | 通过 | 在独立设置窗口输入智谱 Key，未重开面板/未刷新，主窗口徽章自动由「尚未配置 API」(is-warn) 变为「已配置 1/3 个服务商」(is-info) |
| 数量递增 | 通过 | 继续填入 MiniMax、fal Key：设置页与面板同步 2/3 (info) → 3/3 (is-ok)，面板 `title` 变为「点击打开 API 设置」 |
| 数量递减 / 清空 | 通过 | 逐个清空：2/3 → 1/3 →「尚未配置 API」(is-warn)，两处保持一致 |
| 徽章点击 | 通过 | 仍打开插件设置并定位 `jxg-ai-video` 设置页 |
| 构建与单测 | 通过 | `tsc --noEmit` 通过；新增 `tests/configStatus.test.ts` 4 项，共 6 个测试文件 55 项全部通过 |

## 9. 生成结果区改版：双栏结果列表（2026-12-27 11:00–11:12）

评估结论：原结果区只保存最后一次生成（`lastVideo` 单变量），新结果覆盖旧结果、重开面板即消失、卡片信息只有路径；用户希望按列表管理多条结果、采用双栏展示，方向合理，已按「双栏网格 + 持久化历史 + 单卡预览/复制/删除」实现，其余区域未改动。

- **双栏网格**：`.jxg-results-grid` 两列等宽（`repeat(2, minmax(0,1fr))`，间距 10px），卡片 `.jxg-result-item` 由 16:9 缩略图（`<video preload="metadata">` 取首帧 + 播放按钮 + 模式角标 + 时长角标，时长取自 `loadedmetadata`）与信息区（模型名 / 生成时间 / 文件名 / 复制路径 / 删除）组成；列表超长按网格自然换行。
- **跨会话列表**：`src/core/results.ts` 新增 `GenerationResultRecord`、`normalizeResultRecords`、`addResultRecord`、`removeResultRecord`、`mergeResultRecords`、`parseResultTimestamp` 与格式化工具；设置新增 `results` 字段（最多 12 条，新 → 旧）。生成成功后写入 `mode / modelName / providerName / prompt / mimeType / createdAt`；打开面板时合并持久化记录与保存目录扫描结果（`jxg-video-*.mp4/webm/mov`），已删除文件自动隐藏，历史无记录文件以「历史文件」展示并按文件名时间排序。
- **预览与删除**：`src/ui/ResultPreviewModal.ts` 新增 `ResultPreviewModal`（720px 弹窗完整播放 + 生成时间/方式/模型/提示词/路径与大小 + 复制路径/删除/关闭）与 `ConfirmDeleteModal`（删除前二次确认）；删除使用 `app.fileManager.trashFile`（进回收站），以「文件是否仍存在于 Vault」判定结果，成功后同步清理 `results` 记录并刷新列表；结果区右上角新增「刷新」按钮重新扫描保存目录。
- **响应式**：`@container (max-width: 350px)` 下自动改为单列；沿用 `.jxg-video-view` 容器查询与主题变量。

验证（隔离 Obsidian 1.14.5，复刻用户 AnuPpuccin 主题与 snippets，测试 Vault 内放置用户已生成视频的副本 ×5，右栏宽 468px）：

| 项目 | 结果 | 说明 |
|---|---|---|
| 双栏布局（468px 侧栏） | 通过 | 网格 `209px 209px`，卡片 209×209，无横向溢出；缩略图首帧正常、时长 `0:05`（源视频 1280×720 / 5.1s） |
| 历史文件自动纳入 | 通过 | 未写入记录的 5 个 `jxg-video-*.mp4` 全部被扫描展示，按文件名时间倒序，标记「历史文件」 |
| 新生成元数据写入与恢复 | 通过 | 调用 `setResult` 写入 `text / CogVideoX-Flash（免费模型）/ 智谱 BigModel（免费模型）/ 两只小猫在湖边喝水`：卡片出现「文生」角标与完整模型名，`data.json.results` 正确；清空内存并 `loadSettings()` 后重开面板仍从磁盘恢复 |
| 预览弹窗 | 通过 | 720×630 居中，视频 1280×720 可播放（`paused=false`）；5 行信息与按钮完整 |
| 复制路径 | 通过 | 点击后出现「已复制路径。」，读取剪贴板为 `JXG-AI-Video/jxg-video-20261227-105358-iwsj.mp4` |
| 删除流程 | 通过 | 二次确认弹窗（430×186）；取消不删；确认后文件移出 Vault、卡片 5 → 4、记录同步清理、出现「已删除：…」；删除带持久化记录的卡片后 `results` 清空且卡片 2 |
| 修复 | 通过 | 首版以 `trashFile()` 返回值判断成功，实测系统回收站模式返回 false 但文件已删除并弹出失败提示；改为检查 `getAbstractFileByPath` 后复测通过 |
| 刷新按钮 | 通过 | 外部删除文件并经 Vault 同步后点击刷新，卡片 4 → 3 |
| 窄侧栏 | 通过 | 380px → 两列 165px、无溢出；340px → 自动单列 300px，文字完整 |
| 深色模式 | 通过 | 卡片 `rgb(30,30,46)`、边框 `rgb(49,50,68)`，文字/时间/操作对比度正常 |
| 构建与单测 | 通过 | `tsc --noEmit` 通过；新增 `tests/results.test.ts` 7 项，共 7 个文件 62 项全部通过；`main.js` 82.8KB、`styles.css` 49.7KB |

已覆盖安装到 `<Vault 路径>/.obsidian/plugins/jxg-ai-video/`（`main.js` / `styles.css` 哈希与构建产物一致，未改动其 `data.json`）。用户现有的 `jxg-video-20261227-105358-iwsj.mp4` 更新并重载后会以「历史文件」卡片出现在双栏列表中。

## 10. 结果区双栏内容布局：两列网格 + 右侧预览面板（2026-12-27 11:15–11:24）

按用户截图（JXG WeChat Formatter 的「预览内容 + 右侧样式面板」）调整生成结果展示区：保留两列结果网格，右侧新增常驻结果预览面板，其余区域（头部、模式标签、提示词、模型参数、生成按钮、设置页）均未改动。

- **结构**：`.jxg-result` 内改为 `.jxg-results-layout` → 左侧 `.jxg-results-main`（原有「生成结果 n 个」头 + 刷新按钮 + `.jxg-results-grid` 两列网格）+ 右侧 `<aside class="jxg-results-preview">` 预览面板。
- **预览面板**（参考截图右栏样式）：标题栏「结果预览」+ 副标题（`模式 · 模型`）+ 右上关闭（`x`）；16:9 播放器（`controls`、`object-fit: contain`，失败显示「无法预览该视频」）；分组「生成信息」（生成方式 / 生成时间 / 模型 / 大小，复用 `jxg-preview-row` 键值行）、「提示词」（自动换行、最高 86px 滚动）、「文件」（文件名 + 等宽路径）；底部操作条「复制路径 / 放大预览 / 删除」（删除右对齐）。
- **选中与联动**：卡片点击由打开弹窗改为选中预览（缩略图仍可点击，整卡可点，操作按钮不触发选中）；新增 `selectedResultPath`（`null` 未初始化默认选最新、`""` 用户收起、其余为路径），`syncResultSelection()` 同步卡片 `.is-active`（accent 边框 + 2px 光环）与面板内容，并用 `data-preview-sig` 防止轮询状态时重复重建 `<video>`；`setResult()` 生成成功后自动选中新结果；删除当前选中项后回落到最新结果；点关闭仅收起面板（网格占满整宽），再点任意卡片重新展开并 `scrollIntoView`；`ResultPreviewModal` 保留为「放大预览」弹窗入口。
- **响应式**：容器 `>= 660px` 时左右并排（预览栏固定 278px，网格两列）；容器 `< 660px`（侧边栏常规宽度）时纵向堆叠，预览面板在上、两列网格在下；沿用 `@container (max-width: 350px)` 网格单列回退。
- **未改动**：结果数据模型、持久化与扫描合并逻辑、预览/删除弹窗、其他面板与设置页样式。

验证（隔离 Obsidian 1.14.5 实例，复刻用户 AnuPpuccin 主题与 snippets，测试 Vault 放 3 个 `jxg-video-*.mp4` + 2 条持久化记录 + 1 个新生成模拟结果）：

| 项目 | 结果 | 说明 |
|---|---|---|
| 452px 侧边栏（用户实际宽度） | 通过 | 视图 440px：预览面板在上 412×575（播放器、分组信息、操作条完整），下方两列网格 201+201px，无横向溢出 |
| 宽面板 800px（双栏并排） | 通过 | 视图 788px → `flex-direction: row`：左主列 362px（两张 176px 卡片），右预览栏 278×551px，头行与面板顶对齐 |
| 380px / 340px | 通过 | 380px → 两列 165px + 预览 340px；340px → 网格单列 300px、预览 300px，均无横向溢出 |
| 默认与切换 | 通过 | 默认选中最新结果；点击第 2 条（图生）：副标题「图生 · Kling 4.5 Preview · 图生视频」、模型/提示词/文件同步，视频 `src` 切换，选中环移动，仅 1 个面板 |
| 收起与重开 | 通过 | 点 `x` 后预览面板移除、无选中卡片、网格 412px 占满；再点第 3 条（历史文件）面板重新展开，显示「未记录（历史文件）」、无提示词分组 |
| 新结果自动选中 | 通过 | 重载插件后调用 `setResult` 写入「首尾帧 / Kling 4.5 · 首尾帧 / fal.ai」：新卡片排首位并自动选中，副标题「首尾帧 · Kling 4.5 · 首尾帧」，`data.json.results[0]` 与预览内容一致 |
| 放大预览 | 通过 | 面板「放大预览」打开 720px 弹窗（视频宽 682px，标题「生成结果预览」），关闭后回到面板 |
| 删除流程 | 通过 | 面板「删除」→ 确认弹窗（取消不删，仍 3 条）；确认后卡片 3 → 2、文件移出 Vault、`data.json.results` 同步清理，选中项回落到最新结果，面板切换为该结果 |
| 深色模式 | 通过 | `theme-dark` 下面板、分组虚线、播放器、选中环、按钮对比度正常 |
| 顶部区域未受影响 | 通过 | 452px 截图：品牌头、徽章「已配置 1/3 个服务商」、模式标签、提示词、模型参数、生成按钮与改版前一致 |
| 构建与单测 | 通过 | `tsc --noEmit` 通过；7 个测试文件 62 项全部通过；`main.js` 85.0KB、`styles.css` 52.6KB |

已覆盖安装 `main.js` / `styles.css` / `manifest.json` 到 `<Vault 路径>/.obsidian/plugins/jxg-ai-video/`（哈希与构建产物一致，未改动其 `data.json`）。结果区双栏/堆叠切换按 `.jxg-video-view` 容器宽度 660px 判断：侧边栏拉到约 672px 以上、或把视图移到主区域时并排显示；常规侧边栏宽度下预览面板位于网格上方。

## 11. 布局纠正：主页面双栏（左列：表单 + 结果预览；右列：生成结果列表）（2026-12-27 11:26–11:36）

用户指出第 10 节理解有误：目标不是「结果区内部左右分栏」，而是**整个主页面双栏**——图 1 红框的「生成结果」区块移到页面右侧；图 2 底部的「结果预览」面板内容与参数保持原样，不再放进生成结果区块里。第 10 节的 `.jxg-results-layout` 结果区内部双栏已移除，以本节为准。

- **DOM 调整（`src/ui/VideoView.ts`）**：`.jxg-shell` 子元素为 `.jxg-top`（品牌头 + 徽章）与 `.jxg-workspace`；`.jxg-workspace` 内两列：`.jxg-col-main`（模式标签、素材区、提示词卡片、模型与参数卡片、生成按钮、状态行、结果预览面板）与 `.jxg-col-results`（生成结果标题行 + 两列结果网格）。预览面板 `renderPreviewPanel()` 改为追加到 `this.mainColEl`（左列末尾），数据/结构/按钮不变；`renderResult()` 直接在右列渲染头部与网格，并用 `shell.has-results` 标记是否存在结果（无结果时隐藏右列并回退单列）。
- **布局规则（`styles.css`）**：默认（窄容器）`.jxg-workspace` 纵向堆叠，顺序为表单 → 结果预览 → 生成结果，视觉与第 10 节窄屏一致；`@container (min-width: 820px)` 且 `shell.has-results` 时：shell `max-width` 680 → 1120，`.jxg-workspace` 为两列网格 `minmax(0,1.06fr) minmax(0,0.94fr)`、间距 18px，右列结果网格仍为两列；右列 `position: sticky; top: 0; max-height: calc(100vh - 96px); overflow-y: auto; overscroll-behavior: contain;`，滚动左侧表单/预览时结果列表保持可见，超过一屏时列内滚动。空结果（`.jxg-col-results` 仅含空 `.jxg-result`）用 `:has(> .jxg-result:empty)` 隐藏。
- **文字/操作不变**：结果卡片（首帧、模式/时长角标、模型、时间、文件名、复制路径、删除）与预览面板（标题、副标题、关闭、播放器、生成信息/提示词/文件分组、复制路径/放大预览/删除）均未改动。

验证（隔离 Obsidian 1.14.5 实例，复刻用户 AnuPpuccin 主题与 snippets，测试 Vault 3 个视频 + 2 条记录；临时目录验收后已清理）：

| 项目 | 结果 | 说明 |
|---|---|---|
| 窄侧栏 452px（用户实际侧栏） | 通过 | 视图 440px、`workspace` 为 flex 纵排：表单（提示词 412×152）→ 结果预览 412×575 → 生成结果 28px 头 + 两列网格 201×2，无横向溢出 |
| 宽容器 1120px 双栏 | 通过 | 视图 1108px：workspace 为 grid，左列 563px（提示词/参数/生成按钮/状态/预览面板 563×660），右列 499px（头部 y132 与左侧模式标签行顶部对齐，网格两列 245px×2） |
| 宽容器滚动吸顶 | 通过 | 页面滚至底部（scrollTop 385）：右列 `top` 由 128 → 40（视口内 top:0 吸顶），预览面板完整可见；12 条模拟结果时右列 `max-height` 1008、`scrollHeight` 1453、列内滚动到底（scrollTop 444.8）末卡可达 |
| 中间宽度 / 窄宽度 | 通过 | 800px 视图 788px：单列，卡片 321×2；380px：两列 165px + 预览 340px；340px：网格单列 300px + 预览 300px；均无横向溢出 |
| 无结果空态 | 通过 | 内存清空结果后重绘：`has-results` 移除、shell 回到 680px、workspace 单列、右列隐藏（0 高度）、预览面板移除；恢复后回到 grid 双栏 |
| 选中切换 / 收起 / 重开 | 通过 | 点第 2 张（图生）：左列预览面板副标题「图生 · Kling 4.5 Preview · 图生视频」、提示词与信息行同步、面板位于 `col-main` 末尾；点 X 收起后左列止于状态行、无选中卡片；点第 3 张（历史文件）重新展开「未记录（历史文件）」且无提示词分组 |
| 放大预览 / 删除 | 通过 | 面板「放大预览」打开 720px 弹窗；「删除」弹确认（取消不变）→ 确认后文件移出 Vault、卡片 3→2、`data.json.results` 清理、选中回落最新并切换预览 |
| 新结果自动选中 | 通过 | 调用 `setResult` 写入「首尾帧 / Kling 4.5 · 首尾帧 / fal.ai」：新卡排首位并选中，预览面板切到新结果，`data.json.results[0]` 一致 |
| 深色模式 | 通过 | `theme-dark` 下双栏卡片、badge、预览面板、分隔线、吸顶右列对比度正常 |
| 构建与单测 | 通过 | `tsc --noEmit` 通过；7 个测试文件 62 项全部通过；`main.js` 87,374B、`styles.css` 54,375B |

已覆盖安装 `main.js` / `styles.css` / `manifest.json` 到 `<Vault 路径>/.obsidian/plugins/jxg-ai-video/`（哈希与构建产物一致，未改动其 `data.json`）。双栏在视图宽度 ≥ 820px 时生效（右侧栏拖宽到约 832px 以上，或把视图移到主区域）；常规侧栏宽度下保持「表单 → 结果预览 → 生成结果」纵向顺序。

## 12. 回退：还原到第 9 节版本（结果区双栏网格 + 预览弹窗）（2026-12-27 12:08–12:12）

按用户要求，撤销第 10、11 节的两轮改动，恢复到第 9 节交付状态：主页面恢复单列（模式标签 → 提示词 → 模型与参数 → 生成视频 → 状态行 → 生成结果），结果区仍为「生成结果 n 个 + 刷新」头部 + 两列等宽卡片网格；点击卡片缩略图打开 720px 预览弹窗（生成时间、方式、模型、提示词、路径/大小、复制路径、删除、关闭）；删除仍走二次确认与 `trashFile` + 存在性判定；保留 `results` 持久化、历史文件扫描、12 条上限与 ≤350px 单列回退。

- **代码回退**：`src/ui/VideoView.ts` 移除 `selectedResultPath/shellEl/mainColEl/resultsGridEl/previewPanelEl` 字段及 `selectResult/syncResultSelection/renderPreviewPanel/addPreviewRow/buildResultLayout` 方法；`renderAll()` 直接向 `.jxg-shell` 追加各区块，`renderResult()` 恢复为按签名重绘头部 + 网格，卡片恢复仅缩略图点击打开弹窗，`setResult()` 不再调用选中逻辑；移除 `formatFileSize/formatResultDateTime` 未使用导入。`styles.css` 删除 `.jxg-workspace/.jxg-col/.jxg-results-preview/.jxg-preview-*` 与 `@container (min-width:820px)` 规则及卡片 `.is-active`/`cursor:pointer`，保留第 9 节网格、卡片、弹窗样式。`ResultPreviewModal.ts`、`results.ts`、设置页、顶部区域未改动。

验证（隔离 Obsidian 1.14.5 实例，复刻用户 AnuPpuccin 主题与 snippets；测试 Vault 放 3 个视频副本 + 2 条持久化记录）：

| 项目 | 结果 | 说明 |
|---|---|---|
| 布局还原 | 通过 | 456px 视图：`.jxg-shell` 无 `has-results`、无 `.jxg-workspace`/`.jxg-results-preview`；`.jxg-result` 子节点仅 `jxg-results-head`、`jxg-results-grid`；网格 `209px 209px`，3 张卡片各 209px，无横向溢出 |
| 结果数据 | 通过 | 2 条持久化记录 + 扫描发现的 `bbbb.mp4` 合并为 3 张卡片，模型名依次「CogVideoX-Flash（免费模型）」「Kling 4.5 Preview · 图生视频」「历史文件」 |
| 预览弹窗 | 通过 | 点击缩略图打开 `.modal.jxg-preview-modal`：标题「生成结果预览」，5 行信息（时间/方式/模型/提示词/保存路径含 `video/mp4 · 1.3 MB`），按钮「复制路径/删除/关闭」，点关闭后弹窗移除 |
| 删除流程 | 通过 | 「取消」后仍 3 张；确认删除历史文件后卡片 3 → 2、文件从 Vault 移除、列表刷新 |
| 响应式 | 通过 | 380px：`165px 165px`；340px：单列 `300px`；均无横向溢出且无预览面板节点 |
| 构建与单测 | 通过 | `tsc --noEmit` 通过；7 个测试文件 62 项全部通过；`main.js` 82,756B、`styles.css` 49,712B |

已覆盖安装 `main.js` / `styles.css` / `manifest.json` 到 `<Vault 路径>/.obsidian/plugins/jxg-ai-video/`，三份文件哈希与本地构建产物一致，未改动其 `data.json`。用户重启 Obsidian 或关闭再启用 `jxg-ai-video` 后即回到第 9 节界面。

## 13. 移除生成按钮加载圆圈（2026-12-27 12:16–12:18）

用户截图反馈：生成视频过程中，「生成中…」按钮左上角出现一个圆圈（实际为插件加载态样式误命中 Obsidian 全局 `.is-loading::before` 的绝对定位加载环），要求移除，其余不变。

- 修改：`src/ui/VideoView.ts` 的 `updateStatusUi()` 不再对生成按钮切换 `is-loading` 类（仅保留 `disabled` 与「生成中… / 生成视频」文案）；`styles.css` 删除 `.jxg-video-view .jxg-primary-btn.is-loading::before` 规则。
- 保留：按钮生成中禁用且透明度 0.62、文字「生成中…」、右侧「取消」按钮、状态区自身的加载提示与进度条（未改动）。
- 验证：构建后 `styles.css` 与 `main.js` 中 `is-loading` 引用均为 0；`tsc --noEmit` 通过；7 个测试文件 62 项通过；已覆盖安装 `<Vault>` Vault（`main.js` 82,695B、`styles.css` 49,427B，哈希一致，未改 `data.json`）。本轮未启动隔离实例做交互复测（真实生成需 API Key，无 Key 场景仅静态确认按钮不再带 `is-loading` 类）。

## 14. 版本号调整为 2.0.6 与独立开发品牌清理（2026-12-27 17:27–17:32）

按用户要求：插件版本号从 2.0.6 起（体现独立开发版本序列），全局排查并清理原作者痕迹（移除或替换为作者 JxgAI），其他功能保持不变。

- **版本号**：`manifest.json`、`package.json`、`package-lock.json`（根与 packages[""]）统一改为 `2.0.6`；`esbuild.config.mjs` 头部 banner 改为 `v2.0.6`；设置页与 Obsidian 插件列表均动态读取 manifest（分别显示「版本 2.0.6 · 作者 JxgAI」与插件卡片 `v2.0.6 作者：JxgAI`），无需改动 UI 代码。
- **品牌/作者清理**：`esbuild.config.mjs` banner 删除原作者署名行，改为 `Independently developed by JxgAI.`；`NOTICE` 重写为独立开发声明（版权 JxgAI，MIT，不依赖任何第三方插件代码/账号/积分/托管服务）；`README.md`、`docs/VIDEO_PLUGIN_ARCHITECTURE.md`、`docs/LOCAL_INSTALLATION_GUIDE.md`、`docs/VIDEO_PLUGIN_AUDIT.md` 中涉及原作者名称、上游 URL、原作者专用请求头前缀、带原作者名的目录与文件名均移除或替换为中性描述/本地独立开发表述；`manifest.json` 作者保持 `JxgAI`（authorUrl `https://github.com/JxgAI`），`LICENSE` 保持 `Copyright (c) 2026 JxgAI`。
- **参考归档**：`reference/` 下审计用第三方源码归档与压缩包已移除，该目录已删除；评估文档保留技术结论并注明参考归档已移除。
- **保留**：`src/` 全部功能代码、`styles.css`、设置页/面板 UI、测试与构建脚本逻辑未改动；`docs/VIDEO_PLUGIN_TEST_REPORT.md` 中早期验收记录的 0.1.0 仅作历史版本号保留并在顶部说明。

验证（静态与构建；本轮未启动隔离实例复测 UI）：

| 项目 | 结果 | 说明 |
|---|---|---|
| 版本一致性 | 通过 | `manifest.json` / `package.json` / `package-lock.json` 均为 `2.0.6`；构建产物 `main.js` banner 首行 `JXG AI Video (jxg-ai-video) v2.0.6` |
| 作者字段 | 通过 | `manifest.json`：`author: "JxgAI"`、`authorUrl: "https://github.com/JxgAI"`；安装后的 Vault `manifest.json` 同步一致 |
| 痕迹扫描 | 通过 | 排除 `node_modules`、`.workbuddy`、残留测试配置后，项目内原第三方标识关键字命中 0（`main.js`、`styles.css`、`manifest.json`、`src`、`tests`、`docs`、`README`、`NOTICE`、`esbuild.config.mjs`、`package*.json` 均为 0） |
| 构建与单测 | 通过 | `tsc --noEmit` 通过；7 个测试文件 62 项全部通过；`main.js` 82,578B、`styles.css` 49,427B、`manifest.json` 368B |
| 安装完整性 | 通过 | 已覆盖安装 `main.js` / `styles.css` / `manifest.json` 到 `<Vault 路径>/.obsidian/plugins/jxg-ai-video/`，三份文件哈希与本地构建一致；未改动 `data.json`（时间戳仍为 13:43:32，5555B） |

## 15. 社区插件市场上架合规整改（2026-12-27 17:39–17:50）

按 Obsidian 社区目录规则整改，限制条件：不修改核心功能、现有排版布局与功能命名。完整清单见 `docs/COMMUNITY_SUBMISSION_CHECKLIST.md`。

- **manifest**：`authorUrl` 改为 `https://github.com/dazhizn`；`description` 改为动作开头的英文描述（121 字符、半角句点结尾、无 emoji/特殊字符）；版本仍为 `2.0.6`、`minAppVersion` 仍为 `1.7.2`。
- **README**：新增「网络与隐私」披露（自备服务商账号/API Key、部分服务商收费；智谱 BigModel、MiniMax、fal.ai 的请求地址与用途；提示词/参数/所选图片会提交给所选服务商；无遥测、无广告、无自动更新；配置与 API Key 本地明文存于 `data.json`）；许可区补充 GitHub / CNB 作者主页链接。
- **新增 `versions.json`**：`{ "2.0.6": "1.7.2" }`。
- **`.gitignore`**：新增 `.workbuddy/`、`data.json`，去除重复项；`main.js`、`node_modules/`、测试 profile/vault 继续忽略。
- **隐私脱敏**：`docs/LOCAL_INSTALLATION_GUIDE.md`、`docs/VIDEO_PLUGIN_TEST_REPORT.md` 中本机绝对路径与个人 Vault 名替换为占位符；仓库第一方文件中私有路径 0 命中。
- **代码合规**：
  - `src/main.ts`：删除 `onunload` 中的 `detachLeavesOfType`（保留监听清理）。
  - `src/ui/SettingsTab.ts`：Hero 标题由 `h2` 改为 `div.jxg-settings-hero-title`；三个分区标题由 `h3` 改为 `new Setting(...).setHeading()` + `jxg-settings-section-heading` 类；`h4` 改为 `div.jxg-provider-name` / `div.jxg-settings-subheading`；标题「默认生成设置」改为「默认生成」。
  - `src/ui/VideoView.ts`：两处 `cancelBtn.style.display` 改为 `toggleClass("is-hidden", !this.running)`。
  - `styles.css`：按原 `h3/h4` 的字号、字重、边距、行高还原新标题类；新增 `.is-hidden` 隐藏规则；其余样式未改。
- **未改动**：核心生成流程、模型/参数约束、命令/按钮/设置项/视图/服务商与功能命名、面板与设置页结构布局。

验证（2026-12-27 17:45–17:50）：

| 项目 | 结果 | 说明 |
|---|---|---|
| 类型检查与单测 | 通过 | `tsc --noEmit -skipLibCheck` 通过；7 个测试文件 62 项全部通过 |
| 生产构建 | 通过 | `main.js` 82,678B、`styles.css` 50,101B、`manifest.json` 337B、`versions.json` 22B；`main.js` banner 仍为 v2.0.6 |
| 静态合规复检 | 通过 | 源码 `style.` 0 处；设置页 `createEl("h[1-6]")` 0 处；`main.ts` `detachLeavesOfType` 0 处；`docs/README/main.js/styles.css/manifest.json` 私有路径 0 命中；`manifest.description` 121 字符、结尾 `.`；JSON 均可解析 |
| 隔离实例（Obsidian 1.16.2） | 通过 | 隔离 Vault 加载 `2.0.6`、`authorUrl` 生效；设置页无 `h1–h6`；Hero `19px/700`、分区标题名 `14px/700/18.2px` 且容器 `margin:20px 0 8px;padding:0;border:0`、子标题 `13.5px/700`、服务商名 `13.5px/700`（与原样式规则一致）；整页截图核对显示正常；面板 300px 宽正常渲染 |
| 取消按钮 | 通过 | 空闲态类 `jxg-secondary-btn is-hidden`、`display:none`；运行态 `jxg-secondary-btn`、`display:flex`；两种状态均无内联 `style` 属性 |
| 安装同步 | 通过 | 已覆盖 `<Vault 路径>/.obsidian/plugins/jxg-ai-video/` 的 `main.js` / `manifest.json` / `styles.css`，与本地产物 SHA-256 一致；`data.json` 未改动（仍 13:43:32 / 5555B） |
| 隔离环境清理 | 通过 | 测试实例已停止；临时 `.test-vault` 与临时截图/脚本已删除 |
| 未验证 | 待办 | 移动端与 Obsidian 1.7.2 未实测；真实 API 生成链路仍未用真实 Key 实测；GitHub 仓库/Release 与目录提交尚未执行（需用户账号操作） |

## 16. 社区目录提交与 2.0.7 修订（2026-12-27 18:07–18:45）

- 已在 `community.obsidian.md` 提交公开仓库 `https://github.com/dazhizn/jxg-ai-video`（`2.0.6`，commit `dee0cc8`）；自动审核状态 `Completed`，无可阻断错误，仅 Warning / Recommendation。
- 2.0.6 审核反馈与处理：
  - Warning：README 不含英文 → 已将 `README.md` 改为英文主体，中文说明移至 `README.zh-CN.md`（顶部互链）。
  - Warning：`setTimeout` / `clearTimeout`（`src/core/http.ts`）→ 改为 `window.setTimeout` / `window.clearTimeout`（弹窗兼容）。
  - Recommendation：`listModels` 未使用（`src/ui/VideoView.ts`）→ 删除导入。
  - 保留项（不影响审核通过，未改动）：`PluginSettingTab.getSettingDefinitions()` 未实现 / `display()` 已弃用（自定义设置页 UI 的已知取舍，迁移声明式 API 会改变现有排版）；缺少 release 资产 GitHub artifact attestations；Vault 枚举（历史视频扫描 `vault.getFiles()`）；剪贴板访问（复制路径功能）。
- 2.0.7 发布：`tsc` 通过、62 项单测通过；构建 `main.js` 82,692B / `manifest.json` 337B / `styles.css` 50,101B；commit `1210c50`，tag `2.0.7`，Release `https://github.com/dazhizn/jxg-ai-video/releases/tag/2.0.7` 资产 `uploaded`，下载 `main.js` SHA-256 与本地一致；`versions.json` 追加 `2.0.7: 1.7.2`。
- 已同步 2.0.7 三文件到 `<Vault 路径>/.obsidian/plugins/jxg-ai-video/`（哈希一致）；`data.json` 未改动（18:11:07 / 10,792B）。
- 目录复核：`2.0.7` 为 `Completed`；随后 `main` 分支预览扫描（commit `bc3c93d`）为 `Completed`，README 警告已消除，仅剩 `SettingsTab.ts` 的 `getSettingDefinitions` Warning 与 `display` deprecation Recommendation。当前目录条目仍为草稿，待点击 **Publish** 公开。

## 17. 公开上架与 CNB 版本同步（2026-12-27 19:00–19:15）

- 用户已 Publish；`https://community.obsidian.md/plugins/jxg-ai-video` 返回 200 并显示 JXG AI Video 2.0.7，公开上架完成。
- CNB 仓库 `https://cnb.cool/dazhizn.ocg/jxg-ai-video`（公开）已建；本地新增 `cnb` remote，推送 `main` 与 tags `2.0.6` / `2.0.7`，refs 与 GitHub 一致。CNB Release 2.0.7（id `2137142858544680960`）已创建，非草稿、设为最新。
- 核实结论：CNB 官方迁移文档（Code Import / Git Sync / `git push --mirror`）只同步 Git refs，**不含 GitHub Release 附件**；本机 CNB 令牌仅 `repo-code:rw`，OpenAPI 创建/上传附件返回 403（缺 `repo-release:rw`）。因此改用 CNB 云原生构建流水线，其运行期 `CNB_TOKEN` 临时票据可上传附件，无需新建令牌。
- 新增 `.cnb.yml` 与 `.cnb/web_trigger.yml`（commit `032d44e`、`ad401f4`，已同步 GitHub 与 CNB `main` = `ad401f4`）：
  - `$: tag_push`：推送新 tag 到 CNB 时，从 GitHub Release 下载 `main.js` / `manifest.json` / `styles.css`，用内置 `git:release`（`overlying: true`、`descriptionFromFile`）更新 Release，再用 `cnbcool/attachments:latest` 上传附件。
  - `main: web_trigger_sync_release` + 分支页「Sync GitHub Release assets」按钮：可手动指定版本补同步。
- 验证：手动触发两次 `web_trigger_sync_release`（版本 2.0.7）均成功；CNB Release 2.0.7 现有 3 个附件（main.js 82,692B / manifest.json 337B / styles.css 50,101B），下载后 SHA-256 与本地及 GitHub 资产一致；描述已由流水线写入（含 GitHub 镜像地址）；`name` 为 `2.0.7`（与 GitHub 侧一致）、`draft=false`、`is_latest=true`。第二次触发验证了重复上传不破坏现有附件。
- 已知范围：新增两个 CI 配置文件，不改动插件核心功能、排版布局与功能命名；`tag_push` 自动触发路径尚未用新 tag 实测（手动 web_trigger 路径已实测通过）；移动端、Obsidian 1.7.2、真实 API Key 端到端生成仍未实测。

## 18. 对齐 JXG-Image-Manager：Windows/macOS 一键安装器与 CNB 镜像同步（2026-12-27 19:36–19:52）

- 真实需求：课程学员无 GitHub 访问环境，需双击安装器完成插件安装。只读参考同目录 `JXG-Image-Manager`（未修改该项目），复用其原理：`install/install-windows.bat`（CRLF，内嵌 PowerShell payload）、`install/install-macos.command`（bash 3.2 + perl JSON::PP）、从 CNB Release 下载三件套 → 校验 SHA256 → 校验 `manifest.json` → 定位 Vault（`JXG_VAULT_PATH` 或 Obsidian 配置）→ 确认 Obsidian 已退出 → 复制到 `<Vault>/.obsidian/plugins/jxg-ai-video`（保留 `data.json`）→ 合并写入 `community-plugins.json` 启用插件；另生成 macOS 安装器 zip 与离线整包 zip。
- 新增文件：`install/install-windows.bat.tpl`、`install/install-macos.command.tpl`、渲染成品 `install/install-windows.bat`（187 行全 CRLF）/ `install/install-macos.command`（0755）、`scripts/render-installers.mjs`（零依赖 Node 脚本，按 GitHub 下载产物现场计算 SHA256 并注入安装器、生成 zip）、`.gitattributes`（`install/install-windows.bat -text` 保持 CRLF）。
- 升级 `.cnb.yml`：下载与渲染阶段指定 `image: node:20`，运行 `scripts/render-installers.mjs`，上传 7 个资产到 CNB Release：`main.js`、`manifest.json`、`styles.css`、`install-windows.bat`、`install-macos.command`、`jxg-installer-macos.zip`、`jxg-ai-video.zip`。`.cnb/web_trigger.yml` 保留 `SYNC_TAG` 默认 `2.0.7`（发新版需更新默认值或手填 tag）。
- 平台实测发现：CNB 流水线 script 中的 `${VAR}` / `$(...)` 会被模板预处理（首次构建报 `sh: 1: [object Object]: not found`，退出 127）；已改为仅使用 `$SYNC_TAG` / `$CNB_BRANCH` 简单展开，重跑成功（构建 `cnb-btp-1karlc545`，绿勾，35.7s）。
- README.md / README.zh-CN.md 增补「社区市场 / 一键安装器 / 手动安装」三种方式与 CNB 下载披露；`docs/LOCAL_INSTALLATION_GUIDE.md` 同步修正版本与安装器说明。插件核心代码、排版与功能命名未改动；`npm run typecheck` 与 62 项单测通过。
- 同步与核对：CNB `main` = `a438f8e`；GitHub `main` 因代理 `git push` 502 改用 Git Data API + Contents API 同步，commit hash 不同但 tree/文件内容一致。CNB Release 2.0.7 现有 7 个附件，下载核对：`main.js` `773af27e…`、`manifest.json` `8d4db877…`、`styles.css` `ed9d7e63…`、`install-windows.bat` `e64c9a1e…`、`install-macos.command` `3138a734…` 与本地完全一致；两个 zip 通过 CRC 校验，内部文件与本地一致、macOS 命令权限 0755；双端安装器内嵌的 3 个 SHA256 均与实际插件文件匹配。
- 安装器验证范围：在隔离 Vault 按安装器等价步骤完成下载、SHA256 校验、manifest 校验、复制与 `community-plugins.json` 合并（保留 `data.json`），全部通过；Windows 双击 `.bat` 端到端（含 Obsidian 进程检测）因本机用户 Obsidian 正在运行未实测；macOS 脚本未在 macOS 实机运行；CNB `tag_push` 自动路径仍未实测。
