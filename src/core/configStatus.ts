import { PROVIDERS } from "./models";
import type { JxgVideoSettings } from "./settings";

export type ProviderConfigTone = "warn" | "info" | "ok";

export interface ProviderConfigStatus {
	/** 已填写非空 API Key 的服务商数量 */
	count: number;
	total: number;
	tone: ProviderConfigTone;
	/** 设置页品牌头与视频面板徽章共用的状态文案 */
	text: string;
}

/**
 * 全局服务商配置状态：设置页顶部胶囊与视频面板徽章共用同一套计算与文案，
 * 避免两处显示的已配置数量不一致。
 */
export function getProviderConfigStatus(settings: JxgVideoSettings): ProviderConfigStatus {
	const total = PROVIDERS.length;
	const count = PROVIDERS.filter((provider) => Boolean(settings.providers?.[provider.id]?.apiKey?.trim())).length;
	if (count === 0) {
		return { count, total, tone: "warn", text: "尚未配置 API" };
	}
	return {
		count,
		total,
		tone: count === total ? "ok" : "info",
		text: `已配置 ${count}/${total} 个服务商`,
	};
}

/** 供 UI 使用的状态样式后缀（warn / info / ok）。 */
export function providerConfigToneClass(tone: ProviderConfigTone): string {
	return `is-${tone}`;
}
