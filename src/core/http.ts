export interface HttpRequest {
	url: string;
	method: "GET" | "POST" | "PUT";
	headers?: Record<string, string>;
	body?: string | ArrayBuffer;
	/** 超时时间（毫秒），默认 120 秒 */
	timeoutMs?: number;
	signal?: AbortSignal;
}

export interface HttpResponse {
	status: number;
	headers: Record<string, string>;
	text: string;
	bytes: ArrayBuffer;
}

export interface HttpTransport {
	send(request: HttpRequest): Promise<HttpResponse>;
}

export class HttpTimeoutError extends Error {
	constructor(url: string, timeoutMs: number) {
		super(`请求超时（${Math.round(timeoutMs / 1000)} 秒）：${safeHost(url)}`);
		this.name = "HttpTimeoutError";
	}
}

export function safeHost(url: string): string {
	try {
		return new URL(url).host;
	} catch {
		return "无效地址";
	}
}

export function parseJsonBody(response: HttpResponse): unknown {
	if (!response.text) return null;
	try {
		return JSON.parse(response.text) as unknown;
	} catch {
		return null;
	}
}

export function headerValue(response: HttpResponse, name: string): string | undefined {
	const target = name.toLowerCase();
	for (const [key, value] of Object.entries(response.headers)) {
		if (key.toLowerCase() === target) return value;
	}
	return undefined;
}

export function sleepWithAbort(milliseconds: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(createAbortError());
			return;
		}
		const timer = window.setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, milliseconds);
		const onAbort = (): void => {
			window.clearTimeout(timer);
			reject(createAbortError());
		};
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

export function createAbortError(): Error {
	const error = new Error("已取消");
	error.name = "AbortError";
	return error;
}
