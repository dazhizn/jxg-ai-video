import { normalizeResultRecords, type GenerationResultRecord } from "./results";

export interface ProviderSettings {
	apiKey: string;
	baseUrl: string;
}

export interface ModelDefaults {
	aspectRatio?: string;
	resolution?: string;
	durationSeconds?: number;
	generateAudio?: boolean;
}

export type LogLevel = "info" | "warn" | "error";

export interface LogEntry {
	time: string;
	level: LogLevel;
	message: string;
}

export interface JxgVideoSettings {
	/** 新打开面板或设置默认模型时使用 */
	defaultModelKey: string;
	/** 上次使用的模型 */
	activeModelKey: string;
	providers: Record<string, ProviderSettings>;
	saveFolder: string;
	modelDefaults: Record<string, ModelDefaults>;
	/** 最近生成的视频结果（新 → 旧），用于结果列表跨会话展示 */
	results: GenerationResultRecord[];
	logs: LogEntry[];
}

export const MAX_LOGS = 200;

export const DEFAULT_SETTINGS: JxgVideoSettings = {
	defaultModelKey: "minimax/MiniMax-Hailuo-02",
	activeModelKey: "minimax/MiniMax-Hailuo-02",
	providers: {
		zhipu: { apiKey: "", baseUrl: "https://open.bigmodel.cn/api/paas/v4" },
		minimax: { apiKey: "", baseUrl: "https://api.minimax.io" },
		fal: { apiKey: "", baseUrl: "https://queue.fal.run" },
	},
	saveFolder: "JXG-AI-Video",
	modelDefaults: {},
	results: [],
	logs: [],
};

function asString(value: unknown, fallback: string): string {
	return typeof value === "string" ? value : fallback;
}

function cloneDefaults(value: unknown): ModelDefaults {
	if (!value || typeof value !== "object" || Array.isArray(value)) return {};
	const raw = value as Record<string, unknown>;
	const result: ModelDefaults = {};
	if (typeof raw.aspectRatio === "string") result.aspectRatio = raw.aspectRatio;
	if (typeof raw.resolution === "string") result.resolution = raw.resolution;
	if (typeof raw.durationSeconds === "number" && Number.isFinite(raw.durationSeconds)) {
		result.durationSeconds = Math.round(raw.durationSeconds);
	}
	if (typeof raw.generateAudio === "boolean") result.generateAudio = raw.generateAudio;
	return result;
}

/** 将磁盘上的未知数据合并为合法设置，保留缺失字段默认值。 */
export function normalizeSettings(raw: unknown): JxgVideoSettings {
	const input = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
	const providersRaw = (input.providers && typeof input.providers === "object" && !Array.isArray(input.providers)
		? input.providers
		: {}) as Record<string, unknown>;

	const providers: Record<string, ProviderSettings> = {};
	for (const [id, fallback] of Object.entries(DEFAULT_SETTINGS.providers)) {
		const entry = (providersRaw[id] && typeof providersRaw[id] === "object" && !Array.isArray(providersRaw[id])
			? providersRaw[id]
			: {}) as Record<string, unknown>;
		providers[id] = {
			apiKey: asString(entry.apiKey, fallback.apiKey),
			baseUrl: asString(entry.baseUrl, fallback.baseUrl).trim() || fallback.baseUrl,
		};
	}

	const modelDefaults: Record<string, ModelDefaults> = {};
	if (input.modelDefaults && typeof input.modelDefaults === "object" && !Array.isArray(input.modelDefaults)) {
		for (const [key, value] of Object.entries(input.modelDefaults as Record<string, unknown>)) {
			modelDefaults[key] = cloneDefaults(value);
		}
	}

	const logs: LogEntry[] = [];
	if (Array.isArray(input.logs)) {
		for (const rawEntry of input.logs.slice(-MAX_LOGS)) {
			if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) continue;
			const entry = rawEntry as Record<string, unknown>;
			const level = entry.level === "warn" || entry.level === "error" ? entry.level : "info";
			if (typeof entry.time === "string" && typeof entry.message === "string") {
				logs.push({ time: entry.time, level, message: entry.message });
			}
		}
	}

	return {
		defaultModelKey: asString(input.defaultModelKey, DEFAULT_SETTINGS.defaultModelKey),
		activeModelKey: asString(input.activeModelKey, DEFAULT_SETTINGS.activeModelKey),
		providers,
		saveFolder: normalizeFolderPath(asString(input.saveFolder, DEFAULT_SETTINGS.saveFolder)) || DEFAULT_SETTINGS.saveFolder,
		modelDefaults,
		results: normalizeResultRecords(input.results),
		logs,
	};
}

export function normalizeFolderPath(folder: string): string {
	return folder
		.trim()
		.replace(/\\/g, "/")
		.replace(/^\/+|\/+$/g, "")
		.replace(/\/{2,}/g, "/");
}
