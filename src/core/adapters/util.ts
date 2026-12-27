import type { HttpTransport } from "../http";
import type { HttpResponse } from "../http";
import { ProviderError } from "../types";

export interface UploadedFrame {
	role: "first_frame" | "last_frame";
	url: string;
}

export function ensureNotAborted(signal?: AbortSignal): void {
	if (signal?.aborted) {
		const error = new Error("已取消");
		error.name = "AbortError";
		throw error;
	}
}

export function joinUrl(baseUrl: string, path: string): string {
	const base = baseUrl.trim().replace(/\/+$/, "");
	if (!/^https?:\/\//i.test(base)) {
		throw new ProviderError(`服务地址无效：需要以 http:// 或 https:// 开头（当前：${base || "空"}）。`);
	}
	return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export function parseJson(text: string): Record<string, unknown> | null {
	if (!text) return null;
	try {
		const value: unknown = JSON.parse(text);
		if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
		return null;
	} catch {
		return null;
	}
}

export function asRecord(value: unknown): Record<string, unknown> | null {
	if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
	return null;
}

export function asString(value: unknown): string | undefined {
	return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

export function asNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** 从常见的服务端错误结构中提取可读信息（不回显请求头）。 */
export function extractServerMessage(response: HttpResponse): string | undefined {
	const body = parseJson(response.text);
	if (!body) {
		const raw = response.text.trim();
		return raw ? raw.slice(0, 300) : undefined;
	}
	const baseResp = asRecord(body.base_resp);
	if (baseResp && typeof baseResp.status_msg === "string" && baseResp.status_msg.trim()) {
		return baseResp.status_msg.trim();
	}
	if (typeof body.message === "string" && body.message.trim()) return body.message.trim();
	if (typeof body.detail === "string" && body.detail.trim()) return body.detail.trim();
	if (typeof body.error === "string" && body.error.trim()) return body.error.trim();
	const nestedError = asRecord(body.error);
	if (nestedError) {
		const message = asString(nestedError.message) ?? asString(nestedError.detail);
		if (message) return message;
	}
	if (typeof body.msg === "string" && body.msg.trim()) return body.msg.trim();
	if (typeof body.code === "string" && typeof body.message !== "string") return body.code;
	return undefined;
}

export function providerError(action: string, response: HttpResponse, extra?: string): ProviderError {
	const serverMessage = extra ?? extractServerMessage(response);
	const suffix = serverMessage ? `：${serverMessage}` : "";
	return new ProviderError(`${action}失败（HTTP ${response.status}）${suffix}`, response.status);
}

export async function requestOrThrow(
	http: HttpTransport,
	action: string,
	request: Parameters<HttpTransport["send"]>[0],
): Promise<HttpResponse> {
	const response = await http.send(request);
	if (response.status < 200 || response.status >= 300) {
		throw providerError(action, response);
	}
	return response;
}
