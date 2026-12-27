import type { GenerationMode } from "./types";

/** 一条已生成的视频结果（持久化到插件 data.json，供结果列表跨会话展示）。 */
export interface GenerationResultRecord {
	path: string;
	/** 毫秒时间戳 */
	createdAt: number;
	mimeType?: string;
	mode?: GenerationMode;
	modelName?: string;
	providerName?: string;
	prompt?: string;
}

/** 结果列表中的展示项（附带运行时解析出的文件名与本地资源地址）。 */
export interface ResultItem extends GenerationResultRecord {
	name: string;
	url: string;
}

/** 保存目录中被扫描到的视频文件（尚无持久化记录时用于生成基础条目）。 */
export interface ScannedVideoFile {
	path: string;
	name: string;
	ext: string;
	ctime?: number;
	mtime?: number;
}

export const MAX_RESULTS = 12;

export const RESULT_FILE_PATTERN = /^jxg-video-.*\.(mp4|webm|mov)$/i;

const RESULT_NAME_RE = /^jxg-video-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-[a-z0-9]+)?\.(?:mp4|webm|mov)$/i;

export const VIDEO_MIME_BY_EXT: Readonly<Record<string, string>> = {
	mp4: "video/mp4",
	webm: "video/webm",
	mov: "video/quicktime",
};

function asTrimmed(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : undefined;
}

function asMode(value: unknown): GenerationMode | undefined {
	return value === "text" || value === "image" || value === "first_last" ? value : undefined;
}

function sortAndCap(records: GenerationResultRecord[], max: number): GenerationResultRecord[] {
	const sorted = [...records].sort((a, b) => b.createdAt - a.createdAt);
	const seen = new Set<string>();
	const unique: GenerationResultRecord[] = [];
	for (const record of sorted) {
		if (seen.has(record.path)) continue;
		seen.add(record.path);
		unique.push(record);
	}
	return unique.slice(0, Math.max(1, max));
}

/** 清洗磁盘上的历史记录：丢弃非法条目、去重、按时间倒序并截断。 */
export function normalizeResultRecords(raw: unknown, max = MAX_RESULTS): GenerationResultRecord[] {
	if (!Array.isArray(raw)) return [];
	const records: GenerationResultRecord[] = [];
	for (const entry of raw) {
		if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
		const input = entry as Record<string, unknown>;
		const rawPath = asTrimmed(input.path);
		if (!rawPath) continue;
		const path = rawPath.replace(/\\/g, "/").replace(/^\/+/, "");
		if (!path) continue;
		const createdAt = typeof input.createdAt === "number" && Number.isFinite(input.createdAt) && input.createdAt > 0
			? input.createdAt
			: 0;
		const record: GenerationResultRecord = { path, createdAt };
		const mimeType = asTrimmed(input.mimeType);
		if (mimeType) record.mimeType = mimeType;
		const mode = asMode(input.mode);
		if (mode) record.mode = mode;
		const modelName = asTrimmed(input.modelName);
		if (modelName) record.modelName = modelName;
		const providerName = asTrimmed(input.providerName);
		if (providerName) record.providerName = providerName;
		const prompt = asTrimmed(input.prompt);
		if (prompt) record.prompt = prompt;
		records.push(record);
	}
	return sortAndCap(records, max);
}

/** 新增或更新一条结果记录（同路径覆盖），返回新数组，不修改入参。 */
export function addResultRecord(
	records: readonly GenerationResultRecord[],
	record: GenerationResultRecord,
	max = MAX_RESULTS,
): GenerationResultRecord[] {
	return sortAndCap([record, ...records.filter((item) => item.path !== record.path)], max);
}

/** 移除指定路径的结果记录，返回新数组，不修改入参。 */
export function removeResultRecord(
	records: readonly GenerationResultRecord[],
	path: string,
): GenerationResultRecord[] {
	return records.filter((item) => item.path !== path);
}

/**
 * 合并「已存在的持久化记录」与「保存目录中扫描到的视频文件」：
 * 持久化记录优先（保留模型、提示词等元数据），扫描到的未知文件按文件名时间或文件时间补充；
 * 已不存在的持久化记录由调用方提前过滤。结果按时间倒序并截断。
 */
export function mergeResultRecords(
	stored: readonly GenerationResultRecord[],
	scanned: readonly ScannedVideoFile[],
	max = MAX_RESULTS,
): GenerationResultRecord[] {
	const byPath = new Map<string, GenerationResultRecord>();
	for (const record of stored) {
		if (!byPath.has(record.path)) byPath.set(record.path, record);
	}
	for (const file of scanned) {
		if (byPath.has(file.path)) continue;
		const createdAt = parseResultTimestamp(file.name) ?? file.ctime ?? file.mtime ?? 0;
		const record: GenerationResultRecord = { path: file.path, createdAt };
		const mimeType = VIDEO_MIME_BY_EXT[file.ext.toLowerCase()];
		if (mimeType) record.mimeType = mimeType;
		byPath.set(file.path, record);
	}
	return sortAndCap([...byPath.values()], max);
}

/** 从插件生成的文件名（jxg-video-YYYYMMDD-HHMMSS-xxxx.ext）解析本地时间戳。 */
export function parseResultTimestamp(name: string): number | undefined {
	const match = RESULT_NAME_RE.exec(name);
	if (!match) return undefined;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const hour = Number(match[4]);
	const minute = Number(match[5]);
	const second = Number(match[6]);
	const date = new Date(year, month - 1, day, hour, minute, second);
	if (
		date.getFullYear() !== year ||
		date.getMonth() !== month - 1 ||
		date.getDate() !== day ||
		date.getHours() !== hour ||
		date.getMinutes() !== minute ||
		date.getSeconds() !== second
	) {
		return undefined;
	}
	return date.getTime();
}

function pad2(value: number): string {
	return String(value).padStart(2, "0");
}

/** 卡片上的短时间：MM-DD HH:mm。 */
export function formatResultTime(timestamp: number): string {
	if (!Number.isFinite(timestamp) || timestamp <= 0) return "未知时间";
	const date = new Date(timestamp);
	return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** 预览弹窗中的完整时间：YYYY-MM-DD HH:mm:ss。 */
export function formatResultDateTime(timestamp: number): string {
	if (!Number.isFinite(timestamp) || timestamp <= 0) return "未知时间";
	const date = new Date(timestamp);
	return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

/** 视频时长：0:05 / 1:05；无效值返回空串（界面隐藏该角标）。 */
export function formatDuration(seconds: number): string {
	if (!Number.isFinite(seconds) || seconds <= 0) return "";
	const total = Math.max(1, Math.round(seconds));
	const minutes = Math.floor(total / 60);
	const rest = total % 60;
	return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export function formatFileSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return "";
	if (bytes < 1024) return `${Math.round(bytes)} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** 缩略图角标用的短模式名。 */
export function modeShortLabel(mode: GenerationMode): string {
	if (mode === "text") return "文生";
	if (mode === "image") return "图生";
	return "首尾帧";
}
