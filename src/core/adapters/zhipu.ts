import type { VideoModelSpec } from "../models";
import { ProviderError } from "../types";
import type { NormalizedRequest } from "../validation";
import type { DownloadResult, PollResult, ProviderAdapter, ProviderContext, SubmitResult, TaskHandle, TestResult } from "./types";
import { requireApiKey, toDataUrl } from "./types";
import { asRecord, asString, ensureNotAborted, joinUrl, parseJson, requestOrThrow } from "./util";

const PROVIDER_NAME = "智谱 BigModel";

/** 智谱视频接口 size 枚举由「画幅 + 分辨率」共同决定。 */
const SIZE_BY_ASPECT: Readonly<Record<string, Readonly<Record<string, string>>>> = {
	"16:9": { "720p": "1280x720", "1080p": "1920x1080" },
	"9:16": { "720p": "720x1280", "1080p": "1080x1920" },
};

export function zhipuSizeFor(aspectRatio: string | undefined, resolution: string | undefined): string | undefined {
	if (!aspectRatio || !resolution) return undefined;
	return SIZE_BY_ASPECT[aspectRatio]?.[resolution];
}

/** 智谱 image_url 接受 URL 或 Base64 字符串：去掉 data URL 前缀后提交纯 Base64。 */
export function toRawBase64(dataUrl: string): string {
	const index = dataUrl.indexOf(",");
	return index >= 0 ? dataUrl.slice(index + 1) : dataUrl;
}

/** 构建智谱 POST /videos/generations 请求体（纯函数，便于单测）。 */
export function buildZhipuCreateBody(model: VideoModelSpec, request: NormalizedRequest): Record<string, unknown> {
	const body: Record<string, unknown> = {
		model: model.providerModelId,
		duration: request.durationSeconds,
	};
	if (request.prompt) body.prompt = request.prompt;
	if (request.firstFrame) body.image_url = toRawBase64(toDataUrl(request.firstFrame));
	// 图生视频的画幅由首帧图片决定，不传 size；仅文生视频按比例+分辨率映射。
	if (request.mode === "text") {
		const size = zhipuSizeFor(request.aspectRatio, request.resolution);
		if (size) body.size = size;
	}
	return body;
}

function authHeaders(ctx: ProviderContext): Record<string, string> {
	return { Authorization: `Bearer ${requireApiKey(ctx, PROVIDER_NAME)}` };
}

function errorFromBody(body: Record<string, unknown> | null): { code?: string; message?: string } {
	if (!body) return {};
	const nested = asRecord(body.error);
	const codeRaw = nested ? nested.code : body.code;
	const code = typeof codeRaw === "string" ? codeRaw : typeof codeRaw === "number" ? String(codeRaw) : undefined;
	const message = (nested ? asString(nested.message) : undefined) ?? asString(body.message) ?? asString(body.msg);
	return { code, message };
}

function looksLikeAuthError(code: string | undefined, message: string | undefined): boolean {
	if (code && ["1000", "1001", "1002", "1003", "1004", "401"].includes(code)) return true;
	return !!message && /(令牌|token|api\s*key|鉴权|认证|unauthor|invalid.*key|验证失败)/i.test(message);
}

export const zhipuAdapter: ProviderAdapter = {
	id: "zhipu",
	pollIntervalMs: 8000,
	maxWaitMs: 20 * 60 * 1000,

	async testConnection(ctx: ProviderContext): Promise<TestResult> {
		const apiKey = ctx.apiKey.trim();
		if (!apiKey) return { ok: false, message: "尚未填写 API Key。" };
		try {
			// 用不存在的任务 ID 探测：不创建生成任务、不产生费用。
			const url = joinUrl(ctx.baseUrl, "/async-result/jxg-connection-probe");
			const response = await ctx.http.send({
				url,
				method: "GET",
				headers: authHeaders(ctx),
				timeoutMs: 20_000,
			});
			if (response.status === 401 || response.status === 403) {
				return { ok: false, message: `鉴权失败（HTTP ${response.status}）：API Key 无效或已过期。` };
			}
			const body = parseJson(response.text);
			const { code, message } = errorFromBody(body);
			if (looksLikeAuthError(code, message)) {
				return { ok: false, message: `鉴权失败：${message ?? "API Key 无效"}${code ? `（错误码 ${code}）` : ""}。` };
			}
			if (response.status >= 500) {
				return { ok: false, message: `服务暂时不可用（HTTP ${response.status}），请稍后重试。` };
			}
			// 200（任务不存在返回空/占位）或 4xx 业务错误（如任务不存在）均说明鉴权已通过。
			if (response.status >= 400) {
				return { ok: true, message: `连接成功：API Key 已通过鉴权（探测请求返回 HTTP ${response.status}${message ? `：${message}` : ""}，未创建生成任务）。` };
			}
			return { ok: true, message: "连接成功：API Key 已通过鉴权（未创建生成任务）。" };
		} catch (error) {
			return { ok: false, message: `连接失败：${error instanceof Error ? error.message : String(error)}` };
		}
	},

	async submit(ctx: ProviderContext, model: VideoModelSpec, request: NormalizedRequest): Promise<SubmitResult> {
		ensureNotAborted(ctx.signal);
		const body = buildZhipuCreateBody(model, request);
		const response = await requestOrThrow(ctx.http, "创建智谱视频任务", {
			url: joinUrl(ctx.baseUrl, "/videos/generations"),
			method: "POST",
			headers: { ...authHeaders(ctx), "Content-Type": "application/json" },
			body: JSON.stringify(body),
			timeoutMs: 60_000,
			signal: ctx.signal,
		});
		const parsed = parseJson(response.text);
		const { code, message } = errorFromBody(parsed);
		if (code || (parsed && typeof parsed.id !== "string")) {
			throw new ProviderError(
				`智谱拒绝了任务：${message ?? "响应中缺少任务 id"}${code ? `（错误码 ${code}）` : ""}`,
				response.status,
				code,
			);
		}
		const taskId = asString(parsed?.id);
		if (!taskId) throw new ProviderError("智谱响应中缺少任务 id，无法继续查询任务。", response.status);
		ctx.log(`智谱任务已创建：id=${taskId}`);
		return { taskId };
	},

	async poll(ctx: ProviderContext, _model: VideoModelSpec, task: TaskHandle): Promise<PollResult> {
		ensureNotAborted(ctx.signal);
		const response = await requestOrThrow(ctx.http, "查询智谱任务状态", {
			url: joinUrl(ctx.baseUrl, `/async-result/${encodeURIComponent(task.taskId)}`),
			method: "GET",
			headers: authHeaders(ctx),
			timeoutMs: 30_000,
			signal: ctx.signal,
		});
		const parsed = parseJson(response.text) ?? {};
		const status = asString(parsed.task_status)?.toUpperCase();
		switch (status) {
			case "PROCESSING":
			case "QUEUE":
			case "QUEUED":
				return { status: "processing" };
			case "SUCCESS": {
				const results = Array.isArray(parsed.video_result) ? parsed.video_result : [];
				const first = asRecord(results[0]);
				const url = first ? asString(first.url) : undefined;
				if (!url || !/^https?:\/\//i.test(url)) {
					return { status: "failed", message: "智谱任务成功但未返回视频地址（video_result[0].url）。" };
				}
				return { status: "succeeded", outputUrl: url };
			}
			case "FAIL": {
				const { message } = errorFromBody(parsed);
				return { status: "failed", message: message ?? "智谱任务生成失败。" };
			}
			default: {
				const { message } = errorFromBody(parsed);
				throw new ProviderError(`查询智谱任务状态失败：未知任务状态（${message ?? "无详情"}）。`);
			}
		}
	},

	async download(ctx: ProviderContext, _model: VideoModelSpec, task: TaskHandle): Promise<DownloadResult> {
		ensureNotAborted(ctx.signal);
		if (!task.outputUrl || !/^https?:\/\//i.test(task.outputUrl)) {
			throw new ProviderError("智谱任务缺少视频地址，无法下载。");
		}
		ctx.log("正在从智谱下载生成的视频…");
		let videoResponse = await ctx.http.send({
			url: task.outputUrl,
			method: "GET",
			timeoutMs: 300_000,
			signal: ctx.signal,
		});
		if (videoResponse.status === 401 || videoResponse.status === 403) {
			videoResponse = await ctx.http.send({
				url: task.outputUrl,
				method: "GET",
				headers: authHeaders(ctx),
				timeoutMs: 300_000,
				signal: ctx.signal,
			});
		}
		if (videoResponse.status < 200 || videoResponse.status >= 300) {
			throw new ProviderError(`下载智谱视频失败（HTTP ${videoResponse.status}）。`, videoResponse.status);
		}
		if (videoResponse.bytes.byteLength === 0) {
			throw new ProviderError("下载到的视频内容为空。");
		}
		const contentType = Object.entries(videoResponse.headers)
			.find(([key]) => key.toLowerCase() === "content-type")?.[1]
			?.split(";")[0]
			?.trim();
		const mimeType = contentType && contentType.startsWith("video/") ? contentType : "video/mp4";
		return { bytes: videoResponse.bytes, mimeType };
	},
};
