import type { GenerationMode } from "./types";

export interface DurationRange {
	min: number;
	max: number;
	default: number;
}

export interface VideoModelSpec {
	/** 全局唯一键：providerId + "/" + providerModelId */
	key: string;
	providerId: string;
	providerModelId: string;
	name: string;
	description: string;
	modes: readonly GenerationMode[];
	acceptsFirstFrame: boolean;
	acceptsLastFrame: boolean;
	/** 非文生模式下是否强制要求提示词 */
	promptRequired: boolean;
	/** 是否在使用尾帧时必须提供提示词（模型特例） */
	promptRequiredWithLastFrame?: boolean;
	promptMaxChars: number;
	/** 单张帧图片最大字节数 */
	maxFrameBytes: number;
	/** 该模型接受的图片 MIME；未设置时默认 PNG / JPG / WebP */
	allowedFrameMimeTypes?: readonly string[];
	/** 空数组表示该模型/服务商不支持设置画幅比例 */
	aspectRatios: readonly string[];
	defaultAspectRatio?: string;
	/** 空数组表示不支持设置分辨率 */
	resolutions: readonly string[];
	defaultResolution?: string;
	durationValues?: readonly number[];
	durationRange?: DurationRange;
	/** 离散时长时的默认值（未设置时取 durationValues[0]） */
	defaultDurationSeconds?: number;
	supportsAudioToggle: boolean;
	defaultGenerateAudio: boolean;
	notes: readonly string[];
}

export interface ProviderSpec {
	id: string;
	name: string;
	defaultBaseUrl: string;
	apiKeyPlaceholder: string;
	docsUrl: string;
	models: readonly VideoModelSpec[];
}

export const PROVIDERS: readonly ProviderSpec[] = [
	{
		id: "zhipu",
		name: "智谱 BigModel（免费模型）",
		defaultBaseUrl: "https://open.bigmodel.cn/api/paas/v4",
		apiKeyPlaceholder: "智谱 API Key（形如 xxxxx.xxxxx）",
		docsUrl: "https://docs.bigmodel.cn/api-reference/模型-api/视频生成异步",
		models: [
			{
				key: "zhipu/cogvideox-flash",
				providerId: "zhipu",
				providerModelId: "cogvideox-flash",
				name: "CogVideoX-Flash · 文生视频（免费）",
				description: "智谱官方免费视频模型（0 元/次）；文生视频，5/10 秒，720p/1080p，16:9 或 9:16。",
				modes: ["text"],
				acceptsFirstFrame: false,
				acceptsLastFrame: false,
				promptRequired: true,
				promptMaxChars: 512,
				maxFrameBytes: 5 * 1024 * 1024,
				aspectRatios: ["16:9", "9:16"],
				defaultAspectRatio: "16:9",
				resolutions: ["1080p", "720p"],
				defaultResolution: "1080p",
				durationValues: [5, 10],
				defaultDurationSeconds: 5,
				supportsAudioToggle: false,
				defaultGenerateAudio: false,
				notes: [
					"智谱官方定价标注为免费模型；高峰期限流或排队属正常现象。",
					"提示词上限 512 字符。",
					"720p = 1280×720 / 720×1280；1080p = 1920×1080 / 1080×1920。",
				],
			},
			{
				key: "zhipu/cogvideox-flash/image-to-video",
				providerId: "zhipu",
				providerModelId: "cogvideox-flash",
				name: "CogVideoX-Flash · 图生视频（免费）",
				description: "以首帧图片驱动生成视频，5/10 秒；仅支持首帧，不支持尾帧。",
				modes: ["image"],
				acceptsFirstFrame: true,
				acceptsLastFrame: false,
				promptRequired: false,
				promptMaxChars: 512,
				maxFrameBytes: 5 * 1024 * 1024,
				allowedFrameMimeTypes: ["image/png", "image/jpeg"],
				aspectRatios: [],
				resolutions: [],
				durationValues: [5, 10],
				defaultDurationSeconds: 5,
				supportsAudioToggle: false,
				defaultGenerateAudio: false,
				notes: [
					"仅支持首帧图片；不支持尾帧，首尾帧视频请换用其他模型。",
					"智谱免费模型未确认支持首尾帧（官方文档的首尾帧说明仅列在付费 CogVideoX-3 下）。",
					"画幅由首帧图片比例决定，API 不接受比例与分辨率参数。",
					"首帧图片：PNG / JPG，不超过 5MB，以 Base64 随请求提交。",
				],
			},
		],
	},
	{
		id: "minimax",
		name: "MiniMax 开放平台",
		defaultBaseUrl: "https://api.minimax.io",
		apiKeyPlaceholder: "MiniMax API Key（Bearer）",
		docsUrl: "https://platform.minimax.io/docs/api-reference/video-generation-fl2v",
		models: [
			{
				key: "minimax/MiniMax-Hailuo-02",
				providerId: "minimax",
				providerModelId: "MiniMax-Hailuo-02",
				name: "MiniMax Hailuo 02",
				description: "支持文生视频、图生视频、首尾帧生视频；768P 可选 6/10 秒，1080P 仅 6 秒。",
				modes: ["text", "image", "first_last"],
				acceptsFirstFrame: true,
				acceptsLastFrame: true,
				promptRequired: false,
				promptMaxChars: 2000,
				maxFrameBytes: 20 * 1024 * 1024,
				aspectRatios: [],
				resolutions: ["768P", "1080P"],
				defaultResolution: "768P",
				durationValues: [6, 10],
				supportsAudioToggle: false,
				defaultGenerateAudio: false,
				notes: [
					"画幅比例由首帧图片或模型决定，API 不提供比例参数。",
					"1080P 仅支持 6 秒；768P 支持 6 秒或 10 秒。",
					"图片要求：JPG/PNG/WebP，小于 20MB，短边大于 300px，宽高比 2:5–5:2。",
				],
			},
		],
	},
	{
		id: "fal",
		name: "fal.ai",
		defaultBaseUrl: "https://queue.fal.run",
		apiKeyPlaceholder: "fal.ai API Key（Authorization: Key …）",
		docsUrl: "https://docs.fal.ai/model-apis/model-endpoints/queue",
		models: [
			{
				key: "fal/kling/v4.5-preview/text-to-video",
				providerId: "fal",
				providerModelId: "kling/v4.5-preview/text-to-video",
				name: "Kling 4.5 Preview · 文生视频",
				description: "Kling 4.5 Preview 文生视频，3–45 秒，480p/1080p，可选画幅比例。",
				modes: ["text"],
				acceptsFirstFrame: false,
				acceptsLastFrame: false,
				promptRequired: true,
				promptMaxChars: 52000,
				maxFrameBytes: 20 * 1024 * 1024,
				aspectRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "auto"],
				defaultAspectRatio: "16:9",
				resolutions: ["1080p", "480p"],
				defaultResolution: "1080p",
				durationRange: { min: 3, max: 45, default: 10 },
				supportsAudioToggle: false,
				defaultGenerateAudio: false,
				notes: ["480p 为 Draft Mode 草稿，适合低成本预览。", "时长 3–45 秒，默认 10 秒。"],
			},
			{
				key: "fal/kling/v4.5-preview/image-to-video",
				providerId: "fal",
				providerModelId: "kling/v4.5-preview/image-to-video",
				name: "Kling 4.5 Preview · 图生视频",
				description: "首帧驱动，可选尾帧；3–45 秒，480p/1080p。",
				modes: ["image", "first_last"],
				acceptsFirstFrame: true,
				acceptsLastFrame: true,
				promptRequired: false,
				promptRequiredWithLastFrame: true,
				promptMaxChars: 8000,
				maxFrameBytes: 30 * 1024 * 1024,
				aspectRatios: [],
				resolutions: ["1080p", "480p"],
				defaultResolution: "1080p",
				durationRange: { min: 3, max: 45, default: 10 },
				supportsAudioToggle: false,
				defaultGenerateAudio: false,
				notes: [
					"画幅由首帧图片决定（宽高比需在 2:5–5:2 之间）。",
					"使用尾帧时必须填写提示词；提示词中可用 @image_1 指代首帧、@image_2 指代尾帧。",
					"首/尾帧图片至少 300px，单张不超过 30MB。",
				],
			},
			{
				key: "fal/fal-ai/kling-video/v3/pro/image-to-video",
				providerId: "fal",
				providerModelId: "fal-ai/kling-video/v3/pro/image-to-video",
				name: "Kling V3 Pro · 图生视频",
				description: "首帧驱动，可选尾帧；3–15 秒，可开关原生音频。",
				modes: ["image", "first_last"],
				acceptsFirstFrame: true,
				acceptsLastFrame: true,
				promptRequired: true,
				promptMaxChars: 2500,
				maxFrameBytes: 20 * 1024 * 1024,
				aspectRatios: [],
				resolutions: [],
				durationValues: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
				defaultDurationSeconds: 5,
				supportsAudioToggle: true,
				defaultGenerateAudio: true,
				notes: [
					"需提供提示词；可开关原生音频（默认开启）。",
					"画幅由首帧决定，API 不提供比例与分辨率参数。",
					"首帧图片至少 300×300 px，宽高比 0.4–2.5。",
				],
			},
		],
	},
];

export function listModels(): readonly VideoModelSpec[] {
	return PROVIDERS.flatMap((provider) => provider.models);
}

export function getProvider(providerId: string): ProviderSpec | undefined {
	return PROVIDERS.find((provider) => provider.id === providerId);
}

export function getModel(modelKey: string): VideoModelSpec | undefined {
	return listModels().find((model) => model.key === modelKey);
}

export function modelsForMode(mode: GenerationMode): readonly VideoModelSpec[] {
	return listModels().filter((model) => model.modes.includes(mode));
}

export function modelDefaultDuration(model: VideoModelSpec): number {
	if (model.durationValues && model.durationValues.length > 0) {
		return model.defaultDurationSeconds ?? model.durationValues[0];
	}
	if (model.durationRange) return model.durationRange.default;
	return 6;
}

export function modelDefaultGroupedParams(model: VideoModelSpec): {
	aspectRatio?: string;
	resolution?: string;
	durationSeconds: number;
	generateAudio: boolean;
} {
	return {
		aspectRatio: model.aspectRatios.length > 0 ? model.defaultAspectRatio ?? model.aspectRatios[0] : undefined,
		resolution: model.resolutions.length > 0 ? model.defaultResolution ?? model.resolutions[0] : undefined,
		durationSeconds: modelDefaultDuration(model),
		generateAudio: model.defaultGenerateAudio,
	};
}

export function modeLabel(mode: GenerationMode): string {
	if (mode === "text") return "文生视频";
	if (mode === "image") return "图生视频";
	return "首尾帧视频";
}
