import { describe, expect, it } from "vitest";
import { buildMiniMaxCreateBody, minimaxAdapter } from "../src/core/adapters/minimax";
import { getModel } from "../src/core/models";
import { validateGenerationInput } from "../src/core/validation";
import { FakeTransport, binaryResponse, jsonResponse, makeFrame, textResponse } from "./helpers";

const model = getModel("minimax/MiniMax-Hailuo-02")!;
const baseUrl = "https://api.minimax.io";

function ctx(transport: FakeTransport, apiKey = "mm-test-key") {
	return { apiKey, baseUrl, http: transport, log: () => undefined };
}

describe("MiniMax 请求组装", () => {
	it("文生视频请求体只包含模型、提示词、时长、分辨率", () => {
		const request = validateGenerationInput({ model, mode: "text", prompt: "海浪拍打礁石", durationSeconds: 10 });
		const body = buildMiniMaxCreateBody(model, request);
		expect(body).toEqual({
			model: "MiniMax-Hailuo-02",
			prompt: "海浪拍打礁石",
			duration: 10,
			resolution: "768P",
		});
	});

	it("首尾帧请求体分别放入 first_frame_image 与 last_frame_image（Data URL）", () => {
		const request = validateGenerationInput({
			model,
			mode: "first_last",
			prompt: "女孩慢慢长大",
			firstFrame: makeFrame({ size: 64, fill: 1 }),
			lastFrame: makeFrame({ name: "end.jpg", mimeType: "image/jpeg", size: 64, fill: 2 }),
			durationSeconds: 6,
		});
		const body = buildMiniMaxCreateBody(model, request) as Record<string, string | number>;
		expect(body.first_frame_image).toMatch(/^data:image\/png;base64,/);
		expect(body.last_frame_image).toMatch(/^data:image\/jpeg;base64,/);
		expect(body).not.toHaveProperty("aspect_ratio");
		expect(body).not.toHaveProperty("generate_audio");
		// 两张图片的编码内容应不同
		expect(body.first_frame_image).not.toBe(body.last_frame_image);
	});
});

describe("MiniMax 适配器流程", () => {
	it("提交任务携带 Bearer 头并解析 task_id", async () => {
		const transport = new FakeTransport(() => jsonResponse(200, { task_id: "task-1", base_resp: { status_code: 0, status_msg: "success" } }));
		const request = validateGenerationInput({ model, mode: "text", prompt: "x" });
		const result = await minimaxAdapter.submit(ctx(transport), model, request);
		expect(result.taskId).toBe("task-1");
		const sent = transport.requests[0];
		expect(sent.method).toBe("POST");
		expect(sent.url).toBe("https://api.minimax.io/v1/video_generation");
		expect(sent.headers?.Authorization).toBe("Bearer mm-test-key");
		expect(JSON.parse(sent.body as string).model).toBe("MiniMax-Hailuo-02");
	});

	it("鉴权失败时给出可读错误且不泄露 Key", async () => {
		const transport = new FakeTransport(() => jsonResponse(200, { task_id: "", base_resp: { status_code: 1004, status_msg: "authorization failed" } }));
		const request = validateGenerationInput({ model, mode: "text", prompt: "x" });
		await expect(minimaxAdapter.submit(ctx(transport), model, request)).rejects.toThrow(/authorization failed/);
		await expect(minimaxAdapter.submit(ctx(transport), model, request)).rejects.not.toThrow(/mm-test-key/);
	});

	it("状态查询映射 queued / processing / succeeded / failed", async () => {
		const statuses = ["Queueing", "Processing", "Success", "Fail"];
		let call = 0;
		const transport = new FakeTransport(() => {
			const status = statuses[call];
			call += 1;
			return jsonResponse(200, { status, task_id: "t1", file_id: status === "Success" ? 987654 : undefined, base_resp: { status_code: 0 } });
		});
		const task = { taskId: "t1" };
		expect((await minimaxAdapter.poll(ctx(transport), model, task)).status).toBe("queued");
		expect((await minimaxAdapter.poll(ctx(transport), model, task)).status).toBe("processing");
		const success = await minimaxAdapter.poll(ctx(transport), model, task);
		expect(success.status).toBe("succeeded");
		expect(success.fileId).toBe("987654");
		expect((await minimaxAdapter.poll(ctx(transport), model, task)).status).toBe("failed");
	});

	it("下载流程：retrieve 获取 download_url 再下载字节", async () => {
		const videoBytes = new Uint8Array([1, 2, 3, 4, 5]);
		const transport = new FakeTransport((request) => {
			if (request.url.startsWith("https://api.minimax.io/v1/files/retrieve?file_id=987654")) {
				return jsonResponse(200, { file: { file_id: 987654, download_url: "https://cdn.minimax.test/v.mp4" }, base_resp: { status_code: 0 } });
			}
			if (request.url === "https://cdn.minimax.test/v.mp4") {
				return binaryResponse(200, videoBytes, { "Content-Type": "video/mp4" });
			}
			return textResponse(404, "not found");
		});
		const result = await minimaxAdapter.download(ctx(transport), model, { taskId: "t1", fileId: "987654" });
		expect(result.mimeType).toBe("video/mp4");
		expect(new Uint8Array(result.bytes)).toEqual(videoBytes);
		expect(transport.requests[0].headers?.Authorization).toBe("Bearer mm-test-key");
	});

	it("连接测试：鉴权失败与成功判定", async () => {
		const bad = new FakeTransport(() => jsonResponse(200, { base_resp: { status_code: 1004, status_msg: "authorization failed" } }));
		const badResult = await minimaxAdapter.testConnection(ctx(bad));
		expect(badResult.ok).toBe(false);

		const ok = new FakeTransport(() => jsonResponse(200, { base_resp: { status_code: 2013, status_msg: "task not found" } }));
		// 未知业务错误码不代表鉴权失败；服务端可访问即视为连接成功
		const okResult = await minimaxAdapter.testConnection(ctx(ok));
		expect(okResult.ok).toBe(true);

		const missing = await minimaxAdapter.testConnection(ctx(new FakeTransport(() => jsonResponse(500, {})), ""));
		expect(missing.ok).toBe(false);
	});
});
