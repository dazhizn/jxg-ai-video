import type { VideoModelSpec } from "../models";
import { ProviderError, type FrameImageInput } from "../types";
import type { NormalizedRequest } from "../validation";
import type { DownloadResult, PollResult, ProviderAdapter, ProviderContext, SubmitResult, TaskHandle, TestResult } from "./types";
import { requireApiKey } from "./types";
import { asRecord, asString, ensureNotAborted, extractServerMessage, joinUrl, parseJson, requestOrThrow } from "./util";

const PROVIDER_NAME = "fal.ai";
const FAL_REST_BASE = "https://rest.fal.ai";

function falAuthHeaders(ctx: ProviderContext): Record<string, string> {
	return { Authorization: `Key ${requireApiKey(ctx, PROVIDER_NAME)}` };
}

/** 仅根据模型能力构造模型输入（不含上传环节），导出用于单测。 */
export function buildFalInput(
	model: VideoModelSpec,
	request: NormalizedRequest,
	imageUrls?: { first?: string; last?: string },
): Record<string, unknown> {
	const isTextToVideo = model.modes.length === 1 && model.modes[0] === "text";
	if (isTextToVideo) {
		const input: Record<string, unknown> = {
			prompt: request.prompt,
			duration: request.durationSeconds,
		};
		if (request.resolution) input.resolution = request.resolution;
		if (request.aspectRatio) input.aspect_ratio = request.aspectRatio;
		return input;
	}

	const input: Record<string, unknown> = {};
	if (request.prompt) input.prompt = request.prompt;
	if (imageUrls?.first) input.start_image_url = imageUrls.first;
	if (imageUrls?.last) input.end_image_url = imageUrls.last;
	if (model.key === "fal/fal-ai/kling-video/v3/pro/image-to-video") {
		// 该模型 duration 为字符串枚举，且支持音频开关
		input.duration = String(request.durationSeconds);
		if (model.supportsAudioToggle) input.generate_audio = request.generateAudio;
		return input;
	}
	// kling v4.5 preview image-to-video
	input.duration = request.durationSeconds;
	if (request.resolution) input.resolution = request.resolution;
	return input;
}

function sanitizeFileName(name: string, mimeType: string): string {
	const cleaned = name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80);
	if (cleaned) return cleaned;
	const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
	return `frame-${Date.now()}.${ext}`;
}

async function uploadFrameToFal(ctx: ProviderContext, frame: FrameImageInput, role: string): Promise<string> {
	const headers = falAuthHeaders(ctx);
	const initiate = await requestOrThrow(ctx.http, `上传${role === "first_frame" ? "首" : "尾"}帧图片到 fal CDN`, {
		url: `${FAL_REST_BASE}/storage/upload/initiate?storage_type=fal-cdn-v3`,
		method: "POST",
		headers: { ...headers, "Content-Type": "application/json" },
		body: JSON.stringify({
			content_type: frame.mimeType,
			file_name: sanitizeFileName(frame.name, frame.mimeType),
		}),
		timeoutMs: 60_000,
		signal: ctx.signal,
	});
	const parsed = parseJson(initiate.text) ?? {};
	const uploadUrl = asString(parsed.upload_url);
	const fileUrl = asString(parsed.file_url);
	if (!uploadUrl || !fileUrl) {
		throw new ProviderError(`fal CDN 未返回上传地址：${extractServerMessage(initiate) ?? "响应缺少 upload_url / file_url"}`);
	}
	const put = await ctx.http.send({
		url: uploadUrl,
		method: "PUT",
		headers: { "Content-Type": frame.mimeType },
		body: frame.bytes,
		timeoutMs: 120_000,
		signal: ctx.signal,
	});
	if (put.status < 200 || put.status >= 300) {
		throw new ProviderError(`上传图片到 fal CDN 失败（HTTP ${put.status}）。`, put.status);
	}
	ctx.log(`fal CDN 已上传${role === "first_frame" ? "首帧" : "尾帧"}图片。`);
	return fileUrl;
}

export const falAdapter: ProviderAdapter = {
	id: "fal",
	pollIntervalMs: 5000,
	maxWaitMs: 15 * 60 * 1000,

	async testConnection(ctx: ProviderContext): Promise<TestResult> {
		const apiKey = ctx.apiKey.trim();
		if (!apiKey) return { ok: false, message: "尚未填写 API Key。" };
		try {
			// 仅申请上传目标，不 PUT 文件、不创建生成任务，不产生生成费用
			const response = await ctx.http.send({
				url: `${FAL_REST_BASE}/storage/upload/initiate?storage_type=fal-cdn-v3`,
				method: "POST",
				headers: { ...falAuthHeaders(ctx), "Content-Type": "application/json" },
				body: JSON.stringify({ content_type: "image/png", file_name: `jxg-connection-test-${Date.now()}.png` }),
				timeoutMs: 20_000,
			});
			if (response.status === 401 || response.status === 403) {
				return { ok: false, message: `鉴权失败（HTTP ${response.status}）：FAL_KEY 无效或无权限。` };
			}
			if (response.status < 200 || response.status >= 300) {
				return { ok: false, message: `服务返回 HTTP ${response.status}：${extractServerMessage(response) ?? "请检查服务地址"}` };
			}
			const parsed = parseJson(response.text) ?? {};
			if (!asString(parsed.upload_url) || !asString(parsed.file_url)) {
				return { ok: false, message: "服务响应缺少 upload_url / file_url，无法确认为 fal 存储接口。" };
			}
			return { ok: true, message: "连接成功：FAL_KEY 已通过鉴权（未上传文件、未创建生成任务）。" };
		} catch (error) {
			return { ok: false, message: `连接失败：${error instanceof Error ? error.message : String(error)}` };
		}
	},

	async submit(ctx: ProviderContext, model: VideoModelSpec, request: NormalizedRequest): Promise<SubmitResult> {
		ensureNotAborted(ctx.signal);
		let imageUrls: { first?: string; last?: string } | undefined;
		if (model.acceptsFirstFrame) {
			imageUrls = {};
			if (request.firstFrame) imageUrls.first = await uploadFrameToFal(ctx, request.firstFrame, "first_frame");
			if (request.lastFrame) imageUrls.last = await uploadFrameToFal(ctx, request.lastFrame, "last_frame");
		}
		const input = buildFalInput(model, request, imageUrls);
		ensureNotAborted(ctx.signal);
		const response = await requestOrThrow(ctx.http, "提交 fal 视频任务", {
			url: joinUrl(ctx.baseUrl, `/${model.providerModelId}`),
			method: "POST",
			headers: { ...falAuthHeaders(ctx), "Content-Type": "application/json" },
			body: JSON.stringify({ input }),
			timeoutMs: 60_000,
			signal: ctx.signal,
		});
		const parsed = parseJson(response.text) ?? {};
		const requestId = asString(parsed.request_id);
		const pollUrl = asString(parsed.status_url);
		const responseUrl = asString(parsed.response_url);
		if (!requestId || !pollUrl || !responseUrl) {
			throw new ProviderError("fal 队列响应缺少 request_id / status_url / response_url。", response.status);
		}
		ctx.log(`fal 任务已提交：request_id=${requestId}`);
		return { taskId: requestId, pollUrl, responseUrl };
	},

	async poll(ctx: ProviderContext, _model: VideoModelSpec, task: TaskHandle): Promise<PollResult> {
		ensureNotAborted(ctx.signal);
		if (!task.pollUrl || !task.responseUrl) throw new ProviderError("fal 任务缺少轮询地址。");
		const statusResponse = await requestOrThrow(ctx.http, "查询 fal 任务状态", {
			url: task.pollUrl,
			method: "GET",
			headers: falAuthHeaders(ctx),
			timeoutMs: 30_000,
			signal: ctx.signal,
		});
		const statusBody = parseJson(statusResponse.text) ?? {};
		const status = asString(statusBody.status);
		if (status === "IN_QUEUE") return { status: "queued" };
		if (status === "IN_PROGRESS") return { status: "processing" };
		if (status !== "COMPLETED") {
			throw new ProviderError(`fal 返回未知任务状态：${status ?? "空"}`);
		}
		const failure = asString(statusBody.error);
		if (failure) return { status: "failed", message: failure };

		ensureNotAborted(ctx.signal);
		const resultResponse = await ctx.http.send({
			url: task.responseUrl,
			method: "GET",
			headers: falAuthHeaders(ctx),
			timeoutMs: 60_000,
			signal: ctx.signal,
		});
		if (resultResponse.status < 200 || resultResponse.status >= 300) {
			return {
				status: "failed",
				message: extractServerMessage(resultResponse) ?? `获取 fal 结果失败（HTTP ${resultResponse.status}）。`,
			};
		}
		const result = parseJson(resultResponse.text) ?? {};
		const video = asRecord(result.video);
		const videoUrl = video ? asString(video.url) : undefined;
		if (!videoUrl) {
			const message = asString(result.error) ?? asString(result.detail) ?? "fal 结果中缺少 video.url。";
			return { status: "failed", message };
		}
		return { status: "succeeded", outputUrl: videoUrl };
	},

	async download(ctx: ProviderContext, _model: VideoModelSpec, task: TaskHandle): Promise<DownloadResult> {
		ensureNotAborted(ctx.signal);
		if (!task.outputUrl) throw new ProviderError("fal 任务缺少视频下载地址。");
		ctx.log("正在从 fal CDN 下载生成的视频…");
		const response = await ctx.http.send({
			url: task.outputUrl,
			method: "GET",
			timeoutMs: 300_000,
			signal: ctx.signal,
		});
		if (response.status < 200 || response.status >= 300) {
			throw new ProviderError(`下载 fal 视频失败（HTTP ${response.status}）。`, response.status);
		}
		if (response.bytes.byteLength === 0) throw new ProviderError("下载到的视频内容为空。");
		const contentType = Object.entries(response.headers)
			.find(([key]) => key.toLowerCase() === "content-type")?.[1]
			?.split(";")[0]
			?.trim();
		const mimeType = contentType && contentType.startsWith("video/") ? contentType : "video/mp4";
		return { bytes: response.bytes, mimeType };
	},
};
