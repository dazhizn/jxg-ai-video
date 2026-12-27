import { falAdapter } from "./fal";
import { minimaxAdapter } from "./minimax";
import { zhipuAdapter } from "./zhipu";
import type { ProviderAdapter } from "./types";

const ADAPTERS: Record<string, ProviderAdapter> = {
	zhipu: zhipuAdapter,
	minimax: minimaxAdapter,
	fal: falAdapter,
};

export function getAdapter(providerId: string): ProviderAdapter | undefined {
	return ADAPTERS[providerId];
}

export type {
	DownloadResult,
	PollResult,
	ProviderAdapter,
	ProviderContext,
	SubmitResult,
	TaskHandle,
	TestResult,
} from "./types";
