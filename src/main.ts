import { Notice, Plugin, WorkspaceLeaf } from "obsidian";
import { ObsidianHttpTransport } from "./core/obsidianHttp";
import { redactSecrets } from "./core/logging";
import { DEFAULT_SETTINGS, MAX_LOGS, normalizeSettings, type JxgVideoSettings, type LogLevel } from "./core/settings";
import { VideoGenerationView, VIEW_TYPE_JXG_AI_VIDEO } from "./ui/VideoView";
import { JxgVideoSettingsTab } from "./ui/SettingsTab";

export default class JxgAiVideoPlugin extends Plugin {
	settings: JxgVideoSettings = normalizeSettings(DEFAULT_SETTINGS);
	readonly http = new ObsidianHttpTransport();
	private readonly settingsChangeListeners = new Set<() => void>();

	async onload(): Promise<void> {
		await this.loadSettings();

		this.registerView(VIEW_TYPE_JXG_AI_VIDEO, (leaf: WorkspaceLeaf) => new VideoGenerationView(leaf, this));

		const ribbonEl = this.addRibbonIcon("video", "JXG 视频创作", () => {
			void this.activateView();
		});
		ribbonEl.addClass("jxg-ribbon-icon");

		this.addCommand({
			id: "open-video-generation-panel",
			name: "打开视频生成面板",
			callback: () => {
				void this.activateView();
			},
		});

		this.addSettingTab(new JxgVideoSettingsTab(this.app, this));
	}

	onunload(): void {
		this.settingsChangeListeners.clear();
	}

	async activateView(): Promise<void> {
		const { workspace } = this.app;
		const existing = workspace.getLeavesOfType(VIEW_TYPE_JXG_AI_VIDEO);
		let leaf: WorkspaceLeaf | null = existing[0] ?? null;
		if (!leaf) {
			leaf = workspace.getRightLeaf(false);
			if (!leaf) {
				new Notice("无法打开 JXG AI Video 面板：没有可用的侧边栏位置。");
				return;
			}
			await leaf.setViewState({ type: VIEW_TYPE_JXG_AI_VIDEO, active: true });
		}
		await workspace.revealLeaf(leaf);
	}

	async loadSettings(): Promise<void> {
		this.settings = normalizeSettings(await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.notifySettingsChange();
	}

	/** 订阅配置保存事件，供已打开的面板实时同步状态；返回取消订阅函数。 */
	onSettingsChange(listener: () => void): () => void {
		this.settingsChangeListeners.add(listener);
		return () => {
			this.settingsChangeListeners.delete(listener);
		};
	}

	private notifySettingsChange(): void {
		for (const listener of [...this.settingsChangeListeners]) {
			try {
				listener();
			} catch (error) {
				console.error("[JXG AI Video] 配置变更监听器执行失败", error);
			}
		}
	}

	/** 所有配置中的密钥，用于日志脱敏。 */
	secretValues(): string[] {
		return Object.values(this.settings.providers ?? {})
			.map((provider) => provider.apiKey)
			.filter((value): value is string => typeof value === "string" && value.trim().length > 0);
	}

	redact(text: string): string {
		return redactSecrets(text, this.secretValues());
	}

	addLog(level: LogLevel, message: string): void {
		const safeMessage = this.redact(message);
		const now = new Date();
		const pad = (value: number): string => String(value).padStart(2, "0");
		const time = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
		this.settings.logs.push({ time, level, message: safeMessage });
		if (this.settings.logs.length > MAX_LOGS) {
			this.settings.logs.splice(0, this.settings.logs.length - MAX_LOGS);
		}
		void this.saveSettings();
	}

	clearLogs(): void {
		this.settings.logs = [];
		void this.saveSettings();
	}
}
