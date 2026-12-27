import { describe, expect, it } from "vitest";
import { buildZhipuCreateBody, toRawBase64, zhipuAdapter, zhipuSizeFor } from "../src/core/adapters/zhipu";
import { getModel } from "../src/core/models";
import { validateGenerationInput } from "../src/core/validation";
import { FakeTransport, binaryResponse, jsonResponse, makeFrame, textResponse } from "./helpers";

const t2v = getModel("zhipu/cogvideox-flash")!;
const i2v = getModel("zhipu/cogvideox-flash/image-to-video")!;
const baseUrl = "https://open.bigmodel.cn/api/paas/v4";

function ctx(transport: FakeTransport, apiKey = "zhipu-test-key") {
	return { apiKey, baseUrl, http: transport, log: () => undefined };
}

describe("智谱 CogVideoX-Flash 模型能力", () => {
	it("文生视频支持 5/10 秒、16:9 与 9:16", () => {
		expect(t2v.modes).toEqual(["text"]);
		expect(t2v.durationValues).toEqual([5, 10]);
		expect(t2v.aspectRatios).toEqual(["16:9", "9:16"]);
		expect(t2v.resolutions).toEqual(["1080p", "720p"]);
		expect(t2v.promptMaxChars).toBe(512);
	});

	it("图生视频只支持首帧，不支持尾帧", () => {
		expect(i2v.modes).toEqual(["image"]);
		expect(i2v.acceptsFirstFrame).toBe(true);
		expect(i2v.acceptsLastFrame).toBe(false);
		expect(() =>
			validateGenerationInput({ model: i2v, mode: "image", prompt: "", firstFrame: makeFrame(), lastFrame: makeFrame() }),
		).toThrow(/不接受尾帧/);
		expect(() =>
			validateGenerationInput({ model: i2v, mode: "first_last", prompt: "", firstFrame: makeFrame(), lastFrame: makeFrame() }),
		).toThrow(/不支持当前模式/);
	});

	it("图生视频拒绝 WebP 图片（智谱仅接受 PNG/JPG）", () => {
		expect(() =>
			validateGenerationInput({
				model: i2v,
				mode: "image",
				prompt: "动态",
				firstFrame: makeFrame({ mimeType: "image/webp", name: "a.webp" }),
			}),
		).toThrow(/仅支持 PNG \/ JPG/);
	});

	it("图生视频超过 5MB 的图片被拦截", () => {
		expect(() =>
			validateGenerationInput({
				model: i2v,
				mode: "image",
				prompt: "动态",
				firstFrame: makeFrame({ size: 5 * 1024 * 1024 + 1 }),
			}),
		).toThrow(/超过该模型上限 5MB/);
	});
});

describe("智谱请求组装", () => {
	it("文生视频：size 由画幅与分辨率映射", () => {
		expect(zhipuSizeFor("16:9", "1080p")).toBe("1920x1080");
		expect(zhipuSizeFor("16:9", "720p")).toBe("1280x720");
		expect(zhipuSizeFor("9:16", "1080p")).toBe("1080x1920");
		expect(zhipuSizeFor("9:16", "720p")).toBe("720x1280");
		expect(zhipuSizeFor(undefined, "720p")).toBeUndefined();
	});

	it("文生视频请求体包含 model / prompt / duration / size", () => {
		const request = validateGenerationInput({
			model: t2v,
			mode: "text",
			prompt: "海边日落",
			aspectRatio: "9:16",
			resolution: "720p",
			durationSeconds: 10,
		});
		expect(buildZhipuCreateBody(t2v, request)).toEqual({
			model: "cogvideox-flash",
			prompt: "海边日落",
			duration: 10,
			size: "720x1280",
		});
	});

	it("图生视频：首帧转为纯 Base64 写入 image_url，且不传 size", () => {
		const request = validateGenerationInput({
			model: i2v,
			mode: "image",
			prompt: "镜头缓慢推进",
			firstFrame: makeFrame({ size: 64, fill: 3 }),
			durationSeconds: 5,
		});
		const body = buildZhipuCreateBody(i2v, request) as Record<string, unknown>;
		expect(body.model).toBe("cogvideox-flash");
		expect(body.duration).toBe(5);
		expect(body.prompt).toBe("镜头缓慢推进");
		expect(typeof body.image_url).toBe("string");
		expect((body.image_url as string).startsWith("data:")).toBe(false);
		expect((body.image_url as string).length).toBeGreaterThan(20);
		expect(body).not.toHaveProperty("size");
		expect(body).not.toHaveProperty("aspect_ratio");
	});

	it("toRawBase64 去掉 data URL 前缀", () => {
		expect(toRawBase64("data:image/png;base64,AAAA")).toBe("AAAA");
		expect(toRawBase64("BBBB")).toBe("BBBB");
	});
});

describe("智谱适配器流程", () => {
	it("提交任务：POST /videos/generations 带 Bearer 鉴权并返回任务 id", async () => {
		const transport = new FakeTransport(() =>
			jsonResponse(200, { id: "task-123", model: "cogvideox-flash", request_id: "r1", task_status: "PROCESSING" }),
		);
		const request = validateGenerationInput({ model: t2v, mode: "text", prompt: "城市夜景" });
		const result = await zhipuAdapter.submit(ctx(transport), t2v, request);
		expect(result.taskId).toBe("task-123");
		const sent = transport.requests[0];
		expect(sent.method).toBe("POST");
		expect(sent.url).toBe("https://open.bigmodel.cn/api/paas/v4/videos/generations");
		expect(sent.headers?.Authorization).toBe("Bearer zhipu-test-key");
		expect(JSON.parse(sent.body as string)).toEqual({
			model: "cogvideox-flash",
			prompt: "城市夜景",
			duration: 5,
			size: "1920x1080",
		});
	});

	it("提交失败时抛出服务端错误信息", async () => {
		const transport = new FakeTransport(() =>
			jsonResponse(400, { error: { code: "1211", message: "模型不存在" } }),
		);
		await expect(zhipuAdapter.submit(ctx(transport), t2v, validateGenerationInput({ model: t2v, mode: "text", prompt: "x" }))).rejects.toThrow(/模型不存在/);
	});

	it("轮询：PROCESSING → SUCCESS 并返回 video_result[0].url", async () => {
		let count = 0;
		const transport = new FakeTransport(() => {
			count += 1;
			if (count === 1) return jsonResponse(200, { id: "task-1", task_status: "PROCESSING" });
			return jsonResponse(200, {
				id: "task-1",
				task_status: "SUCCESS",
				video_result: [{ url: "https://cdn.bigmodel.cn/out.mp4", cover_image_url: "https://cdn.bigmodel.cn/cover.png" }],
			});
		});
		const task = { taskId: "task-1" };
		expect((await zhipuAdapter.poll(ctx(transport), t2v, task)).status).toBe("processing");
		const done = await zhipuAdapter.poll(ctx(transport), t2v, task);
		expect(done.status).toBe("succeeded");
		expect(done.outputUrl).toBe("https://cdn.bigmodel.cn/out.mp4");
		expect(transport.requests[0].url).toBe("https://open.bigmodel.cn/api/paas/v4/async-result/task-1");
	});

	it("任务失败返回 failed 与错误信息", async () => {
		const transport = new FakeTransport(() =>
			jsonResponse(200, { id: "task-2", task_status: "FAIL", error: { code: "1301", message: "内容审核未通过" } }),
		);
		const result = await zhipuAdapter.poll(ctx(transport), t2v, { taskId: "task-2" });
		expect(result.status).toBe("failed");
		expect(result.message).toContain("内容审核未通过");
	});

	it("下载视频字节", async () => {
		const bytes = new Uint8Array([1, 2, 3, 4, 5]);
		const transport = new FakeTransport(() => binaryResponse(200, bytes, { "content-type": "video/mp4" }));
		const result = await zhipuAdapter.download(ctx(transport), t2v, {
			taskId: "task-1",
			outputUrl: "https://cdn.bigmodel.cn/out.mp4",
		});
		expect(new Uint8Array(result.bytes)).toEqual(bytes);
		expect(result.mimeType).toBe("video/mp4");
		expect(transport.requests[0].headers).toBeUndefined();
	});

	it("连接测试：未填 Key 直接失败；401 判为鉴权失败；4xx 业务错误视为鉴权通过", async () => {
		const empty = new FakeTransport(() => textResponse(200, "{}"));
		expect((await zhipuAdapter.testConnection(ctx(empty, ""))).ok).toBe(false);
		expect(empty.requests).toHaveLength(0);

		const unauthorized = new FakeTransport(() =>
			jsonResponse(401, { error: { code: "1001", message: "令牌已过期或验证不正确" } }),
		);
		const failed = await zhipuAdapter.testConnection(ctx(unauthorized));
		expect(failed.ok).toBe(false);
		expect(failed.message).toContain("鉴权失败");

		const notFound = new FakeTransport(() =>
			jsonResponse(400, { error: { code: "1214", message: "任务不存在" } }),
		);
		const ok = await zhipuAdapter.testConnection(ctx(notFound));
		expect(ok.ok).toBe(true);
		expect(ok.message).toContain("未创建生成任务");
		expect(notFound.requests[0].url).toBe("https://open.bigmodel.cn/api/paas/v4/async-result/jxg-connection-probe");
	});
});
