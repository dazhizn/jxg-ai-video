import { App, Modal } from "obsidian";
import { modeLabel } from "../core/models";
import {
	formatFileSize,
	formatResultDateTime,
	type ResultItem,
} from "../core/results";

export interface ResultPreviewOptions {
	/** 文件字节数，用于展示文件大小 */
	size?: number;
	onCopy: () => void;
	onDelete: () => void;
}

/** 生成结果大图预览：完整播放、元数据与路径，并可复制路径或删除。 */
export class ResultPreviewModal extends Modal {
	private video?: HTMLVideoElement;

	constructor(
		app: App,
		private readonly item: ResultItem,
		private readonly options: ResultPreviewOptions,
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass("jxg-preview-modal");
		this.titleEl.setText("生成结果预览");
		const body = this.contentEl.createDiv({ cls: "jxg-preview-body" });

		const video = body.createEl("video", {
			cls: "jxg-preview-media",
			attr: { controls: "true", playsinline: "", preload: "auto" },
		});
		this.video = video;
		video.src = this.item.url;
		void video.play().catch(() => undefined);

		const info = body.createDiv({ cls: "jxg-preview-info" });
		this.addRow(info, "生成时间", formatResultDateTime(this.item.createdAt));
		this.addRow(info, "生成方式", this.item.mode ? modeLabel(this.item.mode) : "未记录（历史文件）");

		const modelText = [this.item.modelName, this.item.providerName].filter(Boolean).join(" · ");
		this.addRow(info, "模型", modelText || "未记录（历史文件）");

		if (this.item.prompt) {
			this.addRow(info, "提示词", this.item.prompt, { multiline: true });
		}

		const metaBits = [
			this.item.mimeType,
			this.options.size ? formatFileSize(this.options.size) : "",
		].filter(Boolean).join(" · ");
		this.addRow(info, "保存路径", metaBits ? `${this.item.path}（${metaBits}）` : this.item.path, { mono: true });

		const actions = body.createDiv({ cls: "jxg-preview-actions" });
		const copyBtn = actions.createEl("button", {
			cls: "jxg-modal-btn",
			text: "复制路径",
			attr: { type: "button" },
		});
		copyBtn.addEventListener("click", () => this.options.onCopy());

		const deleteBtn = actions.createEl("button", {
			cls: "jxg-modal-btn is-danger",
			text: "删除",
			attr: { type: "button" },
		});
		deleteBtn.addEventListener("click", () => {
			this.close();
			this.options.onDelete();
		});

		const closeBtn = actions.createEl("button", {
			cls: "jxg-modal-btn is-primary",
			text: "关闭",
			attr: { type: "button" },
		});
		closeBtn.addEventListener("click", () => this.close());
	}

	private addRow(
		parent: HTMLElement,
		label: string,
		value: string,
		options: { multiline?: boolean; mono?: boolean } = {},
	): void {
		const row = parent.createDiv({ cls: "jxg-preview-row" });
		row.createSpan({ cls: "jxg-preview-key", text: label });
		const valueEl = row.createSpan({ cls: "jxg-preview-val" });
		if (options.mono) valueEl.addClass("is-mono");
		if (options.multiline) valueEl.addClass("is-prompt");
		valueEl.setText(value);
	}

	onClose(): void {
		if (this.video) {
			this.video.pause();
			this.video.removeAttribute("src");
			this.video.load();
			this.video = undefined;
		}
		this.contentEl.empty();
	}
}

/** 删除结果的二次确认弹窗。 */
export class ConfirmDeleteModal extends Modal {
	constructor(
		app: App,
		private readonly path: string,
		private readonly onConfirm: () => void,
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass("jxg-confirm-modal");
		this.titleEl.setText("删除生成结果");
		const body = this.contentEl.createDiv({ cls: "jxg-confirm" });
		body.createDiv({
			cls: "jxg-confirm-text",
			text: "确定删除这个视频结果吗？文件将移入回收站，同时从结果列表中移除。",
		});
		body.createDiv({ cls: "jxg-confirm-name", text: this.path });

		const actions = body.createDiv({ cls: "jxg-confirm-actions" });
		const cancelBtn = actions.createEl("button", {
			cls: "jxg-modal-btn",
			text: "取消",
			attr: { type: "button" },
		});
		cancelBtn.addEventListener("click", () => this.close());

		const confirmBtn = actions.createEl("button", {
			cls: "jxg-modal-btn is-danger-solid",
			text: "删除",
			attr: { type: "button" },
		});
		confirmBtn.addEventListener("click", () => {
			this.close();
			this.onConfirm();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
