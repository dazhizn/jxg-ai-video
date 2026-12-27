import { App, ItemView, Modal, Notice, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import type JxgAiVideoPlugin from "../main";
import { getProviderConfigStatus, providerConfigToneClass } from "../core/configStatus";
import { runGeneration } from "../core/generationService";
import {
	getModel,
	getProvider,
	listModels,
	modeLabel,
	modelDefaultGroupedParams,
	modelsForMode,
	PROVIDERS,
	type DurationRange,
	type VideoModelSpec,
} from "../core/models";
import type { ModelDefaults } from "../core/settings";
import { normalizeFolderPath } from "../core/settings";
import {
	addResultRecord,
	formatDuration,
	formatResultTime,
	mergeResultRecords,
	modeShortLabel,
	removeResultRecord,
	RESULT_FILE_PATTERN,
	type GenerationResultRecord,
	type ResultItem,
	type ScannedVideoFile,
} from "../core/results";
import {
	errorMessage,
	isAbortError,
	ValidationError,
	type FrameImageInput,
	type GenerationMode,
	type GenerationStatus,
	type SavedVideo,
} from "../core/types";
import { validateGenerationInput } from "../core/validation";
import { listVaultImages, readFrameFromVault, saveVideoToVault } from "../core/vaultMedia";
import { ConfirmDeleteModal, ResultPreviewModal } from "./ResultPreviewModal";

export const VIEW_TYPE_JXG_AI_VIDEO = "jxg-ai-video-view";

interface ViewParams {
	aspectRatio?: string;
	resolution?: string;
	durationSeconds: number;
	generateAudio: boolean;
}

/** 新生成视频时写入结果记录的元数据。 */
interface ResultMeta {
	mode: GenerationMode;
	modelName: string;
	providerName: string;
	prompt: string;
}

interface ChipOption {
	value: string;
	label: string;
}

/** 模型下拉选项中展示的能力摘要（全部来自模型规格，不写死）。 */
function modelMetaSummary(model: VideoModelSpec): string {
	const parts: string[] = [];
	if (model.durationValues && model.durationValues.length > 0) {
		parts.push(`${model.durationValues.join(" / ")} 秒`);
	} else if (model.durationRange) {
		parts.push(`${model.durationRange.min}–${model.durationRange.max} 秒`);
	}
	if (model.resolutions.length > 0) parts.push(model.resolutions.join(" / "));
	if (model.aspectRatios.length > 0) parts.push(model.aspectRatios.join(" / "));
	return parts.join(" · ");
}

class ImagePickerModal extends Modal {
	private query = "";
	private gridEl!: HTMLElement;
	private countEl!: HTMLElement;

	constructor(
		app: App,
		private readonly onChoose: (file: TFile) => void,
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass("jxg-picker-shell");
		this.titleEl.setText("选择 Vault 图片");
		const body = this.contentEl;
		body.addClass("jxg-picker-modal");

		const toolbar = body.createDiv({ cls: "jxg-picker-toolbar" });
		const searchWrap = toolbar.createDiv({ cls: "jxg-picker-search-wrap" });
		const searchIcon = searchWrap.createSpan({ cls: "jxg-picker-search-icon" });
		setIcon(searchIcon, "search");
		const search = searchWrap.createEl("input", {
			cls: "jxg-picker-search",
			attr: { type: "search", placeholder: "搜索图片名称或路径…", spellcheck: "false" },
		});
		this.countEl = toolbar.createSpan({ cls: "jxg-picker-count" });

		search.addEventListener("input", () => {
			this.query = search.value.trim().toLowerCase();
			this.renderGrid();
		});
		search.addEventListener("keydown", (event) => {
			if (event.key !== "Enter") return;
			event.preventDefault();
			this.gridEl.querySelector<HTMLButtonElement>(".jxg-picker-item")?.click();
		});

		this.gridEl = body.createDiv({ cls: "jxg-picker-grid" });
		this.renderGrid();
		window.setTimeout(() => search.focus(), 0);
	}

	private renderGrid(): void {
		this.gridEl.empty();
		const files = listVaultImages(this.app).filter((file) =>
			this.query.length === 0 ? true : file.path.toLowerCase().includes(this.query),
		);
		this.countEl.setText(`${files.length} 张`);
		if (files.length === 0) {
			const empty = this.gridEl.createDiv({ cls: "jxg-picker-empty" });
			const emptyIcon = empty.createDiv({ cls: "jxg-picker-empty-icon" });
			setIcon(emptyIcon, "image");
			empty.createDiv({ text: this.query ? "没有匹配的图片" : "Vault 中还没有可用图片" });
			empty.createDiv({
				cls: "jxg-picker-empty-sub",
				text: "支持 PNG / JPG / WebP，可调整搜索关键词或先向 Vault 添加图片。",
			});
			return;
		}
		for (const file of files.slice(0, 300)) {
			const item = this.gridEl.createEl("button", {
				cls: "jxg-picker-item",
				attr: { type: "button", title: file.path, "aria-label": `选择图片 ${file.name}` },
			});
			const thumbWrap = item.createDiv({ cls: "jxg-picker-thumb-wrap" });
			const img = thumbWrap.createEl("img", { cls: "jxg-picker-thumb" });
			img.src = this.app.vault.adapter.getResourcePath(file.path);
			img.loading = "lazy";
			img.alt = file.name;
			item.createDiv({ cls: "jxg-picker-name", text: file.name });
			item.addEventListener("click", () => {
				this.onChoose(file);
				this.close();
			});
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class VideoGenerationView extends ItemView {
	private mode: GenerationMode = "text";
	private prompt = "";
	private firstFile?: TFile;
	private lastFile?: TFile;
	private firstFrame?: FrameImageInput;
	private lastFrame?: FrameImageInput;
	private firstPreviewUrl?: string;
	private lastPreviewUrl?: string;
	private modelKey = "";
	private params: ViewParams = { durationSeconds: 6, generateAudio: false };
	private status: GenerationStatus = { phase: "idle", message: "填写提示词与参数后点击「生成视频」。" };
	private running = false;
	private controller?: AbortController;
	private results: ResultItem[] = [];

	private statusBoxEl?: HTMLElement;
	private statusLabelEl?: HTMLElement;
	private taskIdEl?: HTMLElement;
	private resultEl?: HTMLElement;
	private generateBtn?: HTMLButtonElement;
	private cancelBtn?: HTMLButtonElement;

	private apiBadgeEl?: HTMLButtonElement;
	private apiBadgeIconEl?: HTMLElement;
	private apiBadgeTextEl?: HTMLElement;
	private settingsUnsub?: () => void;

	private modelMenuOpen = false;
	private modelMenuEl?: HTMLElement;
	private modelTriggerEl?: HTMLButtonElement;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly plugin: JxgAiVideoPlugin,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_JXG_AI_VIDEO;
	}

	getDisplayText(): string {
		return "JXG AI Video";
	}

	getIcon(): string {
		return "video";
	}

	async onOpen(): Promise<void> {
		this.contentEl.addClass("jxg-video-view");
		this.registerDomEvent(document, "pointerdown", (event) => {
			if (!this.modelMenuOpen) return;
			const target = event.target as Node | null;
			if (target && this.modelMenuEl?.contains(target)) return;
			if (target && this.modelTriggerEl?.contains(target)) return;
			this.closeModelMenu();
		});
		this.registerDomEvent(document, "keydown", (event) => {
			if (event.key === "Escape" && this.modelMenuOpen) {
				event.preventDefault();
				this.closeModelMenu();
			}
		});
		this.initModel();
		this.results = this.buildResultList();
		this.renderAll();
		this.settingsUnsub?.();
		this.settingsUnsub = this.plugin.onSettingsChange(() => this.syncApiBadge());
	}

	async onClose(): Promise<void> {
		this.settingsUnsub?.();
		this.settingsUnsub = undefined;
		this.apiBadgeEl = undefined;
		this.apiBadgeIconEl = undefined;
		this.apiBadgeTextEl = undefined;
		this.controller?.abort();
		this.revokePreviews();
	}

	private currentModel(): VideoModelSpec | undefined {
		return getModel(this.modelKey);
	}

	private initModel(): void {
		const models = modelsForMode(this.mode);
		const saved = getModel(this.plugin.settings.activeModelKey);
		const preferred = saved && saved.modes.includes(this.mode) ? saved : models[0];
		this.modelKey = preferred?.key ?? "";
		this.loadParamsFromModel();
	}

	private loadParamsFromModel(): void {
		const model = this.currentModel();
		if (!model) {
			this.params = { durationSeconds: 6, generateAudio: false };
			return;
		}
		const defaults = modelDefaultGroupedParams(model);
		const stored: ModelDefaults = this.plugin.settings.modelDefaults[model.key] ?? {};
		const storedAspect = stored.aspectRatio && model.aspectRatios.includes(stored.aspectRatio)
			? stored.aspectRatio
			: undefined;
		const storedResolution = stored.resolution && model.resolutions.includes(stored.resolution)
			? stored.resolution
			: undefined;
		let duration = defaults.durationSeconds;
		if (typeof stored.durationSeconds === "number" && Number.isInteger(stored.durationSeconds)) {
			const valid = model.durationValues
				? model.durationValues.includes(stored.durationSeconds)
				: model.durationRange
					? stored.durationSeconds >= model.durationRange.min && stored.durationSeconds <= model.durationRange.max
					: false;
			if (valid) duration = stored.durationSeconds;
		}
		const generateAudio = model.supportsAudioToggle && typeof stored.generateAudio === "boolean"
			? stored.generateAudio
			: defaults.generateAudio;
		this.params = {
			aspectRatio: model.aspectRatios.length > 0 ? (storedAspect ?? defaults.aspectRatio) : undefined,
			resolution: model.resolutions.length > 0 ? (storedResolution ?? defaults.resolution) : undefined,
			durationSeconds: duration,
			generateAudio,
		};
	}

	private persistParams(): void {
		const model = this.currentModel();
		if (!model) return;
		this.plugin.settings.modelDefaults[model.key] = {
			aspectRatio: this.params.aspectRatio,
			resolution: this.params.resolution,
			durationSeconds: this.params.durationSeconds,
			generateAudio: this.params.generateAudio,
		};
		void this.plugin.saveSettings();
	}

	private setModel(key: string): void {
		const model = getModel(key);
		if (!model || !model.modes.includes(this.mode)) return;
		this.closeModelMenu();
		this.modelKey = key;
		this.plugin.settings.activeModelKey = key;
		void this.plugin.saveSettings();
		this.loadParamsFromModel();
		this.renderAll();
	}

	private setMode(mode: GenerationMode): void {
		if (this.running || this.mode === mode) return;
		this.closeModelMenu();
		this.mode = mode;
		const current = this.currentModel();
		if (!current || !current.modes.includes(mode)) {
			const defaultModel = getModel(this.plugin.settings.defaultModelKey);
			const candidate = defaultModel && defaultModel.modes.includes(mode) ? defaultModel : modelsForMode(mode)[0];
			if (candidate) {
				this.modelKey = candidate.key;
				this.plugin.settings.activeModelKey = candidate.key;
				void this.plugin.saveSettings();
			}
			this.loadParamsFromModel();
		}
		if (mode === "text") {
			this.clearFrame("first");
			this.clearFrame("last");
		} else if (mode === "image") {
			this.clearFrame("last");
		}
		this.renderAll();
	}

	private revokePreviews(): void {
		if (this.firstPreviewUrl) URL.revokeObjectURL(this.firstPreviewUrl);
		if (this.lastPreviewUrl) URL.revokeObjectURL(this.lastPreviewUrl);
		this.firstPreviewUrl = undefined;
		this.lastPreviewUrl = undefined;
	}

	private clearFrame(which: "first" | "last"): void {
		if (which === "first") {
			if (this.firstPreviewUrl) URL.revokeObjectURL(this.firstPreviewUrl);
			this.firstPreviewUrl = undefined;
			this.firstFile = undefined;
			this.firstFrame = undefined;
		} else {
			if (this.lastPreviewUrl) URL.revokeObjectURL(this.lastPreviewUrl);
			this.lastPreviewUrl = undefined;
			this.lastFile = undefined;
			this.lastFrame = undefined;
		}
	}

	private chooseFrame(which: "first" | "last"): void {
		if (this.running) return;
		new ImagePickerModal(this.app, (file) => {
			void this.loadFrame(which, file);
		}).open();
	}

	private async loadFrame(which: "first" | "last", file: TFile): Promise<void> {
		try {
			const frame = await readFrameFromVault(this.app, file);
			const url = URL.createObjectURL(new Blob([frame.bytes], { type: frame.mimeType }));
			if (which === "first") {
				if (this.firstPreviewUrl) URL.revokeObjectURL(this.firstPreviewUrl);
				this.firstPreviewUrl = url;
				this.firstFile = file;
				this.firstFrame = frame;
			} else {
				if (this.lastPreviewUrl) URL.revokeObjectURL(this.lastPreviewUrl);
				this.lastPreviewUrl = url;
				this.lastFile = file;
				this.lastFrame = frame;
			}
			this.renderAll();
		} catch (error) {
			new Notice(`读取图片失败：${errorMessage(error)}`);
			this.plugin.addLog("error", `读取图片失败（${file.path}）：${errorMessage(error)}`);
		}
	}

	private openPluginSettings(): void {
		const appWithSetting = this.app as App & {
			setting?: { open(): void; openTabById(id: string): void };
		};
		appWithSetting.setting?.open();
		appWithSetting.setting?.openTabById(this.plugin.manifest.id);
	}

	/** 与设置页顶部胶囊共用同一状态来源，配置保存后原地更新，不重绘整个面板。 */
	private syncApiBadge(): void {
		const badge = this.apiBadgeEl;
		const textEl = this.apiBadgeTextEl;
		const iconEl = this.apiBadgeIconEl;
		if (!badge || !textEl || !iconEl) return;
		const status = getProviderConfigStatus(this.plugin.settings);
		for (const tone of ["warn", "info", "ok"] as const) {
			badge.classList.remove(providerConfigToneClass(tone));
		}
		badge.classList.add(providerConfigToneClass(status.tone));
		textEl.setText(status.text);

		const model = this.currentModel();
		const hasModelKey = model ? Boolean(this.plugin.settings.providers?.[model.providerId]?.apiKey?.trim()) : false;
		let tip = "点击打开 API 设置";
		if (status.count === 0) {
			tip = "尚未配置任何服务商的 API Key，点击去设置";
		} else if (model && !hasModelKey) {
			const providerName = getProvider(model.providerId)?.name ?? model.providerId;
			tip = `当前模型所属服务商（${providerName}）尚未配置 API Key，点击去设置`;
		}
		badge.setAttribute("title", tip);
		badge.setAttribute("aria-label", `${status.text}，${tip}`);
		if (iconEl.dataset.statusTone !== status.tone) {
			iconEl.dataset.statusTone = status.tone;
			iconEl.empty();
			setIcon(iconEl, status.tone === "warn" ? "shield-alert" : "shield-check");
		}
	}

	private closeModelMenu(): void {
		if (!this.modelMenuOpen && !this.modelMenuEl) return;
		this.modelMenuOpen = false;
		this.modelMenuEl?.remove();
		this.modelMenuEl = undefined;
		if (this.modelTriggerEl) {
			this.modelTriggerEl.classList.remove("is-open");
			this.modelTriggerEl.setAttr("aria-expanded", "false");
		}
	}

	private toggleModelMenu(field: HTMLElement, trigger: HTMLButtonElement, modeModels: readonly VideoModelSpec[]): void {
		if (this.running) return;
		if (this.modelMenuOpen) {
			this.closeModelMenu();
			return;
		}
		this.modelMenuOpen = true;
		trigger.classList.add("is-open");
		trigger.setAttr("aria-expanded", "true");
		const menu = field.createDiv({ cls: "jxg-model-menu", attr: { role: "listbox", "aria-label": "选择视频模型" } });
		this.modelMenuEl = menu;
		this.modelTriggerEl = trigger;
		trigger.insertAdjacentElement("afterend", menu);

		for (const providerSpec of PROVIDERS) {
			const providerModels = modeModels.filter((item) => item.providerId === providerSpec.id);
			if (providerModels.length === 0) continue;
			menu.createDiv({ cls: "jxg-model-group", text: providerSpec.name });
			for (const item of providerModels) {
				const selected = item.key === this.modelKey;
				const option = menu.createEl("button", {
					cls: `jxg-model-option${selected ? " is-selected" : ""}`,
					attr: { type: "button", role: "option", "aria-selected": String(selected) },
				});
				const top = option.createDiv({ cls: "jxg-model-option-top" });
				top.createSpan({ cls: "jxg-model-option-name", text: item.name });
				if (selected) {
					const check = top.createSpan({ cls: "jxg-model-option-check" });
					setIcon(check, "check");
				}
				const meta = modelMetaSummary(item);
				if (meta) {
					option.createDiv({ cls: "jxg-model-option-meta", text: meta, attr: { title: meta } });
				}
				option.addEventListener("click", () => {
					this.modelMenuOpen = false;
					this.modelMenuEl = undefined;
					this.setModel(item.key);
				});
			}
		}
	}

	private renderAll(): void {
		const root = this.contentEl;
		root.empty();
		root.addClass("jxg-video-view");
		this.modelMenuOpen = false;
		this.modelMenuEl = undefined;
		this.modelTriggerEl = undefined;
		this.statusBoxEl = undefined;
		this.statusLabelEl = undefined;
		this.taskIdEl = undefined;
		this.resultEl = undefined;
		this.generateBtn = undefined;
		this.cancelBtn = undefined;
		this.apiBadgeEl = undefined;
		this.apiBadgeIconEl = undefined;
		this.apiBadgeTextEl = undefined;

		const shell = root.createDiv({ cls: "jxg-shell" });

		const top = shell.createDiv({ cls: "jxg-top" });
		const header = top.createDiv({ cls: "jxg-header" });
		const brand = header.createDiv({ cls: "jxg-brand" });
		const brandIcon = brand.createDiv({ cls: "jxg-brand-icon" });
		setIcon(brandIcon, "video");
		const brandText = brand.createDiv({ cls: "jxg-brand-text" });
		brandText.createDiv({ cls: "jxg-title", text: "JXG AI Video" });
		brandText.createDiv({ cls: "jxg-subtitle", text: "文生视频 · 图生视频 · 首尾帧生视频" });
		const gearBtn = header.createEl("button", {
			cls: "clickable-icon jxg-settings-btn",
			attr: { type: "button", "aria-label": "打开插件设置", title: "打开插件设置" },
		});
		setIcon(gearBtn, "settings");
		gearBtn.addEventListener("click", () => this.openPluginSettings());

		const model = this.currentModel();
		if (!model) {
			shell.createDiv({ cls: "jxg-notice jxg-notice-warning", text: "没有可用的视频模型。" });
			return;
		}
		const provider = getProvider(model.providerId);
		const badges = top.createDiv({ cls: "jxg-badges" });
		const modelBadge = badges.createSpan({
			cls: "jxg-badge jxg-badge-model",
			attr: { title: `当前模型：${model.name}（${provider?.name ?? model.providerId}）` },
		});
		setIcon(modelBadge.createSpan({ cls: "jxg-badge-icon" }), "cpu");
		modelBadge.createSpan({ text: `模型：${model.name}` });
		const apiBadge = badges.createEl("button", {
			cls: "jxg-badge jxg-badge-api",
			attr: { type: "button" },
		});
		this.apiBadgeEl = apiBadge;
		this.apiBadgeIconEl = apiBadge.createSpan({ cls: "jxg-badge-icon" });
		this.apiBadgeTextEl = apiBadge.createSpan();
		apiBadge.addEventListener("click", () => this.openPluginSettings());
		this.syncApiBadge();

		// 生成方式
		const tabs = shell.createDiv({ cls: "jxg-mode-tabs", attr: { role: "tablist", "aria-label": "生成方式" } });
		for (const mode of ["text", "image", "first_last"] as const) {
			const active = this.mode === mode;
			const btn = tabs.createEl("button", {
				cls: `jxg-mode-tab${active ? " is-active" : ""}`,
				text: modeLabel(mode),
				attr: { type: "button", role: "tab", "aria-selected": String(active) },
			});
			btn.disabled = this.running;
			btn.addEventListener("click", () => this.setMode(mode));
		}

		// 素材区
		if (this.mode !== "text") {
			const frames = shell.createDiv({ cls: "jxg-frames" });
			if (this.mode === "image") {
				this.renderFramePicker(frames, "first", "首帧图片", "图生视频以这张图片作为第一帧");
			} else {
				this.renderFramePicker(frames, "first", "首帧图片", "视频从这张图片开始");
				this.renderFramePicker(frames, "last", "尾帧图片", "视频在这张图片结束");
			}
		}

		// 提示词
		const promptCard = shell.createDiv({ cls: "jxg-card jxg-prompt-card" });
		const promptHeader = promptCard.createDiv({ cls: "jxg-label-row" });
		promptHeader.createEl("label", { cls: "jxg-label", text: "视频提示词" });
		const counter = promptHeader.createSpan({ cls: "jxg-counter" });
		const updateCounter = (): void => {
			const length = this.prompt.trim().length;
			counter.setText(`${length} / ${model.promptMaxChars}`);
			counter.classList.toggle("is-near", length >= model.promptMaxChars * 0.9 && length <= model.promptMaxChars);
			counter.classList.toggle("is-over", length > model.promptMaxChars);
		};
		const textarea = promptCard.createEl("textarea", {
			cls: "jxg-prompt",
			attr: {
				rows: "5",
				placeholder: this.mode === "text"
					? "描述画面主体、动作、镜头运动、风格与声音…"
					: this.mode === "image"
						? "描述画面中的主体如何运动；部分模型可留空…"
						: "描述从首帧到尾帧的变化过程与镜头运动…",
			},
		});
		textarea.value = this.prompt;
		textarea.disabled = this.running;
		updateCounter();
		textarea.addEventListener("input", () => {
			this.prompt = textarea.value;
			updateCounter();
		});

		// 模型与参数
		const paramsSection = shell.createDiv({ cls: "jxg-card jxg-params" });
		paramsSection.createDiv({ cls: "jxg-card-title", text: "模型与参数" });

		const modeModels = modelsForMode(this.mode);
		const modelField = paramsSection.createDiv({ cls: "jxg-field jxg-model-field" });
		modelField.createSpan({ cls: "jxg-label", text: "模型" });
		const modelTrigger = modelField.createEl("button", {
			cls: "jxg-model-trigger",
			attr: { type: "button", "aria-haspopup": "listbox", "aria-expanded": "false" },
		});
		this.modelTriggerEl = modelTrigger;
		modelTrigger.disabled = this.running;
		const triggerText = modelTrigger.createSpan({ cls: "jxg-model-trigger-text" });
		triggerText.createSpan({ cls: "jxg-model-trigger-name", text: model.name });
		triggerText.createSpan({ cls: "jxg-model-trigger-provider", text: provider?.name ?? model.providerId });
		modelTrigger.createSpan({ cls: "jxg-chevron", attr: { "aria-hidden": "true" } });
		modelTrigger.addEventListener("click", () => this.toggleModelMenu(modelField, modelTrigger, modeModels));
		modelField.createDiv({ cls: "jxg-model-desc", text: model.description });

		const grid = paramsSection.createDiv({ cls: "jxg-param-grid" });

		if (model.aspectRatios.length > 0) {
			this.renderChipField(
				grid,
				"画幅比例",
				model.aspectRatios.map((value) => ({ value, label: value })),
				this.params.aspectRatio ?? "",
				(value) => {
					this.params.aspectRatio = value;
					this.persistParams();
				},
			);
		}
		if (model.resolutions.length > 0) {
			this.renderChipField(
				grid,
				"分辨率",
				model.resolutions.map((value) => ({ value, label: value })),
				this.params.resolution ?? "",
				(value) => {
					this.params.resolution = value;
					this.persistParams();
				},
			);
		}
		const durationOptions: ChipOption[] = (model.durationValues ?? []).map((seconds) => ({
			value: String(seconds),
			label: `${seconds} 秒`,
		}));
		if (durationOptions.length > 0) {
			if (durationOptions.length <= 6) {
				this.renderChipField(
					grid,
					"视频时长",
					durationOptions,
					String(this.params.durationSeconds),
					(value) => {
						this.params.durationSeconds = Number(value);
						this.persistParams();
					},
				);
			} else {
				this.renderSelectField(
					grid,
					"视频时长",
					durationOptions,
					String(this.params.durationSeconds),
					(value) => {
						this.params.durationSeconds = Number(value);
						this.persistParams();
					},
				);
			}
		} else if (model.durationRange) {
			this.renderDurationRangeField(
				grid,
				model.durationRange,
				this.params.durationSeconds,
				(value) => {
					this.params.durationSeconds = value;
					this.persistParams();
				},
			);
		}

		if (model.supportsAudioToggle) {
			const row = paramsSection.createDiv({ cls: "jxg-switch-row" });
			const info = row.createDiv({ cls: "jxg-switch-info" });
			info.createDiv({ cls: "jxg-label", text: "生成原生音频" });
			info.createDiv({ cls: "jxg-field-hint", text: "请求模型在生成视频的同时输出音频。" });
			const switchLabel = row.createEl("label", { cls: "jxg-switch" });
			const checkbox = switchLabel.createEl("input", { attr: { type: "checkbox", "aria-label": "生成原生音频" } });
			checkbox.checked = this.params.generateAudio;
			checkbox.disabled = this.running;
			checkbox.addEventListener("change", () => {
				this.params.generateAudio = checkbox.checked;
				this.persistParams();
			});
			switchLabel.createSpan({ cls: "jxg-switch-track" });
		}

		if (model.notes.length > 0) {
			const notes = paramsSection.createEl("ul", { cls: "jxg-notes" });
			for (const note of model.notes) notes.createEl("li", { text: note });
		}

		// 操作区
		const actions = shell.createDiv({ cls: "jxg-actions" });
		this.generateBtn = actions.createEl("button", {
			cls: "jxg-primary-btn",
			text: this.running ? "生成中…" : "生成视频",
			attr: { type: "button" },
		});
		this.generateBtn.disabled = this.running;
		this.generateBtn.addEventListener("click", () => {
			void this.handleGenerate();
		});
		this.cancelBtn = actions.createEl("button", {
			cls: "jxg-secondary-btn",
			text: "取消",
			attr: { type: "button" },
		});
		this.cancelBtn.toggleClass("is-hidden", !this.running);
		this.cancelBtn.addEventListener("click", () => {
			this.controller?.abort();
		});

		// 状态区
		this.statusBoxEl = shell.createDiv({ cls: "jxg-status" });
		this.statusLabelEl = this.statusBoxEl.createDiv({ cls: "jxg-status-text" });
		this.taskIdEl = this.statusBoxEl.createDiv({ cls: "jxg-task-id" });
		this.resultEl = shell.createDiv({ cls: "jxg-result" });

		this.updateStatusUi();
	}

	private renderChipField(
		parent: HTMLElement,
		label: string,
		options: readonly ChipOption[],
		value: string,
		onChange: (value: string) => void,
	): void {
		const field = parent.createDiv({ cls: "jxg-field" });
		field.createSpan({ cls: "jxg-label", text: label });
		const group = field.createDiv({ cls: "jxg-chips", attr: { role: "group", "aria-label": label } });
		for (const option of options) {
			const chip = group.createEl("button", {
				cls: `jxg-chip${option.value === value ? " is-active" : ""}`,
				text: option.label,
				attr: { type: "button", "aria-pressed": String(option.value === value) },
			});
			chip.disabled = this.running;
			chip.addEventListener("click", () => {
				if (this.running || chip.classList.contains("is-active")) return;
				for (const sibling of Array.from(group.querySelectorAll<HTMLButtonElement>(".jxg-chip"))) {
					const active = sibling === chip;
					sibling.classList.toggle("is-active", active);
					sibling.setAttr("aria-pressed", String(active));
				}
				onChange(option.value);
			});
		}
	}

	private renderSelectField(
		parent: HTMLElement,
		label: string,
		options: readonly ChipOption[],
		value: string,
		onChange: (value: string) => void,
	): void {
		const field = parent.createDiv({ cls: "jxg-field jxg-field-compact" });
		field.createSpan({ cls: "jxg-label", text: label });
		const wrap = field.createDiv({ cls: "jxg-select-wrap" });
		const select = wrap.createEl("select", { cls: "jxg-select" });
		for (const option of options) {
			const el = select.createEl("option", { text: option.label, attr: { value: option.value } });
			el.selected = option.value === value;
		}
		select.disabled = this.running;
		select.addEventListener("change", () => onChange(select.value));
		wrap.createSpan({ cls: "jxg-chevron", attr: { "aria-hidden": "true" } });
	}

	private renderDurationRangeField(
		parent: HTMLElement,
		range: DurationRange,
		value: number,
		onChange: (value: number) => void,
	): void {
		const field = parent.createDiv({ cls: "jxg-field jxg-field-compact" });
		field.createSpan({ cls: "jxg-label", text: "视频时长" });
		const group = field.createDiv({ cls: "jxg-input-group" });
		const input = group.createEl("input", {
			cls: "jxg-input",
			attr: {
				type: "number",
				min: String(range.min),
				max: String(range.max),
				step: "1",
				inputmode: "numeric",
				"aria-label": `视频时长（${range.min}–${range.max} 秒）`,
			},
		});
		input.value = String(value);
		input.disabled = this.running;
		group.createSpan({ cls: "jxg-input-suffix", text: "秒" });
		input.addEventListener("change", () => {
			const parsed = Number(input.value);
			if (!Number.isFinite(parsed)) {
				input.value = String(value);
				return;
			}
			const clamped = Math.min(range.max, Math.max(range.min, Math.round(parsed)));
			input.value = String(clamped);
			onChange(clamped);
		});
	}

	private renderFramePicker(parent: HTMLElement, which: "first" | "last", label: string, hint: string): void {
		const isFirst = which === "first";
		const file = isFirst ? this.firstFile : this.lastFile;
		const previewUrl = isFirst ? this.firstPreviewUrl : this.lastPreviewUrl;
		const card = parent.createDiv({ cls: "jxg-frame-card" });
		const head = card.createDiv({ cls: "jxg-frame-head" });
		head.createSpan({ cls: "jxg-label", text: label });
		head.createSpan({ cls: "jxg-badge-required", text: "必需" });
		head.createSpan({ cls: "jxg-frame-hint", text: hint, attr: { title: hint } });

		const openPicker = (): void => {
			if (!this.running) this.chooseFrame(which);
		};

		if (!previewUrl) {
			const drop = card.createDiv({
				cls: "jxg-frame-drop",
				attr: {
					role: "button",
					tabindex: this.running ? "-1" : "0",
					"aria-label": `${label}：选择图片`,
					"aria-disabled": String(this.running),
				},
			});
			const icon = drop.createDiv({ cls: "jxg-frame-drop-icon" });
			setIcon(icon, "image");
			drop.createSpan({ cls: "jxg-frame-drop-cta", text: "选择图片" });
			drop.createSpan({ cls: "jxg-frame-drop-sub", text: "从 Vault 选取 · PNG / JPG / WebP" });
			drop.addEventListener("click", openPicker);
			drop.addEventListener("keydown", (event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					openPicker();
				}
			});
			return;
		}

		const preview = card.createDiv({
			cls: "jxg-frame-preview",
			attr: {
				role: "button",
				tabindex: this.running ? "-1" : "0",
				title: "点击更换图片",
				"aria-label": `${label}：点击更换图片`,
			},
		});
		const img = preview.createEl("img", { cls: "jxg-frame-img" });
		img.src = previewUrl;
		img.alt = label;
		preview.createSpan({ cls: "jxg-frame-preview-tag", text: "点击更换" });
		preview.addEventListener("click", openPicker);
		preview.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				openPicker();
			}
		});

		const footer = card.createDiv({ cls: "jxg-frame-footer" });
		const fileLine = footer.createDiv({ cls: "jxg-frame-file", text: file?.name ?? "" });
		if (file) fileLine.setAttr("title", file.path);
		const actions = footer.createDiv({ cls: "jxg-frame-actions" });
		const replaceBtn = actions.createEl("button", {
			cls: "jxg-text-btn",
			text: "更换",
			attr: { type: "button" },
		});
		replaceBtn.disabled = this.running;
		replaceBtn.addEventListener("click", openPicker);
		const clearBtn = actions.createEl("button", {
			cls: "jxg-text-btn is-danger",
			text: "移除",
			attr: { type: "button" },
		});
		clearBtn.disabled = this.running;
		clearBtn.addEventListener("click", () => {
			this.clearFrame(which);
			this.renderAll();
		});
	}

	private syncControlState(): void {
		if (this.running) this.closeModelMenu();
		const controls = this.contentEl.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
			"button, input, select, textarea",
		);
		for (const control of Array.from(controls)) {
			if (control === this.cancelBtn) continue;
			control.disabled = this.running;
		}
	}

	private updateStatusUi(): void {
		if (!this.statusLabelEl || !this.statusBoxEl) return;
		const status = this.status;
		if (this.statusBoxEl) this.statusBoxEl.className = `jxg-status jxg-status-${status.phase}`;
		this.statusLabelEl.setText(status.message);
		this.taskIdEl?.setText(status.taskId ? `任务 ID：${status.taskId}` : "");
		if (this.generateBtn) {
			this.generateBtn.disabled = this.running;
			this.generateBtn.setText(this.running ? "生成中…" : "生成视频");
		}
		if (this.cancelBtn) {
			this.cancelBtn.toggleClass("is-hidden", !this.running);
		}
		this.renderResult();
	}

	private renderResult(): void {
		const el = this.resultEl;
		if (!el) return;
		const items = this.results;
		const signature = items.map((item) => `${item.path}@${item.createdAt}`).join("|");
		if (el.dataset.resultSig === signature) return;
		el.dataset.resultSig = signature;
		el.empty();
		if (items.length === 0) return;

		const head = el.createDiv({ cls: "jxg-results-head" });
		head.createDiv({ cls: "jxg-card-title jxg-result-title", text: "生成结果" });
		head.createSpan({ cls: "jxg-results-count", text: `${items.length} 个` });
		const refreshBtn = head.createEl("button", {
			cls: "clickable-icon jxg-results-refresh",
			attr: { type: "button", "aria-label": "刷新结果列表", title: "刷新结果列表（重新扫描保存目录）" },
		});
		setIcon(refreshBtn, "refresh-cw");
		refreshBtn.addEventListener("click", () => {
			this.results = this.buildResultList();
			this.renderResult();
		});

		const grid = el.createDiv({ cls: "jxg-results-grid" });
		for (const item of items) this.renderResultCard(grid, item);
	}

	private renderResultCard(parent: HTMLElement, item: ResultItem): void {
		const card = parent.createDiv({ cls: "jxg-result-item" });
		const thumb = card.createEl("button", {
			cls: "jxg-result-thumb",
			attr: { type: "button", "aria-label": `预览 ${item.name}`, title: "点击预览" },
		});
		const video = thumb.createEl("video", {
			cls: "jxg-result-video",
			attr: { preload: "metadata", muted: "", playsinline: "", tabindex: "-1", "aria-hidden": "true" },
		});
		video.muted = true;
		video.src = `${item.url}#t=0.1`;
		if (item.mode) {
			thumb.createSpan({ cls: "jxg-result-mode", text: modeShortLabel(item.mode) });
		}
		const durationEl = thumb.createSpan({ cls: "jxg-result-duration" });
		const playEl = thumb.createSpan({ cls: "jxg-result-play", attr: { "aria-hidden": "true" } });
		setIcon(playEl, "play");

		video.addEventListener("loadedmetadata", () => {
			const text = formatDuration(video.duration);
			if (text) durationEl.setText(text);
			if (video.currentTime === 0 && video.duration > 0.1) {
				try {
					video.currentTime = 0.1;
				} catch {
					// 某些封装格式不支持跳转，保留首帧即可
				}
			}
		});
		video.addEventListener("error", () => {
			thumb.addClass("is-error");
		});
		thumb.addEventListener("click", () => this.openResultPreview(item));

		const body = card.createDiv({ cls: "jxg-result-body" });
		const modelText = item.modelName ?? "历史文件";
		body.createDiv({
			cls: "jxg-result-model",
			text: modelText,
			attr: {
				title: [item.modelName, item.providerName, item.prompt].filter(Boolean).join(" · ") || "无生成记录（扫描保存目录发现）",
			},
		});
		body.createDiv({
			cls: "jxg-result-time",
			text: formatResultTime(item.createdAt),
			attr: { title: item.createdAt > 0 ? new Date(item.createdAt).toLocaleString() : "未知时间" },
		});
		const fileLine = body.createDiv({ cls: "jxg-result-file", text: item.name, attr: { title: item.path } });

		const actions = body.createDiv({ cls: "jxg-result-actions" });
		const copyBtn = actions.createEl("button", {
			cls: "jxg-text-btn",
			text: "复制路径",
			attr: { type: "button", title: `复制路径：${item.path}` },
		});
		copyBtn.addEventListener("click", () => {
			void this.copyResultPath(item);
		});
		const deleteBtn = actions.createEl("button", {
			cls: "jxg-text-btn is-danger",
			text: "删除",
			attr: { type: "button", title: "删除该视频（移入回收站）" },
		});
		deleteBtn.addEventListener("click", () => this.confirmDeleteResult(item));
		fileLine.setAttr("aria-label", `文件名：${item.name}`);
	}

	/** 合并持久化记录与保存目录中的实际文件；已删除的文件自动从列表隐藏。 */
	private buildResultList(): ResultItem[] {
		const stored = (this.plugin.settings.results ?? []).filter(
			(record) => this.app.vault.getAbstractFileByPath(record.path) instanceof TFile,
		);
		const folder = normalizeFolderPath(this.plugin.settings.saveFolder);
		const scanned: ScannedVideoFile[] = [];
		for (const file of this.app.vault.getFiles()) {
			if (!RESULT_FILE_PATTERN.test(file.name)) continue;
			const parentPath = file.parent?.path ?? "";
			if (folder) {
				if (parentPath !== folder) continue;
			} else if (parentPath && parentPath !== "/") {
				continue;
			}
			scanned.push({
				path: file.path,
				name: file.name,
				ext: file.extension,
				ctime: file.stat?.ctime,
				mtime: file.stat?.mtime,
			});
		}
		return mergeResultRecords(stored, scanned).map((record) => ({
			...record,
			name: record.path.split("/").pop() ?? record.path,
			url: this.app.vault.adapter.getResourcePath(record.path),
		}));
	}

	private openResultPreview(item: ResultItem): void {
		const file = this.app.vault.getAbstractFileByPath(item.path);
		new ResultPreviewModal(this.app, item, {
			size: file instanceof TFile ? file.stat?.size : undefined,
			onCopy: () => {
				void this.copyResultPath(item);
			},
			onDelete: () => this.confirmDeleteResult(item),
		}).open();
	}

	private async copyResultPath(item: ResultItem): Promise<void> {
		try {
			await navigator.clipboard.writeText(item.path);
			new Notice("已复制路径。");
		} catch {
			new Notice("复制失败，请手动选择路径。");
		}
	}

	private confirmDeleteResult(item: ResultItem): void {
		new ConfirmDeleteModal(this.app, item.path, () => {
			void this.deleteResult(item);
		}).open();
	}

	private async deleteResult(item: ResultItem): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(item.path);
		try {
			if (file instanceof TFile) {
				await this.app.fileManager.trashFile(file);
				// 部分回收站配置（如系统回收站）会移动文件但返回 false，以文件是否还在 Vault 中为准
				if (this.app.vault.getAbstractFileByPath(item.path)) {
					new Notice("未能删除视频文件，请检查权限后重试。");
					return;
				}
			}
		} catch (error) {
			const message = errorMessage(error);
			new Notice(`删除失败：${message}`);
			this.plugin.addLog("error", `删除生成结果失败（${item.path}）：${message}`);
			return;
		}
		this.plugin.settings.results = removeResultRecord(this.plugin.settings.results, item.path);
		this.results = this.buildResultList();
		this.renderResult();
		try {
			await this.plugin.saveSettings();
		} catch (error) {
			this.plugin.addLog("warn", `保存结果列表失败：${errorMessage(error)}`);
		}
		new Notice(`已删除：${item.name}`);
	}

	private async handleGenerate(): Promise<void> {
		if (this.running) return;
		this.closeModelMenu();
		const model = this.currentModel();
		if (!model) {
			new Notice("没有可用的模型。");
			return;
		}
		const provider = getProvider(model.providerId);
		const providerSettings = this.plugin.settings.providers[model.providerId] ?? { apiKey: "", baseUrl: "" };
		let request;
		try {
			request = validateGenerationInput({
				model,
				mode: this.mode,
				prompt: this.prompt,
				firstFrame: this.mode === "text" ? undefined : this.firstFrame,
				lastFrame: this.mode === "first_last" ? this.lastFrame : undefined,
				aspectRatio: this.params.aspectRatio,
				resolution: this.params.resolution,
				durationSeconds: this.params.durationSeconds,
				generateAudio: this.params.generateAudio,
			});
		} catch (error) {
			const message = error instanceof ValidationError ? error.message : errorMessage(error);
			this.status = { phase: "failed", message };
			this.updateStatusUi();
			new Notice(message);
			return;
		}
		if (!providerSettings.apiKey.trim()) {
			const message = `尚未配置 ${provider?.name ?? model.providerId} 的 API Key，请先到设置页填写。`;
			this.status = { phase: "failed", message };
			this.updateStatusUi();
			new Notice(message);
			return;
		}

		this.running = true;
		this.status = { phase: "submitting", message: "正在提交任务…" };
		this.controller = new AbortController();
		this.syncControlState();
		this.updateStatusUi();

		try {
			const outcome = await runGeneration(
				{
					http: this.plugin.http,
					log: (level, message) => this.plugin.addLog(level, message),
					saveVideo: (bytes, mimeType) => saveVideoToVault(this.app, this.plugin.settings.saveFolder, bytes, mimeType),
				},
				{
					model,
					request,
					apiKey: providerSettings.apiKey.trim(),
					baseUrl: providerSettings.baseUrl,
					signal: this.controller.signal,
					onStatus: (status) => {
						this.status = status;
						this.updateStatusUi();
					},
				},
			);
			await this.setResult(outcome.video, {
				mode: this.mode,
				modelName: model.name,
				providerName: provider?.name ?? model.providerId,
				prompt: this.prompt.trim(),
			});
			new Notice(`视频已保存：${outcome.video.path}`);
		} catch (error) {
			if (isAbortError(error)) {
				new Notice("已取消生成。");
			} else {
				if (this.status.phase !== "failed") {
					this.status = { phase: "failed", message: errorMessage(error) };
				}
				new Notice(`生成失败：${errorMessage(error)}`);
			}
		} finally {
			this.running = false;
			this.controller = undefined;
			this.syncControlState();
			this.updateStatusUi();
		}
	}

	private async setResult(video: SavedVideo, meta: ResultMeta): Promise<void> {
		const record: GenerationResultRecord = {
			path: video.path,
			createdAt: Date.now(),
			mimeType: video.mimeType,
			mode: meta.mode,
			modelName: meta.modelName,
			providerName: meta.providerName,
			...(meta.prompt ? { prompt: meta.prompt } : {}),
		};
		this.plugin.settings.results = addResultRecord(this.plugin.settings.results ?? [], record);
		this.results = this.buildResultList();
		this.renderResult();
		try {
			await this.plugin.saveSettings();
		} catch (error) {
			this.plugin.addLog("warn", `保存生成结果记录失败：${errorMessage(error)}`);
		}
	}
}
