# JXG AI Video — 独立开发评估与能力边界说明

评估对象：第三方参考实现（仅用于早期可行性评估，参考归档不参与构建并已从本仓库移除）
许可：参考实现采用 MIT License；本项目源代码全部由 JxgAI 独立编写，不包含该参考实现的源代码文件。

结论先行：

1. 原项目的视频生成**不是**插件直连第三方模型服务商实现的，而是调用参考实现自己的托管后端（其自有云端域名）。所有请求都带 `x-license-key`，受授权（license）与积分（credits）约束。**无法在遵守边界的前提下复用其云端链路**。
2. 可复用的只有“概念与数据结构”：首帧/尾帧的角色命名（`first_frame` / `last_frame`）、模型能力字段（`supported_frame_roles`）、请求参数命名（`duration_seconds`、`aspect_ratio`、`generate_audio`、`resolution`）。原项目没有可直接搬用的独立 UI 组件、也没有任何直连服务商的适配器代码。
3. 原项目没有独立的“视频生成侧边栏卡片”。视频功能存在于两处：Studio 工作流节点（`studio.video_generation`）和聊天中的工具调用（`generate_video`）。本项目要求的独立中文界面需要完全重写。
4. 首尾帧确实被真实传递：读取 Vault 图片 → 计算 SHA-256 → 调托管接口 `/api/plugin/images/inputs/prepare` 换签名上传地址 → PUT 上传 → 把带 `role` 的已上传引用放入创建任务的 `frame_images`。缺少能力校验之外的本地适配；是否允许尾帧由模型目录的 `supported_frame_roles` 决定。
5. 结论：独立插件必须**新建服务商适配层 + 独立 UI + 本地配置/保存**，只借鉴其命名与校验思路。本项目源码全部为新写代码，不复制原项目源代码文件。

---

## 1. 视频功能文件路径

| 文件 | 行数 | 作用 |
| --- | --- | --- |
| `src/services/videos/ManagedVideoGenerationAdapter.ts` | 574 | 托管视频任务编排：准入、帧图准备、创建任务、轮询、下载、交付确认、恢复 |
| `src/services/videos/ManagedVideoModelCatalog.ts` | 171 | 解析 `/api/plugin/videos/models` 返回的模型目录与参数快照（`snapManagedVideoRequestToModel`） |
| `src/services/videos/VideoGenerationAvailability.ts` | 17 | 检查 `hosted_videos` 能力是否可用 |
| `src/services/managed/ManagedMediaJobClient.ts` | 304 | 托管媒体 HTTP 客户端：创建/状态/列表/下载/交付确认，以及图片输入准备上传 |
| `src/services/managed/ManagedMediaJobContract.ts` | 481 | 请求体与响应体的严格校验/解码（含 `ManagedVideoCreateBody`） |
| `src/services/managed/adapters/HostedTransportAdapter.ts` | 296 | 传输层：`baseUrl`、`x-license-key`、授权拒绝通知 |
| `src/services/managed/ManagedAdmission.ts` | 106 | 授权/准入检查 |
| `src/services/managed/ManagedJobRecoveryStore.ts` 等 | — | 任务恢复记录（断点续查、交付时序） |
| `src/studio/nodes/videoGenerationNode.ts` | 164 | Studio 视频生成节点：解析提示词、首尾帧输入、参数，调用 `api.generateVideo` |
| `src/studio/StudioApiExecutionAdapter.ts` | 108 起 | `generateVideo` 装配：按模型 `supportedFrameRoles` 校验帧角色，按模型参数做快照，然后交给 `ManagedVideoGenerationAdapter` |
| `src/studio/StudioVideoModelOptions.ts` | 62 | 视频模型/时长/分辨率/比例下拉选项 |
| `src/studio/StudioMediaModelCapabilities.ts` | — | 根据 `supportedFrameRoles` 隐藏不支持的首/尾帧端口并生成说明文案 |
| `src/tools/video/VideoToolService.ts` | 205 起 | 聊天工具 `generate_video`：读取 Vault 图片路径、调用托管视频、保存到 `GENERATED_VIDEOS_FOLDER` |
| `src/tools/video/VideoTools.ts` | 70 起 | `generate_video` 工具 schema |
| `src/tools/video/VideoToolHost.ts` | 22–49 | 装配 `ManagedMediaJobClient`、`ManagedVideoGenerationAdapter`、模型目录 |

## 2. 核心调用关系

```
Studio 节点 videoGenerationNode.execute()
  └─ context.services.api.generateVideo()                    [StudioApiExecutionAdapter]
       ├─ findVideoModel() + 校验 frame.role ∈ model.supportedFrameRoles
       ├─ snapManagedVideoRequestToModel()                   [ManagedVideoModelCatalog]
       └─ videos.generate()                                  [ManagedVideoGenerationAdapter]
            ├─ availability()  → hosted_videos 能力可用?     [VideoGenerationAvailability]
            ├─ admission()     → /api/plugin/license/validate [ManagedAdmission]
            ├─ normalizePayload()（校验 model/prompt/frames/参数）
            ├─ recovery.createAdmitted() ...（本地恢复记录）
            ├─ prepareFrames() → ManagedMediaJobClient.images.prepareInputs()
            │     ├─ POST /api/plugin/images/inputs/prepare
            │     └─ PUT  {upload.url}（逐张上传）
            ├─ jobs.create()   → POST /api/plugin/videos/generations/jobs
            │      body: { model, prompt, frame_images?, options? }
            │      headers: x-license-key, x-provider-contract,
            │               x-provider-job-contract, x-provider-capability: video_generation,
            │               x-request-id, idempotency-key
            ├─ jobs.status()   → GET /api/plugin/videos/generations/jobs/{jobId}
            │      queued / processing / succeeded / failed / expired
            ├─ jobs.downloadOutput() → GET .../{jobId}/outputs/{index}
            └─ jobs.acknowledgeDelivery() → POST .../{jobId}/delivery
```

聊天工具 `generate_video` 走同一条 `host.videos.generate()` 链路，仅入口与保存逻辑不同。

## 3. 视频请求体与首尾帧数据结构

原项目创建任务请求体（`ManagedMediaJobContract.ts` L30–35、L430–466）：

```jsonc
{
  "model": "string, 1..160",
  "prompt": "string, 1..8000",
  "frame_images": [
    {
      "type": "uploaded",
      "key": "上传后返回的 key",
      "mime_type": "image/png | image/jpeg | image/webp",
      "size_bytes": 1,
      "sha256": "64位hex",
      "role": "first_frame | last_frame"
    }
  ],
  "options": {
    "duration_seconds": 1,      // 1..60 整数
    "resolution": "string",     // ^[A-Za-z0-9][A-Za-z0-9._-]{0,15}$
    "aspect_ratio": "16:9",     // ^[0-9]{1,2}:[0-9]{1,2}$
    "generate_audio": true,
    "seed": 0
  }
}
```

- 帧角色限定 `first_frame` / `last_frame`，最多各一张（同角色不可重复）。
- 帧图在本地先算 SHA-256 与大小，再向托管后端申请上传；上传完成后只传引用，不传图片字节。
- 模型能力来自 `/api/plugin/videos/models`：`supported_frame_roles`、`allowed_durations_seconds`、`allowed_resolutions`、`allowed_aspect_ratios`、`supports_audio_toggle`、`estimates[].estimated_credits`。
- 参数会按模型能力“就近对齐”（`snapManagedVideoRequestToModel`），例如分辨率不在列表时回退默认值。
- 视频状态轮询字段：`job.status`、`poll_after_ms`、`typical_duration_ms`；产物元数据：`index / mime_type / size_bytes / sha256 / width / height / duration_seconds`。
- 失败码：`video_generation_failed`、`job_expired`；交付确认带下载/展示/写盘时间偏移与产物尺寸。

## 4. 原项目服务端依赖与账号/积分依赖

| 依赖 | 位置 | 性质 |
| --- | --- | --- |
| 参考实现托管 API | `src/constants/externalServices.ts` L26、`HostedTransportAdapter.ts` | 所有视频创建/状态/下载/上传都指向它 |
| 授权密钥 `x-license-key` | `HostedTransportAdapter.ts` L221 | 需要参考实现授权；无授权即 401/403 |
| 授权准入 `/api/plugin/license/validate` | `HostedTransportAdapter.ts` L36、`ManagedAdmission.ts` | 每次生成前的准入 |
| 积分/计费 | `ManagedVideoModelCatalog.ts`（`estimatedCredits`）、`ManagedMediaJobContract.ts`（`usage.raw_usd`）、HTTP 402 文案 | 需要购买积分 |
| 托管模型目录 `/api/plugin/videos/models` | `HostedCatalogCache.ts` L72 | 模型清单与能力均来自云端，插件内无内置模型 |
| 托管图片上传 `/api/plugin/images/inputs/prepare` | `ManagedMediaJobClient.ts` L293 | 签名上传地址由云端签发 |
| 任务恢复/交付协议 | `ManagedJobRecoveryStore.ts`、`ManagedRecoveryRecordDecoder.ts`、`acknowledgeDelivery` | 与云端 `managed-job-protocol-v2` 强绑定 |

因此：原项目**没有**任何可直接复用的服务商 API 地址、模型 ID、请求字段映射或 API Key 管理逻辑。

## 5. 可复用 / 需适配 / 需重写 / 无关模块

### 可直接借鉴（不复制源码，仅沿用概念与命名）
- 首尾帧角色命名 `first_frame` / `last_frame`。
- 以模型能力驱动 UI：不支持尾帧的模型不得提交尾帧，并明确提示。
- 请求参数语义：时长、分辨率、画幅比例、音频开关、提示词长度上限。
- 图片校验维度：MIME（PNG/JPEG/WebP）、大小上限、首尾帧各一张。

### 需要适配 / 必须重写
- 服务商适配层：全新编写（原项目只有其自有托管协议）。
- 任务状态机、轮询、下载、保存 Vault：全新编写（原项目与恢复协议、交付确认、积分绑定）。
- API 配置中心与多服务商/多模型管理：原项目无此功能。
- 独立中文 UI（视频生成侧边栏 + 设置页）：原项目无独立卡片，其 Studio 节点 UI 与聊天工具卡片不属于本项目范围。
- Vault 图片选择与预览：原项目通过 Studio 端口或工具参数路径传入，无独立选图 UI。

### 与原项目无关、不纳入本项目的模块
- 图片生成与编辑、AI 聊天、知识库、语义搜索、Transcript/音频处理、Studio 工作流编辑器、Codex/Claude 本地代理、计费与授权管理、任务恢复协议。

## 6. 技术风险

| 风险 | 说明 | 应对 |
| --- | --- | --- |
| 服务商 API 时效性 | 原项目自身文档显示 `veo-3.1-generate-preview` 已于 2026-10-22 关停；视频 API 变动频繁 | 适配器按模型声明能力与参数映射，新增模型只加声明与映射；文档记录核对日期与来源 |
| 首尾帧语义不一致 | 不同服务商字段、图片要求、时长限制不同（如 fal Kling 4.5 尾帧要求必须带 prompt；MiniMax 1080P 仅 6 秒） | 按模型分别声明约束并在提交前校验，不支持的组合直接报错 |
| 图片体积与上传方式 | MiniMax 接受 Base64 Data URL（<20MB），fal 需要先上传 CDN 换 URL；Replicate 仅对 ≤256KB 明确推荐 Data URL | 为每家适配器实现各自上传策略，限制图片大小 |
| API Key 泄露 | 设置保存在 Vault 的 `.obsidian/plugins/jxg-ai-video/data.json`，日志/错误信息可能带密钥 | 密钥不写日志，统一经脱敏函数输出；错误文案不回显请求头 |
| 计费 | 视频生成为按次/按秒计费的付费调用，真实测试会产生费用 | 未提供 API Key 时不发起真实请求，仅做参数组装与单测；真实生成由用户确认后再执行 |
| 轮询时长与取消 | 视频生成耗时数分钟，插件卸载/切换面板时应能中止 | 使用 AbortController，取消后停止轮询并保留任务 ID 供再次查询（本项目提供取消按钮与超时） |
| 许可合规 | 本项目为独立开发 | 代码、界面、适配器均独立编写，不包含第三方插件源码；`LICENSE` 与 `NOTICE` 版权归 JxgAI |
| 文件名/格式 | 各服务商输出可能为 mp4/webm 或需带鉴权下载 | 下载时按响应 content-type 与 URL 推断扩展名，统一保存到设定目录 |

## 7. 审计结论

- 原项目**可借鉴的只是产品数据结构与校验思路**，没有任何服务商直连代码可以复用。
- 独立插件从零构建：配置中心 → 适配器 → 生成服务 → Vault 工具 → UI。
- 第一批内置服务商与模型（均于 2026-12-27 对照官方文档核对，详见 `VIDEO_PLUGIN_ARCHITECTURE.md` 的“文档依据”一节）：
  - MiniMax 开放平台 `MiniMax-Hailuo-02`（文生/图生/首尾帧）。
  - fal.ai `kling/v4.5-preview/text-to-video`、`kling/v4.5-preview/image-to-video`、`fal-ai/kling-video/v3/pro/image-to-video`。
- 未提供真实 API Key 时，真实生成验收不做，不会以模拟结果代替。
