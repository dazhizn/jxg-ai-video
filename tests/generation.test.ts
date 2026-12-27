import { describe, expect, it } from "vitest";
import { runGeneration } from "../src/core/generationService";
import { getModel } from "../src/core/models";
import { normalizeSettings, normalizeFolderPath } from "../src/core/settings";
import { redactSecrets } from "../src/core/logging";
import { validateGenerationInput } from "../src/core/validation";
import type { GenerationStatus, SavedVideo } from "../src/core/types";
import { FakeTransport, binaryResponse, jsonResponse, makeFrame } from "./helpers";

const minimax = getModel("minimax/MiniMax-Hailuo-02")!;

function abortError(): Error {
	const error = new Error("aborted");
	error.name = "AbortError";
	return error;
}

describe("生成编排（使用假传输）", () => {
	it("完整链路：首尾帧提交 → 轮询 → 下载 → 保存，状态按顺序更新", async () => {
		let queryCount = 0;
		const transport = new FakeTransport((request) => {
			if (request.url === "https://api.minimax.io/v1/video_generation") {
				return jsonResponse(200, { task_id: "task-9", base_resp: { status_code: 0, status_msg: "success" } });
			}
			if (request.url.startsWith("https://api.minimax.io/v1/query/video_generation")) {
				queryCount += 1;
				if (queryCount === 1) return jsonResponse(200, { status: "Processing", base_resp: { status_code: 0 } });
				return jsonResponse(200, { status: "Success", file_id: 555, base_resp: { status_code: 0 } });
			}
			if (request.url.startsWith("https://api.minimax.io/v1/files/retrieve?file_id=555")) {
				return jsonResponse(200, { file: { download_url: "https://cdn.test/video.mp4" }, base_resp: { status_code: 0 } });
			}
			if (request.url === "https://cdn.test/video.mp4") {
				return binaryResponse(200, new Uint8Array([1, 2, 3]), { "content-type": "video/mp4" });
			}
			throw new Error(`unexpected request: ${request.url}`);
		});

		const request = validateGenerationInput({
			model: minimax,
			mode: "first_last",
			prompt: "女孩长大",
			firstFrame: makeFrame({ name: "a.png", size: 32 }),
			lastFrame: makeFrame({ name: "b.png", size: 32 }),
		});
		const statuses: GenerationStatus[] = [];
		const logs: Array<{ level: string; message: string }> = [];
		const saved: SavedVideo[] = [];
		const outcome = await runGeneration(
			{
				http: transport,
				log: (level, message) => logs.push({ level, message }),
				saveVideo: async (bytes, mimeType) => {
					const video = { path: "JXG-AI-Video/out.mp4", mimeType, bytes: bytes.byteLength };
					saved.push(video);
					return video;
				},
				sleep: async () => undefined,
				now: () => 0,
			},
			{
				model: minimax,
				request,
				apiKey: "secret-key-123",
				baseUrl: "https://api.minimax.io",
				onStatus: (status) => statuses.push(status),
			},
		);

		expect(outcome.taskId).toBe("task-9");
		expect(outcome.video.path).toBe("JXG-AI-Video/out.mp4");
		expect(saved).toHaveLength(1);
		expect(saved[0].bytes).toBe(3);
		const phases = statuses.map((s) => s.phase);
		expect(phases[0]).toBe("submitting");
		expect(phases).toContain("queued");
		expect(phases).toContain("processing");
		expect(phases).toContain("downloading");
		expect(phases).toContain("saving");
		expect(phases[phases.length - 1]).toBe("succeeded");
		const submit = transport.requests.find((r) => r.url.endsWith("/v1/video_generation"))!;
		const body = JSON.parse(submit.body as string) as Record<string, string>;
		expect(body.first_frame_image).toMatch(/^data:image\/png;base64,/);
		expect(body.last_frame_image).toMatch(/^data:image\/png;base64,/);
		expect(logs.some((entry) => entry.message.includes("task-9"))).toBe(true);
		// 日志中不出现密钥
		expect(JSON.stringify(logs)).not.toContain("secret-key-123");
	});

	it("提交失败时抛出错误并发出 failed 状态", async () => {
		const transport = new FakeTransport(() => jsonResponse(401, { base_resp: { status_code: 1004, status_msg: "authorization failed" } }));
		const request = validateGenerationInput({ model: minimax, mode: "text", prompt: "x" });
		const statuses: GenerationStatus[] = [];
		await expect(
			runGeneration(
				{
					http: transport,
					log: () => undefined,
					saveVideo: async () => ({ path: "x.mp4", mimeType: "video/mp4", bytes: 1 }),
					sleep: async () => undefined,
				},
				{
					model: minimax,
					request,
					apiKey: "bad-key",
					baseUrl: "https://api.minimax.io",
					onStatus: (status) => statuses.push(status),
				},
			),
		).rejects.toThrow(/401/);
		expect(statuses.some((s) => s.phase === "submitting")).toBe(true);
		expect(statuses.some((s) => s.phase === "failed")).toBe(true);
	});

	it("取消轮询时发出 cancelled 状态并抛出 AbortError", async () => {
		const transport = new FakeTransport(() => jsonResponse(200, { task_id: "task-c", base_resp: { status_code: 0 } }));
		const request = validateGenerationInput({ model: minimax, mode: "text", prompt: "x" });
		const controller = new AbortController();
		const statuses: GenerationStatus[] = [];
		await expect(
			runGeneration(
				{
					http: transport,
					log: () => undefined,
					saveVideo: async () => ({ path: "x.mp4", mimeType: "video/mp4", bytes: 1 }),
					sleep: async (_ms, signal) => {
						if (signal?.aborted) throw abortError();
					},
					now: () => 0,
				},
				{
					model: minimax,
					request,
					apiKey: "key",
					baseUrl: "https://api.minimax.io",
					signal: controller.signal,
					onStatus: (status) => {
						statuses.push(status);
						if (status.phase === "queued") controller.abort();
					},
				},
			),
		).rejects.toMatchObject({ name: "AbortError" });
		expect(statuses[statuses.length - 1].phase).toBe("cancelled");
	});
});

describe("设置归一化与日志脱敏", () => {
	it("空数据回退默认值", () => {
		const settings = normalizeSettings(undefined);
		expect(settings.providers.minimax.baseUrl).toBe("https://api.minimax.io");
		expect(settings.providers.fal.apiKey).toBe("");
		expect(settings.saveFolder).toBe("JXG-AI-Video");
		expect(settings.logs).toEqual([]);
	});

	it("保留合法字段并丢弃非法日志", () => {
		const settings = normalizeSettings({
			activeModelKey: "fal/kling/v4.5-preview/text-to-video",
			providers: { fal: { apiKey: "k", baseUrl: "" } },
			saveFolder: "  Custom/Videos/ ",
			logs: [
				{ time: "t1", level: "info", message: "ok" },
				{ time: "t2", level: "bogus", message: "still ok" },
				{ bad: true },
				"nope",
			],
		});
		expect(settings.activeModelKey).toBe("fal/kling/v4.5-preview/text-to-video");
		expect(settings.providers.fal.apiKey).toBe("k");
		expect(settings.providers.fal.baseUrl).toBe("https://queue.fal.run");
		expect(settings.saveFolder).toBe("Custom/Videos");
		expect(settings.logs).toHaveLength(2);
		expect(settings.logs[1].level).toBe("info");
	});

	it("目录路径规范化", () => {
		expect(normalizeFolderPath(" /a//b/ ")).toBe("a/b");
		expect(normalizeFolderPath("\\a\\b\\")).toBe("a/b");
		expect(normalizeFolderPath("")).toBe("");
	});

	it("脱敏函数替换所有已知密钥", () => {
		const text = "请求失败 key=sk-abcdef123456 与 sk-abcdef123456 以及 sk-abcdef123456";
		expect(redactSecrets(text, ["sk-abcdef123456"])).not.toContain("sk-abcdef123456");
		expect(redactSecrets(text, ["sk-abcdef123456"])).toContain("***");
		expect(redactSecrets("nothing", ["short"])).toBe("nothing");
	});
});
