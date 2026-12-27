import { requestUrl } from "obsidian";
import type { HttpRequest, HttpResponse, HttpTransport } from "./http";
import { HttpTimeoutError, createAbortError } from "./http";

/** 基于 Obsidian requestUrl 的传输实现：不抛 HTTP 状态异常，由适配器判断状态码。 */
export class ObsidianHttpTransport implements HttpTransport {
	async send(request: HttpRequest): Promise<HttpResponse> {
		if (request.signal?.aborted) throw createAbortError();
		const timeoutMs = request.timeoutMs ?? 120_000;
		let timer: number | undefined;
		const timeout = new Promise<never>((_, reject) => {
			timer = window.setTimeout(() => reject(new HttpTimeoutError(request.url, timeoutMs)), timeoutMs);
		});
		try {
			const response = await Promise.race([
				requestUrl({
					url: request.url,
					method: request.method,
					headers: request.headers,
					body: request.body,
					throw: false,
				}),
				timeout,
			]);
			if (request.signal?.aborted) throw createAbortError();
			return {
				status: response.status,
				headers: response.headers ?? {},
				text: typeof response.text === "string" ? response.text : "",
				bytes: response.arrayBuffer ?? new ArrayBuffer(0),
			};
		} catch (error) {
			if (error instanceof HttpTimeoutError || (error as Error)?.name === "AbortError") throw error;
			throw new Error(`网络请求失败：${error instanceof Error ? error.message : String(error)}`);
		} finally {
			if (timer !== undefined) window.clearTimeout(timer);
		}
	}
}
