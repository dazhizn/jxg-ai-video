import { describe, expect, it } from "vitest";
import { getProviderConfigStatus, providerConfigToneClass } from "../src/core/configStatus";
import { DEFAULT_SETTINGS, type JxgVideoSettings } from "../src/core/settings";

function withKeys(keys: { zhipu?: string; minimax?: string; fal?: string }): JxgVideoSettings {
	const settings: JxgVideoSettings = {
		...DEFAULT_SETTINGS,
		providers: {
			zhipu: { ...DEFAULT_SETTINGS.providers.zhipu, apiKey: keys.zhipu ?? "" },
			minimax: { ...DEFAULT_SETTINGS.providers.minimax, apiKey: keys.minimax ?? "" },
			fal: { ...DEFAULT_SETTINGS.providers.fal, apiKey: keys.fal ?? "" },
		},
	};
	return settings;
}

describe("全局服务商配置状态", () => {
	it("全部为空时为警示状态「尚未配置 API」", () => {
		const status = getProviderConfigStatus(withKeys({}));
		expect(status).toEqual({ count: 0, total: 3, tone: "warn", text: "尚未配置 API" });
		expect(providerConfigToneClass(status.tone)).toBe("is-warn");
	});

	it("部分配置时按比例显示已配置数量", () => {
		const one = getProviderConfigStatus(withKeys({ zhipu: "key-1" }));
		expect(one).toEqual({ count: 1, total: 3, tone: "info", text: "已配置 1/3 个服务商" });
		expect(providerConfigToneClass(one.tone)).toBe("is-info");

		const two = getProviderConfigStatus(withKeys({ zhipu: "key-1", minimax: "key-2" }));
		expect(two.count).toBe(2);
		expect(two.text).toBe("已配置 2/3 个服务商");
		expect(two.tone).toBe("info");
	});

	it("全部配置时为成功状态", () => {
		const status = getProviderConfigStatus(withKeys({ zhipu: "k1", minimax: "k2", fal: "k3" }));
		expect(status).toEqual({ count: 3, total: 3, tone: "ok", text: "已配置 3/3 个服务商" });
		expect(providerConfigToneClass(status.tone)).toBe("is-ok");
	});

	it("仅含空白的 Key 不计入已配置", () => {
		const status = getProviderConfigStatus(withKeys({ zhipu: "   ", minimax: "k2" }));
		expect(status.count).toBe(1);
		expect(status.text).toBe("已配置 1/3 个服务商");
	});
});
