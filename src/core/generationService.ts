import type { HttpTransport } from "./http";
import { sleepWithAbort } from "./http";
import type { LogLevel } from "./settings";
import type { GenerationStatus, SavedVideo } from "./types";
import { ProviderError, errorMessage, isAbortError } from "./types";
import type { TaskHandle } from "./adapters";
import { getAdapter } from "./adapters";
import type { VideoModelSpec } from "./models";
import type { NormalizedRequest } from "./validation";

export interface GenerationDeps {
	http: HttpTransport;
	log: (level: LogLevel, message: string) => void;
	saveVideo: (bytes: ArrayBuffer, mimeType: string) => Promise<SavedVideo>;
	sleep?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
	now?: () => number;
}

export interface RunGenerationOptions {
	model: VideoModelSpec;
	request: NormalizedRequest;
	apiKey: string;
	baseUrl: string;
	signal?: AbortSignal;
	onStatus: (status: GenerationStatus) => void;
}

export interface GenerationOutcome {
	video: SavedVideo;
	taskId: string;
}

/**
 * 统一编排：提交任务 → 轮询状态 → 下载 → 保存到 Vault。
 * 不吞掉错误；取消时抛出 AbortError，由调用方展示“已取消”。
 */
export async function runGeneration(deps: GenerationDeps, options: RunGenerationOptions): Promise<GenerationOutcome> {
	const { model, request } = options;
	const adapter = getAdapter(model.providerId);
	if (!adapter) throw new ProviderError(`未找到服务商适配器：${model.providerId}`);
	const sleep = deps.sleep ?? sleepWithAbort;
	const now = deps.now ?? (() => Date.now());
	const emit = (status: GenerationStatus): void => {
		try {
			options.onStatus(status);
		} catch {
			/* 状态回调异常不影响生成流程 */
		}
	};

	emit({ phase: "submitting", message: `正在提交任务到 ${model.name}…` });
	deps.log("info", `开始生成：模型 ${model.key}，模式 ${request.mode}`);
	const ctx = {
		apiKey: options.apiKey,
		baseUrl: options.baseUrl,
		http: deps.http,
		log: (message: string) => deps.log("info", message),
		signal: options.signal,
	};

	let handle: TaskHandle;
	try {
		handle = await adapter.submit(ctx, model, request);
	} catch (error) {
		if (isAbortError(error)) {
			emit({ phase: "cancelled", message: "已取消" });
		} else {
			deps.log("error", `提交任务失败：${errorMessage(error)}`);
			emit({ phase: "failed", message: errorMessage(error) });
		}
		throw error;
	}
	emit({ phase: "queued", message: "任务已提交，等待服务商处理…", taskId: handle.taskId });

	const deadline = now() + adapter.maxWaitMs;
	let lastPhase: GenerationStatus["phase"] | undefined;
	try {
		for (;;) {
			await sleep(adapter.pollIntervalMs, options.signal);
			if (now() > deadline) {
				throw new ProviderError(
					`等待超时（超过 ${Math.round(adapter.maxWaitMs / 60000)} 分钟）。任务 ID：${handle.taskId}，任务可能仍在上游处理。`,
				);
			}
			const polled = await adapter.poll(ctx, model, handle);
			if (polled.fileId) handle.fileId = polled.fileId;
			if (polled.outputUrl) handle.outputUrl = polled.outputUrl;
			if (polled.status === "failed") {
				throw new ProviderError(polled.message ?? "服务商报告任务失败。");
			}
			if (polled.status === "succeeded") break;
			const phase = polled.status;
			if (phase !== lastPhase) {
				lastPhase = phase;
				emit({
					phase,
					message: phase === "queued" ? "任务排队中…" : "视频生成中…",
					taskId: handle.taskId,
				});
				deps.log("info", `任务状态：${phase === "queued" ? "排队中" : "生成中"}（${handle.taskId}）`);
			}
		}

		emit({ phase: "downloading", message: "生成完成，正在下载视频…", taskId: handle.taskId });
		deps.log("info", `任务成功，开始下载（${handle.taskId}）`);
		const downloaded = await adapter.download(ctx, model, handle);

		emit({ phase: "saving", message: "正在保存到 Vault…", taskId: handle.taskId });
		const video = await deps.saveVideo(downloaded.bytes, downloaded.mimeType);
		emit({ phase: "succeeded", message: `已保存到 Vault：${video.path}`, taskId: handle.taskId });
		deps.log("info", `视频已保存：${video.path}（${formatSize(video.bytes)}）`);
		return { video, taskId: handle.taskId };
	} catch (error) {
		if (isAbortError(error)) {
			emit({ phase: "cancelled", message: `已取消（任务 ID：${handle.taskId}）`, taskId: handle.taskId });
			deps.log("warn", `已取消生成任务（${handle.taskId}）`);
		} else {
			emit({ phase: "failed", message: errorMessage(error), taskId: handle.taskId });
			deps.log("error", `生成失败（${handle.taskId}）：${errorMessage(error)}`);
		}
		throw error;
	}
}

export function formatSize(bytes: number): string {
	if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
	if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${bytes} B`;
}
