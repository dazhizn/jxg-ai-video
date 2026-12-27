import { App, PluginSettingTab, Setting, setIcon } from "obsidian";
import type JxgAiVideoPlugin from "../main";
import { getAdapter } from "../core/adapters";
import { getProviderConfigStatus } from "../core/configStatus";
import { getModel, modelDefaultGroupedParams, PROVIDERS, type VideoModelSpec } from "../core/models";
import { normalizeFolderPath } from "../core/settings";

export class JxgVideoSettingsTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: JxgAiVideoPlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.addClass("jxg-settings");

		const heroStatusEl = this.renderHero(containerEl);
		this.renderProviders(containerEl, heroStatusEl);
		this.renderDefaults(containerEl);
		this.renderLogs(containerEl);
	}

	private updateHeroStatus(el: HTMLElement): void {
		const status = getProviderConfigStatus(this.plugin.settings);
		el.textContent = status.text;
		el.className = `jxg-settings-status jxg-settings-status-${status.tone}`;
	}

	private renderHero(containerEl: HTMLElement): HTMLElement {
		const manifest = this.plugin.manifest;
		const hero = containerEl.createDiv({ cls: "jxg-settings-hero" });
		const main = hero.createDiv({ cls: "jxg-settings-hero-main" });
		const icon = main.createDiv({ cls: "jxg-settings-hero-icon" });
		setIcon(icon, "video");
		const text = main.createDiv({ cls: "jxg-settings-hero-text" });
		text.createDiv({ cls: "jxg-settings-hero-title", text: manifest.name });
		text.createEl("p", {
			cls: "jxg-settings-hero-desc",
			text: "在 Obsidian 中生成 AI 视频，支持文生视频、图生视频与首尾帧生视频。",
		});
		const meta = hero.createDiv({ cls: "jxg-settings-hero-meta" });
		meta.createSpan({ cls: "jxg-settings-hero-version", text: `版本 ${manifest.version} · 作者 ${manifest.author}` });
		const statusEl = meta.createSpan({ cls: "jxg-settings-status jxg-settings-status-warn" });
		this.updateHeroStatus(statusEl);
		hero.createDiv({ cls: "jxg-settings-hero-divider" });
		hero.createEl("p", {
			cls: "jxg-settings-hint",
			text: "API Key 仅保存在本 Vault 的插件数据中，不会写入日志或上传到其他位置。",
		});
		return statusEl;
	}

	private attachRowIcon(setting: Setting, icon: string): void {
		const iconEl = createSpan({ cls: "jxg-row-icon" });
		setIcon(iconEl, icon);
		setting.nameEl.prepend(iconEl);
	}

	private createSectionHeading(containerEl: HTMLElement, text: string): void {
		const heading = new Setting(containerEl).setName(text).setHeading();
		heading.settingEl.addClass("jxg-settings-section-heading");
	}

	private renderProviders(containerEl: HTMLElement, heroStatusEl: HTMLElement): void {
		this.createSectionHeading(containerEl, "服务商配置");
		for (const provider of PROVIDERS) {
			const providerSettings = this.plugin.settings.providers[provider.id] ?? { apiKey: "", baseUrl: provider.defaultBaseUrl };
			if (!this.plugin.settings.providers[provider.id]) {
				this.plugin.settings.providers[provider.id] = providerSettings;
			}
			const card = containerEl.createDiv({ cls: "jxg-settings-card jxg-provider-card" });

			const head = card.createDiv({ cls: "jxg-provider-head" });
			const headText = head.createDiv({ cls: "jxg-provider-head-text" });
			headText.createDiv({ cls: "jxg-provider-name", text: provider.name });
			const docsLine = headText.createEl("p", { cls: "jxg-settings-hint jxg-provider-docs" });
			docsLine.appendText("官方文档：");
			docsLine.createEl("a", {
				text: "查看接口文档 ↗",
				attr: { href: provider.docsUrl, target: "_blank", rel: "noopener" },
			});
			const providerPill = head.createSpan({ cls: "jxg-settings-status jxg-provider-status" });
			const syncProviderPill = (): void => {
				const configured = Boolean(providerSettings.apiKey.trim());
				providerPill.textContent = configured ? "已配置" : "未配置";
				providerPill.className = `jxg-settings-status jxg-provider-status ${configured ? "jxg-settings-status-ok" : "jxg-settings-status-warn"}`;
			};
			syncProviderPill();

			const apiKeySetting = new Setting(card)
				.setClass("jxg-provider-row")
				.setName("API Key")
				.setDesc("以密码框显示；保存后长期有效，重启 Obsidian 仍保留。")
				.addText((text) => {
					text.inputEl.type = "password";
					text.inputEl.autocomplete = "off";
					text.inputEl.addClass("jxg-settings-input");
					text.setPlaceholder(provider.apiKeyPlaceholder);
					text.setValue(providerSettings.apiKey);
					text.onChange((value) => {
						providerSettings.apiKey = value.trim();
						void this.plugin.saveSettings();
						syncProviderPill();
						this.updateHeroStatus(heroStatusEl);
					});
				});
			this.attachRowIcon(apiKeySetting, "key-round");

			const baseUrlSetting = new Setting(card)
				.setClass("jxg-provider-row")
				.setName("服务地址")
				.setDesc(
					provider.id === "fal"
						? "fal Queue API 地址；图片上传固定使用 https://rest.fal.ai。"
						: provider.id === "zhipu"
							? "智谱开放平台地址，默认 https://open.bigmodel.cn/api/paas/v4（国际版可用 https://api.z.ai/api/paas/v4）。"
							: "默认国际站 https://api.minimax.io；国内站可改为 https://api.minimax.cn。",
				)
				.addText((text) => {
					text.inputEl.addClass("jxg-settings-input");
					text.inputEl.spellcheck = false;
					text.setPlaceholder(provider.defaultBaseUrl);
					text.setValue(providerSettings.baseUrl);
					text.onChange((value) => {
						providerSettings.baseUrl = value.trim() || provider.defaultBaseUrl;
						void this.plugin.saveSettings();
					});
				});
			this.attachRowIcon(baseUrlSetting, "globe");

			const testSetting = new Setting(card)
				.setClass("jxg-provider-row")
				.setName("连接测试")
				.setDesc("发起一次不创建生成任务的鉴权探测；可能产生极少量请求流量。");
			this.attachRowIcon(testSetting, "zap");
			const resultEl = card.createDiv({ cls: "jxg-test-result" });
			testSetting.addButton((button) => {
				button.buttonEl.addClass("jxg-settings-test-btn");
				button.setButtonText("测试连接").onClick(async () => {
					button.setDisabled(true);
					button.setButtonText("测试中…");
					resultEl.setText("正在连接…");
					resultEl.className = "jxg-test-result";
					try {
						const adapter = getAdapter(provider.id);
						if (!adapter) {
							resultEl.setText("未实现该服务商的适配器。");
							resultEl.className = "jxg-test-result jxg-test-fail";
							return;
						}
						const result = await adapter.testConnection({
							apiKey: providerSettings.apiKey,
							baseUrl: providerSettings.baseUrl,
							http: this.plugin.http,
							log: (message) => this.plugin.addLog("info", message),
						});
						resultEl.setText(result.message);
						resultEl.className = `jxg-test-result ${result.ok ? "jxg-test-ok" : "jxg-test-fail"}`;
						this.plugin.addLog(result.ok ? "info" : "warn", `${provider.name} 连接测试：${result.message}`);
					} catch (error) {
						const message = error instanceof Error ? error.message : String(error);
						resultEl.setText(`连接失败：${message}`);
						resultEl.className = "jxg-test-result jxg-test-fail";
					} finally {
						button.setDisabled(false);
						button.setButtonText("测试连接");
					}
				});
			});
		}
	}

	private renderDefaults(containerEl: HTMLElement): void {
		this.createSectionHeading(containerEl, "默认生成");

		new Setting(containerEl)
			.setName("默认模型")
			.setDesc("打开面板或切换生成方式时优先使用该模型。")
			.addDropdown((dropdown) => {
				for (const provider of PROVIDERS) {
					for (const model of provider.models) {
						dropdown.addOption(model.key, `${provider.name} · ${model.name}`);
					}
				}
				dropdown.setValue(this.plugin.settings.defaultModelKey);
				dropdown.onChange((value) => {
					if (!getModel(value)) return;
					this.plugin.settings.defaultModelKey = value;
					this.plugin.settings.activeModelKey = value;
					void this.plugin.saveSettings();
					this.display();
				});
			});

		new Setting(containerEl)
			.setName("视频保存目录")
			.setDesc("位于 Vault 内的相对目录，视频生成成功后自动保存到此处。")
			.addText((text) => {
				text.setPlaceholder("JXG-AI-Video");
				text.setValue(this.plugin.settings.saveFolder);
				text.onChange((value) => {
					this.plugin.settings.saveFolder = normalizeFolderPath(value) || "JXG-AI-Video";
					void this.plugin.saveSettings();
				});
			});

		const model = getModel(this.plugin.settings.defaultModelKey);
		if (!model) return;
		containerEl.createDiv({ cls: "jxg-settings-subheading", text: `默认生成参数 · ${model.name}` });
		this.renderModelDefaults(containerEl, model);
	}

	private renderModelDefaults(containerEl: HTMLElement, model: VideoModelSpec): void {
		const defaults = modelDefaultGroupedParams(model);
		const stored = this.plugin.settings.modelDefaults[model.key] ?? {};
		const save = (patch: Partial<typeof stored>): void => {
			this.plugin.settings.modelDefaults[model.key] = { ...this.plugin.settings.modelDefaults[model.key], ...patch };
			void this.plugin.saveSettings();
		};

		if (model.aspectRatios.length > 0) {
			new Setting(containerEl).setName("默认画幅比例").addDropdown((dropdown) => {
				for (const ratio of model.aspectRatios) dropdown.addOption(ratio, ratio);
				const value = stored.aspectRatio && model.aspectRatios.includes(stored.aspectRatio)
					? stored.aspectRatio
					: defaults.aspectRatio ?? model.aspectRatios[0];
				dropdown.setValue(value);
				dropdown.onChange((selected) => save({ aspectRatio: selected }));
			});
		}
		if (model.resolutions.length > 0) {
			new Setting(containerEl).setName("默认分辨率").addDropdown((dropdown) => {
				for (const resolution of model.resolutions) dropdown.addOption(resolution, resolution);
				const value = stored.resolution && model.resolutions.includes(stored.resolution)
					? stored.resolution
					: defaults.resolution ?? model.resolutions[0];
				dropdown.setValue(value);
				dropdown.onChange((selected) => save({ resolution: selected }));
			});
		}
		if (model.durationValues && model.durationValues.length > 0) {
			const durationValues = model.durationValues;
			new Setting(containerEl).setName("默认时长").addDropdown((dropdown) => {
				for (const seconds of durationValues) dropdown.addOption(String(seconds), `${seconds} 秒`);
				const value = stored.durationSeconds && durationValues.includes(stored.durationSeconds)
					? stored.durationSeconds
					: defaults.durationSeconds;
				dropdown.setValue(String(value));
				dropdown.onChange((selected) => save({ durationSeconds: Number(selected) }));
			});
		} else if (model.durationRange) {
			new Setting(containerEl)
				.setName(`默认时长（${model.durationRange.min}–${model.durationRange.max} 秒）`)
				.addText((text) => {
					text.inputEl.type = "number";
					text.inputEl.min = String(model.durationRange?.min ?? 1);
					text.inputEl.max = String(model.durationRange?.max ?? 60);
					const value = stored.durationSeconds && stored.durationSeconds >= model.durationRange!.min && stored.durationSeconds <= model.durationRange!.max
						? stored.durationSeconds
						: defaults.durationSeconds;
					text.setValue(String(value));
					text.onChange((raw) => {
						const parsed = Number(raw);
						if (!Number.isFinite(parsed)) return;
						const min = model.durationRange?.min ?? 1;
						const max = model.durationRange?.max ?? 60;
						save({ durationSeconds: Math.min(max, Math.max(min, Math.round(parsed))) });
					});
				});
		}
		if (model.supportsAudioToggle) {
			new Setting(containerEl).setName("默认生成音频").addToggle((toggle) => {
				const value = typeof stored.generateAudio === "boolean" ? stored.generateAudio : defaults.generateAudio;
				toggle.setValue(value);
				toggle.onChange((checked) => save({ generateAudio: checked }));
			});
		}
	}

	private renderLogs(containerEl: HTMLElement): void {
		this.createSectionHeading(containerEl, "日志与错误记录");
		const toolbar = containerEl.createDiv({ cls: "jxg-log-toolbar" });
		const clearBtn = toolbar.createEl("button", { text: "清空日志" });
		clearBtn.addEventListener("click", () => {
			this.plugin.clearLogs();
			this.display();
		});
		const logs = [...this.plugin.settings.logs].reverse();
		if (logs.length === 0) {
			containerEl.createDiv({ cls: "jxg-settings-hint", text: "暂无日志。" });
			return;
		}
		const list = containerEl.createDiv({ cls: "jxg-log-list" });
		for (const entry of logs.slice(0, 80)) {
			const row = list.createDiv({ cls: `jxg-log-entry jxg-log-${entry.level}` });
			row.createSpan({ cls: "jxg-log-time", text: entry.time });
			row.createSpan({ cls: "jxg-log-message", text: entry.message });
		}
	}
}
