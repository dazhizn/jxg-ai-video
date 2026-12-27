import { App, TFile, normalizePath } from "obsidian";
import { IMAGE_MIME_BY_EXT, ValidationError, type FrameImageInput, type SavedVideo } from "./types";
import { normalizeFolderPath } from "./settings";

export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp"] as const;

export function listVaultImages(app: App): TFile[] {
	return app.vault
		.getFiles()
		.filter((file) => {
			const ext = file.extension.toLowerCase();
			return (IMAGE_EXTENSIONS as readonly string[]).includes(ext);
		})
		.sort((a, b) => a.path.localeCompare(b.path, "zh-CN"));
}

export async function readImageDimensions(bytes: ArrayBuffer, mimeType: string): Promise<{ width: number; height: number } | undefined> {
	return new Promise((resolve) => {
		const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
		const image = new Image();
		let settled = false;
		const finish = (value: { width: number; height: number } | undefined): void => {
			if (settled) return;
			settled = true;
			URL.revokeObjectURL(url);
			resolve(value);
		};
		const timer = window.setTimeout(() => finish(undefined), 8000);
		image.onload = () => {
			window.clearTimeout(timer);
			finish({ width: image.naturalWidth, height: image.naturalHeight });
		};
		image.onerror = () => {
			window.clearTimeout(timer);
			finish(undefined);
		};
		image.src = url;
	});
}

export async function readFrameFromVault(app: App, file: TFile): Promise<FrameImageInput> {
	const mimeType = IMAGE_MIME_BY_EXT[file.extension.toLowerCase()];
	if (!mimeType) throw new ValidationError(`不支持的图片格式：${file.path}`);
	const bytes = await app.vault.readBinary(file);
	if (bytes.byteLength > 20 * 1024 * 1024) {
		throw new ValidationError(`图片「${file.name}」超过 20MB，请换一张更小的图片。`);
	}
	const dimensions = await readImageDimensions(bytes, mimeType);
	return {
		name: file.name,
		mimeType,
		bytes,
		width: dimensions?.width,
		height: dimensions?.height,
	};
}

export function extensionForVideoMime(mimeType: string): string {
	if (mimeType === "video/webm") return "webm";
	if (mimeType === "video/quicktime") return "mov";
	return "mp4";
}

function timestampForFile(date: Date): string {
	const pad = (value: number, length = 2): string => String(value).padStart(length, "0");
	return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export async function ensureFolder(app: App, folderPath: string): Promise<string> {
	const normalized = normalizeFolderPath(folderPath);
	if (!normalized) return "";
	const existing = app.vault.getAbstractFileByPath(normalizePath(normalized));
	if (existing) return normalized;
	try {
		await app.vault.createFolder(normalizePath(normalized));
	} catch (error) {
		// 并发或已存在时忽略“文件夹已存在”错误
		const message = error instanceof Error ? error.message : String(error);
		if (!/already exists|已存在/i.test(message)) throw error;
	}
	return normalized;
}

export async function saveVideoToVault(
	app: App,
	folderPath: string,
	bytes: ArrayBuffer,
	mimeType: string,
): Promise<SavedVideo> {
	const folder = await ensureFolder(app, folderPath);
	const extension = extensionForVideoMime(mimeType);
	const baseName = `jxg-video-${timestampForFile(new Date())}-${Math.random().toString(36).slice(2, 6)}`;
	const fileName = `${baseName}.${extension}`;
	const fullPath = folder ? `${folder}/${fileName}` : fileName;
	const file = await app.vault.createBinary(normalizePath(fullPath), bytes);
	return { path: file.path, mimeType, bytes: bytes.byteLength };
}
