import type { VideoModelSpec } from "../models";
import type { FrameImageInput } from "../types";
import { ValidationError } from "../types";
import type { NormalizedRequest } from "../validation";

export type SubmitResult = {
	taskId: string;
	pollUrl?: string;
	responseUrl?: string;
};

export type TaskHandle = SubmitResult & {
	outputUrl?: string;
	fileId?: string;
};

export type PollStatus = "queued" | "processing" | "succeeded" | "failed";

export type PollResult = {
	status: PollStatus;
	message?: string;
	outputUrl?: string;
	fileId?: string;
};

export type DownloadResult = {
	bytes: ArrayBuffer;
	mimeType: string;
};

export interface ProviderContext {
	apiKey: string;
	baseUrl: string;
	http: import("../http").HttpTransport;
	log: (message: string) => void;
	signal?: AbortSignal;
}

export interface TestResult {
	ok: boolean;
	message: string;
}

export interface ProviderAdapter {
	readonly id: string;
	/** 轮询间隔（毫秒） */
	readonly pollIntervalMs: number;
	/** 单任务最长等待（毫秒） */
	readonly maxWaitMs: number;
	testConnection(ctx: ProviderContext): Promise<TestResult>;
	submit(ctx: ProviderContext, model: VideoModelSpec, request: NormalizedRequest): Promise<SubmitResult>;
	poll(ctx: ProviderContext, model: VideoModelSpec, task: TaskHandle): Promise<PollResult>;
	download(ctx: ProviderContext, model: VideoModelSpec, task: TaskHandle): Promise<DownloadResult>;
}

/** 将图片字节转为 Data URL（MiniMax 首尾帧/图生视频支持）。 */
export function toDataUrl(frame: FrameImageInput): string {
	const bytes = new Uint8Array(frame.bytes);
	let binary = "";
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		const end = Math.min(bytes.length, i + chunk);
		let part = "";
		for (let j = i; j < end; j += 1) part += String.fromCharCode(bytes[j]);
		binary += part;
	}
	return `data:${frame.mimeType};base64,${btoa(binary)}`;
}

export function requireApiKey(ctx: ProviderContext, providerName: string): string {
	const key = ctx.apiKey.trim();
	if (!key) throw new ValidationError(`尚未配置 ${providerName} 的 API Key，请先到设置页填写。`);
	return key;
}

export type FrameUploader = (ctx: ProviderContext, frame: FrameImageInput, role: "first_frame" | "last_frame") => Promise<string>;
