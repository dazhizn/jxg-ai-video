import { modelDefaultDuration, modelDefaultGroupedParams, type VideoModelSpec } from "./models";
import { ValidationError, type FrameImageInput, type GenerationMode, type GenerationRequest, IMAGE_MIME_BY_EXT } from "./types";

export interface ValidationInput {
	model: VideoModelSpec;
	mode: GenerationMode;
	prompt: string;
	firstFrame?: FrameImageInput;
	lastFrame?: FrameImageInput;
	aspectRatio?: string;
	resolution?: string;
	durationSeconds?: number;
	generateAudio?: boolean;
}

export interface NormalizedRequest extends GenerationRequest {
	aspectRatio?: string;
	resolution?: string;
	durationSeconds: number;
	generateAudio: boolean;
}

function validateFrame(model: VideoModelSpec, frame: FrameImageInput, roleLabel: string): void {
	const allowedMime = model.allowedFrameMimeTypes ?? ["image/png", "image/jpeg", "image/webp"];
	if (!allowedMime.includes(frame.mimeType)) {
		const labelOf = (mime: string): string => mime.split("/")[1].replace("jpeg", "JPG").replace("png", "PNG").replace("webp", "WebP");
		throw new ValidationError(
			`${roleLabel}图片格式不支持（${model.name} 仅支持 ${allowedMime.map(labelOf).join(" / ")}）。`,
		);
	}
	const size = frame.bytes.byteLength;
	if (size < 1) throw new ValidationError(`${roleLabel}图片内容为空。`);
	if (size > model.maxFrameBytes) {
		throw new ValidationError(
			`${roleLabel}图片大小 ${(size / 1024 / 1024).toFixed(1)}MB 超过该模型上限 ${(model.maxFrameBytes / 1024 / 1024).toFixed(0)}MB。`,
		);
	}
	if (frame.width && frame.height) {
		const shortSide = Math.min(frame.width, frame.height);
		if (shortSide <= 300) {
			throw new ValidationError(`${roleLabel}图片短边需大于 300px（当前 ${frame.width}×${frame.height}）。`);
		}
		const ratio = frame.width / frame.height;
		if (ratio < 0.4 || ratio > 2.5) {
			throw new ValidationError(`${roleLabel}图片宽高比需在 2:5 与 5:2 之间（当前 ${frame.width}×${frame.height}）。`);
		}
	}
}

/**
 * 校验并归一化一次视频生成请求。
 * 规则完全由模型能力描述驱动；不支持的参数不会被静默提交。
 */
export function validateGenerationInput(input: ValidationInput): NormalizedRequest {
	const { model, mode } = input;
	if (!model.modes.includes(mode)) {
		throw new ValidationError(`模型「${model.name}」不支持当前模式。`);
	}

	const prompt = (input.prompt ?? "").trim();
	if (prompt.length > model.promptMaxChars) {
		throw new ValidationError(`提示词过长：${prompt.length} 字符，该模型上限为 ${model.promptMaxChars} 字符。`);
	}
	if (mode === "text" && prompt.length === 0) {
		throw new ValidationError("文生视频需要填写提示词。");
	}
	if (mode !== "text" && model.promptRequired && prompt.length === 0) {
		throw new ValidationError(`模型「${model.name}」需要填写提示词。`);
	}
	if (input.lastFrame && model.promptRequiredWithLastFrame && prompt.length === 0) {
		throw new ValidationError(`模型「${model.name}」使用尾帧时必须填写提示词。`);
	}

	const firstFrame = input.firstFrame;
	const lastFrame = input.lastFrame;

	if (mode === "text" && (firstFrame || lastFrame)) {
		throw new ValidationError("文生视频模式不接受首帧或尾帧图片。");
	}
	if (mode === "image") {
		if (!firstFrame) throw new ValidationError("图生视频需要选择首帧图片。");
		if (lastFrame) throw new ValidationError("图生视频模式不接受尾帧图片，请切换到首尾帧模式。");
	}
	if (mode === "first_last") {
		if (!firstFrame) throw new ValidationError("首尾帧生视频需要选择首帧图片。");
		if (!lastFrame) throw new ValidationError("首尾帧生视频需要选择尾帧图片。");
	}
	if (firstFrame) {
		if (!model.acceptsFirstFrame) throw new ValidationError(`模型「${model.name}」不支持首帧输入。`);
		validateFrame(model, firstFrame, "首帧");
	}
	if (lastFrame) {
		if (!model.acceptsLastFrame) {
			throw new ValidationError(`模型「${model.name}」不支持尾帧输入，请更换模型或移除尾帧。`);
		}
		validateFrame(model, lastFrame, "尾帧");
	}

	const defaults = modelDefaultGroupedParams(model);

	let aspectRatio: string | undefined;
	if (input.aspectRatio && model.aspectRatios.length > 0) {
		if (!model.aspectRatios.includes(input.aspectRatio)) {
			throw new ValidationError(`画幅比例 ${input.aspectRatio} 不在该模型支持范围（${model.aspectRatios.join(" / ")}）。`);
		}
		aspectRatio = input.aspectRatio;
	} else {
		aspectRatio = model.aspectRatios.length > 0 ? defaults.aspectRatio : undefined;
	}

	let resolution: string | undefined;
	if (input.resolution && model.resolutions.length > 0) {
		if (!model.resolutions.includes(input.resolution)) {
			throw new ValidationError(`分辨率 ${input.resolution} 不在该模型支持范围（${model.resolutions.join(" / ")}）。`);
		}
		resolution = input.resolution;
	} else {
		resolution = model.resolutions.length > 0 ? defaults.resolution : undefined;
	}

	let durationSeconds: number | undefined = input.durationSeconds;
	if (durationSeconds === undefined) durationSeconds = modelDefaultDuration(model);
	if (!Number.isInteger(durationSeconds)) {
		throw new ValidationError("视频时长必须为整数秒。");
	}
	if (model.durationValues) {
		if (!model.durationValues.includes(durationSeconds)) {
			const values = model.durationValues.map((v) => `${v}s`).join(" / ");
			throw new ValidationError(`视频时长 ${durationSeconds}s 不被支持，可选：${values}。`);
		}
	} else if (model.durationRange) {
		if (durationSeconds < model.durationRange.min || durationSeconds > model.durationRange.max) {
			throw new ValidationError(
				`视频时长需在 ${model.durationRange.min}–${model.durationRange.max} 秒之间。`,
			);
		}
	}

	// MiniMax Hailuo 02：1080P 仅支持 6 秒（含首尾帧）。
	if (model.key === "minimax/MiniMax-Hailuo-02" && resolution === "1080P" && durationSeconds !== 6) {
		throw new ValidationError("MiniMax Hailuo 02 在 1080P 分辨率下仅支持 6 秒视频。");
	}

	let generateAudio = model.supportsAudioToggle
		? (input.generateAudio ?? model.defaultGenerateAudio)
		: model.defaultGenerateAudio;
	if (typeof generateAudio !== "boolean") generateAudio = false;

	return {
		mode,
		providerId: model.providerId,
		modelKey: model.key,
		prompt,
		firstFrame,
		lastFrame,
		aspectRatio,
		resolution,
		durationSeconds,
		generateAudio,
	};
}

export function mimeFromPath(path: string): FrameImageInput["mimeType"] | undefined {
	const ext = path.split(".").pop()?.toLowerCase() ?? "";
	return IMAGE_MIME_BY_EXT[ext];
}
