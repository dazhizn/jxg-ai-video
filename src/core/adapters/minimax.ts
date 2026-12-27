import type { VideoModelSpec } from "../models";
import { ProviderError } from "../types";
import type { NormalizedRequest } from "../validation";
import type { DownloadResult, PollResult, ProviderAdapter, ProviderContext, SubmitResult, TaskHandle, TestResult } from "./types";
import { requireApiKey, toDataUrl } from "./types";
import { asNumber, asRecord, asString, ensureNotAborted, joinUrl, parseJson, requestOrThrow } from "./util";

const PROVIDER_NAME = "MiniMax";

function authHeaders(ctx: ProviderContext): Record<string, string> {
	return { Authorization: `Bearer ${requireApiKey(ctx, PROVIDER_NAME)}` };
}

/** 构建 MiniMax /v1/video_generation 请求体（纯函数，便于单测）。 */
export function buildMiniMaxCreateBody(model: VideoModelSpec, request: NormalizedRequest): Record<string, unknown> {
	const body: Record<string, unknown> = {
		model: model.providerModelId,
		duration: request.durationSeconds,
	};
	if (request.prompt) body.prompt = request.prompt;
	if (request.resolution) body.resolution = request.resolution;
	if (request.firstFrame) body.first_frame_image = toDataUrl(request.firstFrame);
	if (request.lastFrame) body.last_frame_image = toDataUrl(request.lastFrame);
	return body;
}

function classifyBaseRespCode(code: number | undefined, message: string | undefined): "ok" | "auth" | "balance" | "unknown" {
	if (code === 0 || code === undefined) return "ok";
	if (code === 1004 || (message && /(auth|api\s*key|token|unauthor|鉴权|认证|验证失败)/i.test(message))) return "auth";
	if (code === 1008 || (message && /(balance|insufficient|余额|欠费)/i.test(message))) return "balance";
	return "unknown";
}

export const minimaxAdapter: ProviderAdapter = {
	id: "minimax",
	pollIntervalMs: 6000,
	maxWaitMs: 15 * 60 * 1000,

	async testConnection(ctx: ProviderContext): Promise<TestResult> {
		const apiKey = ctx.apiKey.trim();
		if (!apiKey) return { ok: false, message: "尚未填写 API Key。" };
		try {
			const url = joinUrl(ctx.baseUrl, "/v1/query/video_generation?task_id=0");
			const response = await ctx.http.send({
				url,
				method: "GET",
				headers: authHeaders(ctx),
				timeoutMs: 20_000,
			});
			if (response.status === 401 || response.status === 403) {
				return { ok: false, message: `鉴权失败（HTTP ${response.status}）：API Key 无效或无权限。` };
			}
			const body = parseJson(response.text);
			const baseResp = body ? asRecord(body.base_resp) : null;
			const code = baseResp ? asNumber(baseResp.status_code) : undefined;
			const msg = baseResp ? asString(baseResp.status_msg) : undefined;
			const kind = classifyBaseRespCode(code, msg);
			if (kind === "auth") return { ok: false, message: `鉴权失败：${msg ?? "API Key 无效"}（错误码 ${code ?? "?"}）。` };
			if (kind === "balance") return { ok: true, message: "API Key 有效，但账户余额不足，生成前请先充值。" };
			if (response.status >= 400) {
				return { ok: false, message: `服务返回 HTTP ${response.status}，请检查服务地址与网络。` };
			}
			return { ok: true, message: "连接成功：API Key 已通过鉴权（探测请求未创建生成任务）。" };
		} catch (error) {
			return { ok: false, message: `连接失败：${error instanceof Error ? error.message : String(error)}` };
		}
	},

	async submit(ctx: ProviderContext, model: VideoModelSpec, request: NormalizedRequest): Promise<SubmitResult> {
		ensureNotAborted(ctx.signal);
		const body = buildMiniMaxCreateBody(model, request);
		const response = await requestOrThrow(ctx.http, "创建 MiniMax 视频任务", {
			url: joinUrl(ctx.baseUrl, "/v1/video_generation"),
			method: "POST",
			headers: { ...authHeaders(ctx), "Content-Type": "application/json" },
			body: JSON.stringify(body),
			timeoutMs: 60_000,
			signal: ctx.signal,
		});
		const parsed = parseJson(response.text) ?? {};
		const baseResp = asRecord(parsed.base_resp);
		const code = baseResp ? asNumber(baseResp.status_code) : undefined;
		const msg = baseResp ? asString(baseResp.status_msg) : undefined;
		if (code !== undefined && code !== 0) {
			throw new ProviderError(`MiniMax 拒绝了任务：${msg ?? "未知错误"}（错误码 ${code}）`, response.status, String(code));
		}
		const taskId = asString(parsed.task_id);
		if (!taskId) throw new ProviderError("MiniMax 响应中缺少 task_id，无法继续查询任务。", response.status);
		ctx.log(`MiniMax 任务已创建：task_id=${taskId}`);
		return { taskId };
	},

	async poll(ctx: ProviderContext, _model: VideoModelSpec, task: TaskHandle): Promise<PollResult> {
		ensureNotAborted(ctx.signal);
		const url = joinUrl(ctx.baseUrl, `/v1/query/video_generation?task_id=${encodeURIComponent(task.taskId)}`);
		const response = await requestOrThrow(ctx.http, "查询 MiniMax 任务状态", {
			url,
			method: "GET",
			headers: authHeaders(ctx),
			timeoutMs: 30_000,
			signal: ctx.signal,
		});
		const parsed = parseJson(response.text) ?? {};
		const status = asString(parsed.status)?.toLowerCase();
		switch (status) {
			case "preparing":
			case "queueing":
				return { status: "queued" };
			case "processing":
				return { status: "processing" };
			case "success": {
				const fileIdRaw = parsed.file_id;
				const fileId = typeof fileIdRaw === "number" ? String(fileIdRaw) : asString(fileIdRaw);
				if (!fileId) return { status: "failed", message: "MiniMax 任务成功但未返回 file_id。" };
				return { status: "succeeded", fileId };
			}
			case "fail": {
				const baseResp = asRecord(parsed.base_resp);
				const message = asString(parsed.error) ?? (baseResp ? asString(baseResp.status_msg) : undefined) ?? "MiniMax 任务生成失败。";
				return { status: "failed", message };
			}
			default: {
				const baseResp = asRecord(parsed.base_resp);
				const message = (baseResp ? asString(baseResp.status_msg) : undefined) ?? "MiniMax 返回了未知任务状态。";
				throw new ProviderError(`查询 MiniMax 任务状态失败：${message}`);
			}
		}
	},

	async download(ctx: ProviderContext, _model: VideoModelSpec, task: TaskHandle): Promise<DownloadResult> {
		ensureNotAborted(ctx.signal);
		if (!task.fileId) throw new ProviderError("MiniMax 任务缺少 file_id，无法获取下载地址。");
		const headers = authHeaders(ctx);
		const retrieveResponse = await requestOrThrow(ctx.http, "获取 MiniMax 视频文件地址", {
			url: joinUrl(ctx.baseUrl, `/v1/files/retrieve?file_id=${encodeURIComponent(task.fileId)}`),
			method: "GET",
			headers,
			timeoutMs: 30_000,
			signal: ctx.signal,
		});
		const parsed = parseJson(retrieveResponse.text) ?? {};
		const file = asRecord(parsed.file);
		const downloadUrl = file ? asString(file.download_url) : undefined;
		if (!downloadUrl || !/^https?:\/\//i.test(downloadUrl)) {
			throw new ProviderError("MiniMax 未返回有效的视频下载地址。");
		}
		ctx.log("正在从 MiniMax 下载生成的视频…");
		let videoResponse = await ctx.http.send({
			url: downloadUrl,
			method: "GET",
			timeoutMs: 300_000,
			signal: ctx.signal,
		});
		if (videoResponse.status === 401 || videoResponse.status === 403) {
			videoResponse = await ctx.http.send({
				url: downloadUrl,
				method: "GET",
				headers,
				timeoutMs: 300_000,
				signal: ctx.signal,
			});
		}
		if (videoResponse.status < 200 || videoResponse.status >= 300) {
			throw new ProviderError(`下载 MiniMax 视频失败（HTTP ${videoResponse.status}）。`, videoResponse.status);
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
