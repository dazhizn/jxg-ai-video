# JXG AI Video — 架构与 API 接入方案

## 1. 目标与边界

- 独立 Obsidian 插件，只做视频生成：文生视频、图生视频、首尾帧生视频。
- 不依赖任何第三方插件账号、积分、授权或托管服务。
- 支持多服务商、多模型配置；API Key 只存本地插件数据，不进日志。
- 未配置 Key 时插件可完整运行 UI 与参数组装校验，但不发起真实请求、不伪造结果。

## 2. 总体分层

```
┌─────────────────────────────────────────────────────────────┐
│ Obsidian 插件入口 src/main.ts                               │
│  - 注册右侧栏视图 JXG AI Video                              │
│  - 注册命令“打开视频生成面板”                               │
│  - 注册设置页（服务商 / 默认参数 / 保存目录 / 日志）         │
└───────────────┬──────────────────────────────┬──────────────┘
                │                              │
        ┌───────▼────────┐            ┌────────▼─────────┐
        │ ui/VideoView   │            │ ui/SettingsTab   │
        │ 模式/素材/参数  │            │ 服务商配置       │
        │ 状态/预览       │            │ 连接测试/日志    │
        └───────┬────────┘            └────────┬─────────┘
                │  GenerationRequest            │ 测试连接
        ┌───────▼──────────────────────────────▼─────────┐
        │ core/generationService.ts                       │
        │  校验 → 提交 → 轮询 → 下载 → 保存 Vault         │
        └───────┬──────────────────────────────┬─────────┘
                │                              │
        ┌───────▼────────┐            ┌────────▼─────────┐
        │ core/models.ts │            │ core/vaultMedia  │
        │ 服务商/模型清单 │            │ 读图/存视频       │
        └───────┬────────┘            └──────────────────┘
                │ ProviderAdapter
     ┌──────────┴───────────┐
┌────▼─────────┐    ┌───────▼────────┐
│ adapters/    │    │ adapters/fal   │
│ minimax.ts   │    │ .ts            │
└──────────────┘    └────────────────┘
```

- 所有网络请求通过 `core/http.ts` 的 `HttpTransport` 接口；Obsidian 内使用 `requestUrl`（`throw: false`），单测使用假传输。
- 适配器不直接接触 Vault 或 DOM，只做：提交任务、查询状态、获取下载地址/字节、连接测试。
- `generationService` 负责统一状态（排队/生成中/下载/保存/失败/取消）与日志记录。

## 3. 目录结构

```
JXG-AI-Video/
├─ manifest.json / package.json / tsconfig.json / esbuild.config.mjs
├─ main.js / styles.css          构建产物（main.ts 打包生成；styles.css 源文件直接在根）
├─ src/
│  ├─ main.ts
│  ├─ core/
│  │  ├─ types.ts               领域类型
│  │  ├─ models.ts              服务商与模型静态清单（含能力与参数约束）
│  │  ├─ settings.ts            设置结构、默认值、迁移
│  │  ├─ http.ts                传输接口与 Obsidian 实现
│  │  ├─ validation.ts          请求校验与请求体组装
│  │  ├─ logging.ts             环形日志 + 密钥脱敏
│  │  ├─ vaultMedia.ts          图片读取/DataURL、视频保存、文件名生成
│  │  ├─ generationService.ts   生成编排与轮询
│  │  └─ adapters/
│  │     ├─ index.ts            适配器注册表
│  │     ├─ minimax.ts
│  │     └─ fal.ts
│  └─ ui/
│     ├─ VideoView.ts
│     └─ SettingsTab.ts
├─ docs/                        评估/架构/测试报告/安装指南
└─ tests/                       vitest 单测（请求组装、校验、脱敏）
```

## 4. 服务商与模型（2026-12-27 官方文档核对）

### 4.0 智谱 BigModel（免费模型，CogVideoX-Flash）

- API 基地址：`https://open.bigmodel.cn/api/paas/v4`（国际版可改 `https://api.z.ai/api/paas/v4`）。
- 认证：`Authorization: Bearer <API Key>`。
- 免费依据：智谱官方文档将 CogVideoX-Flash 列为免费视频生成模型（定价 0 元/次），未设次数上限，受账号并发/速率限制。
- 流程（依据官方《视频生成(异步)》《查询异步结果》文档与官方 `zhipuai` SDK 2.1.5 源码）：
  1. `POST /videos/generations`
     ```json
     {
       "model": "cogvideox-flash",
       "prompt": "…",                 // ≤512 字符
       "image_url": "<纯 Base64>",     // 可选，图生视频首帧；SDK 类型为 string，支持 URL 或 Base64
       "duration": 5,                  // 5 或 10
       "size": "1920x1080"             // 仅文生视频传；720p=1280x720/720x1280，1080p=1920x1080/1080x1920
     }
     ```
     返回 `{ id, model, request_id, task_status }`。
  2. `GET /async-result/{id}` → `task_status: PROCESSING / SUCCESS / FAIL`；成功时 `video_result[0].url` 为视频地址，直接下载。
- 连接测试：`GET /async-result/jxg-connection-probe`（不存在的任务 ID），不创建生成任务、不产生费用；401/403 或鉴权类错误码判为失败。
- 能力边界：
  - 文生视频：5/10 秒，720p/1080p，16:9 与 9:16。
  - 图生视频：仅首帧（`image_url` 单图 Base64），画幅跟随首帧，不传 `size`；图片 PNG/JPG ≤5MB。
  - 首尾帧：官方文档中“传入两张图作为首尾帧”的说明位于付费 `cogvideox-3` 参数下，`cogvideox-flash` 未确认支持，因此插件不提供该模式入口（选择“首尾帧视频”时智谱模型不出现），避免误传。
- 未实测项：没有智谱 API Key，尚未对线上接口发起真实请求；“image_url 纯 Base64”按 SDK 类型与文档“Base64 编码传入”实现。

### 4.1 MiniMax 开放平台（默认高质量档）

- API 基地址：`https://api.minimax.io`（可在设置中改为国内域名 `https://api.minimax.cn`，两者文档结构一致）。
- 认证：`Authorization: Bearer <API Key>`。
- 流程：
  1. `POST /v1/video_generation`
     ```json
     {
       "model": "MiniMax-Hailuo-02",
       "prompt": "…",
       "first_frame_image": "data:image/png;base64,…",   // 可选
       "last_frame_image": "data:image/png;base64,…",    // 可选
       "duration": 6,
       "resolution": "768P"
     }
     ```
     返回 `task_id`、`base_resp`。
  2. `GET /v1/query/video_generation?task_id=…` → 状态 `Preparing/Queueing/Processing/Success/Fail`，成功返回 `file_id`。
  3. `GET /v1/files/retrieve?file_id=…` → `file.download_url`，再下载视频字节。
- 首尾帧图片：官方支持公网 URL 或 Base64 Data URL；JPG/JPEG/PNG/WebP，<20MB，短边 >300px，宽高比 2:5–5:2。
- 能力限制：时长 768P 为 6/10 秒，1080P 仅 6 秒（含尾帧时 1080P 仅 6 秒）；无画幅比例参数、无音频开关参数、无负向提示词参数。
- 提示词 ≤2000 字符。

### 4.2 fal.ai

- Queue API：`POST https://queue.fal.run/{modelId}`，认证 `Authorization: Key <FAL_KEY>`，请求体 `{ "input": { … } }`，返回 `request_id / status_url / response_url`。
- 查询状态：`GET {status_url}` → `IN_QUEUE / IN_PROGRESS / COMPLETED`；完成后 `GET {response_url}` 取结果。
- 图片上传（官方 `@fal-ai/client` 1.11.0 源码）：
  1. `POST https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3`，body `{content_type, file_name}` → `{upload_url, file_url}`；
  2. `PUT {upload_url}`，`Content-Type` 为图片类型，body 为图片字节；得到 `file_url` 作为模型输入。
- 内置模型：
  | 模型 | 能力 | 输入字段 |
  | --- | --- | --- |
  | `kling/v4.5-preview/text-to-video` | 文生视频 | `prompt`、`duration`（3–45，默认 10）、`resolution`（480p/1080p）、`aspect_ratio`（auto,16:9,9:16,1:1,4:3,3:4,21:9） |
  | `kling/v4.5-preview/image-to-video` | 图生视频、首尾帧 | `start_image_url`、`end_image_url`（可选，设尾帧时必须提供 `prompt`）、`prompt`、`duration`（3–45）、`resolution`（480p/1080p） |
  | `fal-ai/kling-video/v3/pro/image-to-video` | 图生视频、首尾帧、音频开关 | `start_image_url`、`end_image_url`（可选）、`prompt`、`duration`（3–15 字符串，默认 "5"）、`generate_audio`（默认 true） |
- 模型不支持画幅比例参数时，UI 隐藏/禁用该控件（Kling 图生视频画幅由首帧决定）。
- 已知限制：Kling 4.5 图生视频要求首帧 ≥300px、宽高比 2:5–5:2、≤30MB；Kling v3 Pro 有音频开关。

### 4.3 未内置但已验证可扩展

- Replicate 官方模型 `minimax/hailuo-02`：`POST https://api.replicate.com/v1/models/minimax/hailuo-02/predictions`，Bearer 认证，input 支持 `prompt / first_frame_image / last_frame_image / duration / resolution / prompt_optimizer`，文件支持 HTTP URL 或 Data URL（≤256KB 推荐），输出为需带认证头下载的 URL。后续可作为第三个适配器加入，不改动核心层。

## 5. 模型能力描述（驱动 UI 与校验）

```ts
interface VideoModelSpec {
  key: string;                 // 全局唯一：providerId + "/" + modelId
  providerId: "zhipu" | "minimax" | "fal";
  providerModelId: string;     // 服务商侧模型 ID
  name: string;
  description: string;
  modes: Array<"text" | "image" | "first_last">;
  acceptsFirstFrame: boolean;
  acceptsLastFrame: boolean;
  promptRequired: boolean;     // 图生视频是否必须写提示词
  promptMaxChars: number;
  aspectRatios: string[];      // 空数组表示服务商/模型不支持设置
  defaultAspectRatio?: string;
  resolutions: string[];       // 空数组表示不支持设置
  defaultResolution?: string;
  durationValues?: number[];   // 离散可选值
  durationRange?: { min: number; max: number; default: number };
  supportsAudioToggle: boolean;
  defaultGenerateAudio: boolean;
  notes: string[];             // 约束说明（展示在界面）
}
```

UI 只展示模型实际支持的能力：不支持的选项不渲染，提交时 `validation.ts` 再做一次硬校验，避免 UI 绕过。

## 6. 关键流程

### 6.1 生成流程

1. 用户在侧边栏选择模式（文生/图生/首尾帧），选择图片（Vault 图片列表或文件选择器，弹窗内选图并预览）。
2. 选择服务商与模型（只列出支持当前模式的模型；切换模型后参数按新模型能力重置为默认值）。
3. 点击生成：
   - 本地校验：Key 是否配置、提示词、帧图必填/角色、大小/类型、时长/分辨率/比例是否在允许集合。
   - 适配器 `submit` 得到任务句柄。
   - 立即进入轮询（默认 5 秒一次；服务商建议 10 秒时按 10 秒），支持取消；超过 15 分钟提示超时但保留任务 ID。
   - 成功后适配器下载视频字节；`vaultMedia` 写入 `<保存目录>/jx-ai-video-YYYYMMDD-HHmmss-<rand>.mp4`。
   - 界面显示 `<video controls>` 预览（`vault.adapter.getResourcePath` 或 blob URL），并展示保存路径。
4. 任何一步失败：状态区显示可读错误，日志记录脱敏后的详细信息。

### 6.2 首尾帧数据流

```
Vault 图片 → ArrayBuffer → 校验 MIME/大小
  ├─ MiniMax：转 Data URL 放入 first_frame_image / last_frame_image 字段
  └─ fal：上传 CDN → 得到 URL，放入 start_image_url / end_image_url 字段
模型能力校验：若模型 acceptsLastFrame=false 或当前模式不匹配，禁止提交并提示
```

不支持的组合（例如模型不接受尾帧却选择了尾帧、Kling 4.5 图生视频尾帧缺少 prompt、MiniMax 1080P 选了 10 秒）在提交前直接报错，不做静默丢弃。

## 7. 配置与安全

- 配置存储：`data.json`（Obsidian `loadData/saveData`），字段：`activeProviderId`、`activeModelId`、各服务商 `apiKey`/`baseUrl`、默认参数、保存目录、最近 200 条日志。
- 日志脱敏：任何日志与错误文案在写入前把当前配置中的 API Key 替换为 `***`；不记录请求头。
- API Key 在设置页以密码输入框显示，不写入导出日志。
- 连接测试：MiniMax 使用查询接口探测（不创建任务）；fal 使用 `storage/upload/initiate` 探测鉴权（不产生生成费用、不上传文件）。
- 持久化：重启 Obsidian 后配置、默认参数、日志保留。

## 8. 未纳入本阶段的内容

- 自动上架社区插件市场、跨设备同步、任务断点恢复（重启后继续轮询旧任务）。
- 图片生成/编辑、聊天、知识库、工作流画布。
- 真实计费统计（服务商返回的 usage 仅在日志记录可读字段）。
