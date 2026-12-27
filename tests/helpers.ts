import type { HttpRequest, HttpResponse, HttpTransport } from "../src/core/http";
import type { FrameImageInput } from "../src/core/types";

export class FakeTransport implements HttpTransport {
	readonly requests: HttpRequest[] = [];
	private index = 0;

	constructor(private readonly handler: (request: HttpRequest, index: number) => HttpResponse | Promise<HttpResponse>) {}

	async send(request: HttpRequest): Promise<HttpResponse> {
		const current = this.index;
		this.index += 1;
		this.requests.push(request);
		return await this.handler(request, current);
	}
}

export function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): HttpResponse {
	const text = JSON.stringify(body);
	return {
		status,
		headers: { "content-type": "application/json", ...headers },
		text,
		bytes: new TextEncoder().encode(text).buffer as ArrayBuffer,
	};
}

export function textResponse(status: number, text: string, headers: Record<string, string> = {}): HttpResponse {
	return {
		status,
		headers,
		text,
		bytes: new TextEncoder().encode(text).buffer as ArrayBuffer,
	};
}

export function binaryResponse(status: number, bytes: Uint8Array, headers: Record<string, string> = {}): HttpResponse {
	const copy = new Uint8Array(bytes);
	return { status, headers, text: "", bytes: copy.buffer };
}

export function makeFrame(options: {
	name?: string;
	mimeType?: FrameImageInput["mimeType"];
	size?: number;
	width?: number;
	height?: number;
	fill?: number;
} = {}): FrameImageInput {
	const size = options.size ?? 1024;
	const bytes = new Uint8Array(size);
	bytes.fill(options.fill ?? 7);
	return {
		name: options.name ?? "frame.png",
		mimeType: options.mimeType ?? "image/png",
		bytes: bytes.buffer,
		width: options.width ?? 1024,
		height: options.height ?? 576,
	};
}
