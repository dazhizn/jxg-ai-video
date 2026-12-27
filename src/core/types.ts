export type GenerationMode = "text" | "image" | "first_last";

export type FrameRole = "first_frame" | "last_frame";

export const IMAGE_MIME_BY_EXT: Readonly<Record<string, ImageMimeType>> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	webp: "image/webp",
};

export type ImageMimeType = "image/png" | "image/jpeg" | "image/webp";

export interface FrameImageInput {
	name: string;
	mimeType: ImageMimeType;
	bytes: ArrayBuffer;
	width?: number;
	height?: number;
}

export interface GenerationRequest {
	mode: GenerationMode;
	providerId: string;
	modelKey: string;
	prompt: string;
	firstFrame?: FrameImageInput;
	lastFrame?: FrameImageInput;
	aspectRatio?: string;
	resolution?: string;
	durationSeconds?: number;
	generateAudio?: boolean;
}

export type GenerationPhase =
	| "idle"
	| "submitting"
	| "queued"
	| "processing"
	| "downloading"
	| "saving"
	| "succeeded"
	| "failed"
	| "cancelled";

export interface GenerationStatus {
	phase: GenerationPhase;
	message: string;
	taskId?: string;
}

export interface SavedVideo {
	path: string;
	mimeType: string;
	bytes: number;
}

export class ValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ValidationError";
	}
}

export class ProviderError extends Error {
	constructor(
		message: string,
		public readonly status?: number,
		public readonly code?: string,
	) {
		super(message);
		this.name = "ProviderError";
	}
}

export function isAbortError(error: unknown): boolean {
	return error instanceof Error && (error.name === "AbortError" || error.name === "CancelledError");
}

export function errorMessage(error: unknown): string {
	if (error instanceof Error) return error.message;
	if (typeof error === "string") return error;
	try {
		return JSON.stringify(error);
	} catch {
		return String(error);
	}
}
