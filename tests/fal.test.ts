import { describe, expect, it } from "vitest";
import { buildFalInput, falAdapter } from "../src/core/adapters/fal";
import { getModel } from "../src/core/models";
import { validateGenerationInput } from "../src/core/validation";
import { FakeTransport, binaryResponse, jsonResponse, makeFrame, textResponse } from "./helpers";

const t2v = getModel("fal/kling/v4.5-preview/text-to-video")!;
const i2v = getModel("fal/kling/v4.5-preview/image-to-video")!;
const v3 = getModel("fal/fal-ai/kling-video/v3/pro/image-to-video")!;
const baseUrl = "https://queue.fal.run";

function ctx(transport: FakeTransport, apiKey = "fal-test-key") {
	return { apiKey, baseUrl, http: transport, log: () => undefined };
}

describe("fal 输入体组装", () => {
	it("Kling 4.5 文生视频输入包含比例、分辨率、时长", () => {
		const request = validateGenerationInput({
			model: t2v,
			mode: "text",
			prompt: "灯塔",
			aspectRatio: "9:16",
			resolution: "480p",
			durationSeconds: 20,
		});
		const input = buildFalInput(t2v, request);
		expect(input).toEqual({
			prompt: "灯塔",
			duration: 20,
			resolution: "480p",
			aspect_ratio: "9:16",
		});
	});

	it("Kling 4.5 图生视频使用 start_image_url / end_image_url", () => {
		const request = validateGenerationInput({
			model: i2v,
			mode: "first_last",
			prompt: "从白天到夜晚",
			firstFrame: makeFrame(),
			lastFrame: makeFrame(),
			resolution: "1080p",
			durationSeconds: 10,
		});
		const input = buildFalInput(i2v, request, { first: "https://fal/first.png", last: "https://fal/last.png" });
		expect(input).toEqual({
			prompt: "从白天到夜晚",
			start_image_url: "https://fal/first.png",
			end_image_url: "https://fal/last.png",
			duration: 10,
			resolution: "1080p",
		});
		expect(input).not.toHaveProperty("aspect_ratio");
	});

	it("Kling V3 Pro 图生视频使用字符串时长并带 generate_audio", () => {
		const request = validateGenerationInput({
			model: v3,
			mode: "first_last",
			prompt: "镜头推进",
			firstFrame: makeFrame(),
			lastFrame: makeFrame(),
			durationSeconds: 8,
			generateAudio: false,
		});
		const input = buildFalInput(v3, request, { first: "https://fal/f.png", last: "https://fal/l.png" });
		expect(input).toEqual({
			prompt: "镜头推进",
			start_image_url: "https://fal/f.png",
			end_image_url: "https://fal/l.png",
			duration: "8",
			generate_audio: false,
		});
	});
});

describe("fal 适配器流程", () => {
	it("文生视频直接提交队列，不触发图片上传", async () => {
		const transport = new FakeTransport(() =>
			jsonResponse(200, {
				request_id: "req-1",
				status_url: "https://queue.fal.run/kling/v4.5-preview/requests/req-1/status",
				response_url: "https://queue.fal.run/kling/v4.5-preview/requests/req-1",
			}),
		);
		const request = validateGenerationInput({ model: t2v, mode: "text", prompt: "海浪" });
		const result = await falAdapter.submit(ctx(transport), t2v, request);
		expect(result.taskId).toBe("req-1");
		expect(transport.requests).toHaveLength(1);
		const sent = transport.requests[0];
		expect(sent.url).toBe("https://queue.fal.run/kling/v4.5-preview/text-to-video");
		expect(sent.headers?.Authorization).toBe("Key fal-test-key");
		expect(JSON.parse(sent.body as string)).toEqual({
			input: { prompt: "海浪", duration: 10, resolution: "1080p", aspect_ratio: "16:9" },
		});
	});

	it("首尾帧图生视频：先上传两张图到 fal CDN，再提交 start/end URL", async () => {
		let uploadCount = 0;
		const transport = new FakeTransport((request) => {
			if (request.url.startsWith("https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3")) {
				uploadCount += 1;
				return jsonResponse(200, {
					upload_url: `https://upload.fal.test/${uploadCount}`,
					file_url: `https://v3b.fal.media/files/upload-${uploadCount}.png`,
				});
			}
			if (request.url.startsWith("https://upload.fal.test/")) {
				return textResponse(200, "");
			}
			if (request.url === "https://queue.fal.run/kling/v4.5-preview/image-to-video") {
				return jsonResponse(200, {
					request_id: "req-2",
					status_url: "https://queue.fal.run/kling/v4.5-preview/requests/req-2/status",
					response_url: "https://queue.fal.run/kling/v4.5-preview/requests/req-2",
				});
			}
			return textResponse(404, "unexpected");
		});
		const request = validateGenerationInput({
			model: i2v,
			mode: "first_last",
			prompt: "季节变换",
			firstFrame: makeFrame({ name: "first.png" }),
			lastFrame: makeFrame({ name: "last.png" }),
			resolution: "1080p",
			durationSeconds: 6,
		});
		const result = await falAdapter.submit(ctx(transport), i2v, request);
		expect(result.taskId).toBe("req-2");
		expect(uploadCount).toBe(2);
		const initiateRequests = transport.requests.filter((r) => r.url.includes("/storage/upload/initiate"));
		expect(initiateRequests).toHaveLength(2);
		expect(JSON.parse(initiateRequests[0].body as string)).toEqual({ content_type: "image/png", file_name: "first.png" });
		expect(initiateRequests[0].headers?.Authorization).toBe("Key fal-test-key");
		const putRequests = transport.requests.filter((r) => r.method === "PUT");
		expect(putRequests).toHaveLength(2);
		expect(putRequests[0].headers?.["Content-Type"]).toBe("image/png");
		expect(putRequests[0].body).toBeInstanceOf(ArrayBuffer);
		const createRequest = transport.requests.find((r) => r.url === "https://queue.fal.run/kling/v4.5-preview/image-to-video")!;
		const body = JSON.parse(createRequest.body as string) as { input: Record<string, unknown> };
		expect(body.input.start_image_url).toBe("https://v3b.fal.media/files/upload-1.png");
		expect(body.input.end_image_url).toBe("https://v3b.fal.media/files/upload-2.png");
		expect(body.input.duration).toBe(6);
		expect(body.input.resolution).toBe("1080p");
	});

	it("轮询：IN_QUEUE → IN_PROGRESS → COMPLETED 并读取 response_url 中的 video.url", async () => {
		let pollCount = 0;
		const transport = new FakeTransport((request) => {
			if (request.url.endsWith("/status")) {
				const status = pollCount === 0 ? "IN_QUEUE" : pollCount === 1 ? "IN_PROGRESS" : "COMPLETED";
				pollCount += 1;
				return jsonResponse(200, { status, request_id: "req-1" });
			}
			if (request.url === "https://queue.fal.run/kling/v4.5-preview/requests/req-1") {
				return jsonResponse(200, { video: { url: "https://v3b.fal.media/files/out.mp4", content_type: "video/mp4" } });
			}
			return textResponse(404, "unexpected");
		});
		const task = {
			taskId: "req-1",
			pollUrl: "https://queue.fal.run/kling/v4.5-preview/requests/req-1/status",
			responseUrl: "https://queue.fal.run/kling/v4.5-preview/requests/req-1",
		};
		expect((await falAdapter.poll(ctx(transport), t2v, task)).status).toBe("queued");
		expect((await falAdapter.poll(ctx(transport), t2v, task)).status).toBe("processing");
		const done = await falAdapter.poll(ctx(transport), t2v, task);
		expect(done.status).toBe("succeeded");
		expect(done.outputUrl).toBe("https://v3b.fal.media/files/out.mp4");
		expect(transport.requests.every((r) => r.headers?.Authorization === "Key fal-test-key")).toBe(true);
	});

	it("任务失败时返回 failed 并带错误信息", async () => {
		const transport = new FakeTransport(() =>
			jsonResponse(200, { status: "COMPLETED", request_id: "req-3", error: "NSFW content detected" }),
		);
		const result = await falAdapter.poll(ctx(transport), t2v, {
			taskId: "req-3",
			pollUrl: "https://queue.fal.run/x/requests/req-3/status",
			responseUrl: "https://queue.fal.run/x/requests/req-3",
		});
		expect(result.status).toBe("failed");
		expect(result.message).toContain("NSFW");
	});

	it("下载结果视频字节", async () => {
		const bytes = new Uint8Array([9, 8, 7, 6]);
		const transport = new FakeTransport(() => binaryResponse(200, bytes, { "content-type": "video/mp4" }));
		const result = await falAdapter.download(ctx(transport), t2v, { taskId: "req-1", outputUrl: "https://v3b.fal.media/files/out.mp4" });
		expect(new Uint8Array(result.bytes)).toEqual(bytes);
		expect(result.mimeType).toBe("video/mp4");
		// 公开 CDN 下载不带鉴权头
		expect(transport.requests[0].headers).toBeUndefined();
	});

	it("连接测试通过 upload/initiate 探测鉴权", async () => {
		const ok = new FakeTransport(() =>
			jsonResponse(200, { upload_url: "https://upload.fal.test/1", file_url: "https://v3b.fal.media/files/x.png" }),
		);
		expect((await falAdapter.testConnection(ctx(ok))).ok).toBe(true);
		const forbidden = new FakeTransport(() => jsonResponse(403, { detail: "Forbidden" }));
		expect((await falAdapter.testConnection(ctx(forbidden))).ok).toBe(false);
	});
});
