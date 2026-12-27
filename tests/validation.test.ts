import { describe, expect, it } from "vitest";
import { getModel, modelDefaultGroupedParams, modelsForMode } from "../src/core/models";
import { validateGenerationInput } from "../src/core/validation";
import { ValidationError } from "../src/core/types";
import { makeFrame } from "./helpers";

const minimax = getModel("minimax/MiniMax-Hailuo-02")!;
const falT2V = getModel("fal/kling/v4.5-preview/text-to-video")!;
const falI2V = getModel("fal/kling/v4.5-preview/image-to-video")!;
const falV3 = getModel("fal/fal-ai/kling-video/v3/pro/image-to-video")!;

describe("模型清单", () => {
	it("文生视频模式包含 MiniMax 与 fal Kling 4.5", () => {
		const keys = modelsForMode("text").map((model) => model.key);
		expect(keys).toContain("minimax/MiniMax-Hailuo-02");
		expect(keys).toContain("fal/kling/v4.5-preview/text-to-video");
		expect(keys).not.toContain("fal/kling/v4.5-preview/image-to-video");
	});

	it("首尾帧模式只包含声明支持首尾帧的模型", () => {
		const models = modelsForMode("first_last");
		expect(models.length).toBeGreaterThan(0);
		for (const model of models) {
			expect(model.acceptsFirstFrame).toBe(true);
			expect(model.acceptsLastFrame).toBe(true);
		}
	});

	it("fal v3 pro 默认时长为 5 秒、默认开启音频", () => {
		const defaults = modelDefaultGroupedParams(falV3);
		expect(defaults.durationSeconds).toBe(5);
		expect(defaults.generateAudio).toBe(true);
	});
});

describe("请求校验", () => {
	it("文生视频需要提示词并忽略未提供的可选参数", () => {
		const request = validateGenerationInput({ model: minimax, mode: "text", prompt: "  一只猫在草地上奔跑  " });
		expect(request.prompt).toBe("一只猫在草地上奔跑");
		expect(request.durationSeconds).toBe(6);
		expect(request.resolution).toBe("768P");
		expect(request.aspectRatio).toBeUndefined();
		expect(request.generateAudio).toBe(false);
	});

	it("文生视频空提示词报错", () => {
		expect(() => validateGenerationInput({ model: minimax, mode: "text", prompt: "   " })).toThrow(ValidationError);
	});

	it("提示词超过模型上限报错", () => {
		expect(() =>
			validateGenerationInput({ model: minimax, mode: "text", prompt: "字".repeat(2001) }),
		).toThrow(/提示词过长/);
	});

	it("图生视频必须有首帧且拒绝尾帧", () => {
		expect(() => validateGenerationInput({ model: minimax, mode: "image", prompt: "动起来" })).toThrow(/首帧/);
		const withFirst = validateGenerationInput({
			model: minimax,
			mode: "image",
			prompt: "动起来",
			firstFrame: makeFrame(),
		});
		expect(withFirst.firstFrame).toBeDefined();
		expect(() =>
			validateGenerationInput({
				model: minimax,
				mode: "image",
				prompt: "动起来",
				firstFrame: makeFrame(),
				lastFrame: makeFrame({ name: "last.png" }),
			}),
		).toThrow(/不接受尾帧/);
	});

	it("首尾帧模式必须同时提供首帧和尾帧", () => {
		expect(() =>
			validateGenerationInput({ model: minimax, mode: "first_last", prompt: "渐变", firstFrame: makeFrame() }),
		).toThrow(/尾帧/);
		expect(() =>
			validateGenerationInput({ model: minimax, mode: "first_last", prompt: "渐变", lastFrame: makeFrame() }),
		).toThrow(/首帧/);
		const ok = validateGenerationInput({
			model: minimax,
			mode: "first_last",
			prompt: "渐变",
			firstFrame: makeFrame(),
			lastFrame: makeFrame({ name: "last.png", fill: 9 }),
		});
		expect(ok.firstFrame?.name).toBe("frame.png");
		expect(ok.lastFrame?.name).toBe("last.png");
	});

	it("模型不支持首尾帧时明确报错", () => {
		expect(() =>
			validateGenerationInput({
				model: falT2V,
				mode: "first_last",
				prompt: "x",
				firstFrame: makeFrame(),
				lastFrame: makeFrame(),
			}),
		).toThrow(/不支持当前模式/);
	});

	it("fal 4.5 图生视频使用尾帧时必须写提示词", () => {
		expect(() =>
			validateGenerationInput({
				model: falI2V,
				mode: "first_last",
				prompt: "  ",
				firstFrame: makeFrame(),
				lastFrame: makeFrame(),
			}),
		).toThrow(/必须填写提示词/);
		const ok = validateGenerationInput({
			model: falI2V,
			mode: "first_last",
			prompt: "镜头缓慢推进",
			firstFrame: makeFrame(),
			lastFrame: makeFrame(),
			durationSeconds: 12,
			resolution: "480p",
		});
		expect(ok.durationSeconds).toBe(12);
		expect(ok.resolution).toBe("480p");
	});

	it("拒绝不支持的时长、分辨率与画幅比例", () => {
		expect(() => validateGenerationInput({ model: minimax, mode: "text", prompt: "x", durationSeconds: 7 })).toThrow(/时长/);
		expect(() => validateGenerationInput({ model: minimax, mode: "text", prompt: "x", resolution: "512P" })).toThrow(/分辨率/);
		expect(() =>
			validateGenerationInput({ model: falT2V, mode: "text", prompt: "x", aspectRatio: "2:1" }),
		).toThrow(/画幅比例/);
		expect(() =>
			validateGenerationInput({ model: falT2V, mode: "text", prompt: "x", durationSeconds: 46 }),
		).toThrow(/时长/);
	});

	it("MiniMax 1080P 仅允许 6 秒", () => {
		expect(() =>
			validateGenerationInput({ model: minimax, mode: "text", prompt: "x", resolution: "1080P", durationSeconds: 10 }),
		).toThrow(/1080P/);
		const ok = validateGenerationInput({
			model: minimax,
			mode: "text",
			prompt: "x",
			resolution: "1080P",
			durationSeconds: 6,
		});
		expect(ok.resolution).toBe("1080P");
		expect(ok.durationSeconds).toBe(6);
	});

	it("不支持音频开关的模型强制使用默认值", () => {
		const request = validateGenerationInput({
			model: minimax,
			mode: "text",
			prompt: "x",
			generateAudio: true,
		});
		expect(request.generateAudio).toBe(false);
		const v3 = validateGenerationInput({
			model: falV3,
			mode: "image",
			prompt: "x",
			firstFrame: makeFrame(),
			generateAudio: false,
		});
		expect(v3.generateAudio).toBe(false);
	});

	it("图片大小、格式与尺寸校验", () => {
		expect(() =>
			validateGenerationInput({
				model: minimax,
				mode: "image",
				prompt: "x",
				firstFrame: makeFrame({ mimeType: "image/gif" as never }),
			}),
		).toThrow(/格式/);
		expect(() =>
			validateGenerationInput({
				model: minimax,
				mode: "image",
				prompt: "x",
				firstFrame: makeFrame({ size: 21 * 1024 * 1024 }),
			}),
		).toThrow(/超过该模型上限/);
		expect(() =>
			validateGenerationInput({
				model: minimax,
				mode: "image",
				prompt: "x",
				firstFrame: makeFrame({ width: 300, height: 300 }),
			}),
		).toThrow(/短边/);
		expect(() =>
			validateGenerationInput({
				model: minimax,
				mode: "image",
				prompt: "x",
				firstFrame: makeFrame({ width: 2000, height: 500 }),
			}),
		).toThrow(/宽高比/);
	});
});
