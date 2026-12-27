import { describe, expect, it } from "vitest";
import {
	addResultRecord,
	formatDuration,
	formatFileSize,
	formatResultDateTime,
	formatResultTime,
	MAX_RESULTS,
	mergeResultRecords,
	modeShortLabel,
	normalizeResultRecords,
	parseResultTimestamp,
	removeResultRecord,
	type GenerationResultRecord,
	type ScannedVideoFile,
} from "../src/core/results";
import { normalizeSettings } from "../src/core/settings";

function record(path: string, createdAt: number, extra: Partial<GenerationResultRecord> = {}): GenerationResultRecord {
	return { path, createdAt, ...extra };
}

describe("结果历史记录工具", () => {
	it("从插件文件名解析本地时间戳", () => {
		const ts = parseResultTimestamp("jxg-video-20261227-105358-iwsj.mp4");
		expect(ts).toBe(new Date(2026, 11, 27, 10, 53, 58).getTime());
		expect(parseResultTimestamp("jxg-video-20260230-105358-aaaa.mp4")).toBeUndefined();
		expect(parseResultTimestamp("other-video.mp4")).toBeUndefined();
		expect(parseResultTimestamp("jxg-video-20261227-105358-aaaa.mkv")).toBeUndefined();
	});

	it("清洗历史记录：丢弃非法条目、去重、倒序并截断", () => {
		const raw: unknown[] = [
			{ path: "JXG-AI-Video/a.mp4", createdAt: 100, mode: "text", modelName: " 模型A ", prompt: " 提示词 " },
			{ path: "JXG-AI-Video/a.mp4", createdAt: 50, modelName: "旧记录" },
			{ path: "  ", createdAt: 10 },
			{ path: "\\JXG-AI-Video\\b.mp4", createdAt: 300, mode: "bogus", mimeType: "video/mp4" },
			"bad",
			null,
			{ path: "JXG-AI-Video/c.mp4", createdAt: Number.NaN },
			...Array.from({ length: MAX_RESULTS + 3 }, (_, index) => ({
				path: `JXG-AI-Video/extra-${index}.mp4`,
				createdAt: 1000 + index,
			})),
		];
		const result = normalizeResultRecords(raw);
		expect(result).toHaveLength(MAX_RESULTS);
		expect(result[0].createdAt).toBeGreaterThanOrEqual(result[1].createdAt);
		expect(result[0].path).toBe(`JXG-AI-Video/extra-${MAX_RESULTS + 2}.mp4`);
		expect(result.some((item) => item.path.startsWith("/"))).toBe(false);

		const limited = normalizeResultRecords(raw.filter((entry) => entry && typeof entry === "object" && !("path" in entry && String((entry as { path?: string }).path ?? "").includes("extra"))));
		const a = limited.find((item) => item.path === "JXG-AI-Video/a.mp4");
		expect(a).toMatchObject({ createdAt: 100, mode: "text", modelName: "模型A", prompt: "提示词" });
		const b = limited.find((item) => item.path === "JXG-AI-Video/b.mp4");
		expect(b).toEqual({ path: "JXG-AI-Video/b.mp4", createdAt: 300, mimeType: "video/mp4" });
		expect(limited.find((item) => item.path === "JXG-AI-Video/c.mp4")?.createdAt).toBe(0);
	});

	it("新增记录覆盖同路径并保持倒序与上限，且不修改原数组", () => {
		const base = [record("a.mp4", 10), record("b.mp4", 30)];
		const added = addResultRecord(base, record("c.mp4", 40, { mode: "image" }));
		expect(added.map((item) => item.path)).toEqual(["c.mp4", "b.mp4", "a.mp4"]);
		expect(base).toHaveLength(2);

		const replaced = addResultRecord(added, record("b.mp4", 50, { mode: "first_last" }));
		expect(replaced.map((item) => item.path)).toEqual(["b.mp4", "c.mp4", "a.mp4"]);
		expect(replaced[0].mode).toBe("first_last");

		const capped = addResultRecord(
			Array.from({ length: MAX_RESULTS }, (_, index) => record(`old-${index}.mp4`, index + 1)),
			record("new.mp4", 9999),
		);
		expect(capped).toHaveLength(MAX_RESULTS);
		expect(capped[0].path).toBe("new.mp4");
	});

	it("移除指定路径记录", () => {
		const base = [record("a.mp4", 2), record("b.mp4", 1)];
		expect(removeResultRecord(base, "a.mp4").map((item) => item.path)).toEqual(["b.mp4"]);
		expect(removeResultRecord(base, "missing.mp4")).toEqual(base);
	});

	it("合并持久化记录与扫描文件：持久化元数据优先，扫描文件补全并按时间倒序", () => {
		const stored = [
			record("JXG-AI-Video/generated.mp4", 5000, { mode: "text", modelName: "CogVideoX-Flash", prompt: "两只小猫" }),
			record("Other/folder.mp4", 6000),
		];
		const scanned: ScannedVideoFile[] = [
			{ path: "JXG-AI-Video/generated.mp4", name: "jxg-video-20261227-105358-iwsj.mp4", ext: "mp4", ctime: 999999 },
			{ path: "JXG-AI-Video/scanned.mp4", name: "jxg-video-20261227-091500-aaaa.mp4", ext: "mp4", ctime: 1 },
			{ path: "JXG-AI-Video/fallback.mp4", name: "jxg-video-manual.mp4", ext: "mp4", ctime: 4000, mtime: 3000 },
		];
		const merged = mergeResultRecords(stored, scanned);
		expect(merged.map((item) => item.path)).toEqual([
			"JXG-AI-Video/scanned.mp4",
			"Other/folder.mp4",
			"JXG-AI-Video/generated.mp4",
			"JXG-AI-Video/fallback.mp4",
		]);
		const generated = merged.find((item) => item.path === "JXG-AI-Video/generated.mp4");
		expect(generated).toMatchObject({ createdAt: 5000, mode: "text", modelName: "CogVideoX-Flash" });
		const scannedItem = merged.find((item) => item.path === "JXG-AI-Video/scanned.mp4");
		expect(scannedItem?.createdAt).toBe(new Date(2026, 11, 27, 9, 15, 0).getTime());
		expect(scannedItem?.mimeType).toBe("video/mp4");
		const fallback = merged.find((item) => item.path === "JXG-AI-Video/fallback.mp4");
		expect(fallback?.createdAt).toBe(4000);
	});

	it("时间、时长、文件大小与模式短名格式化", () => {
		const ts = new Date(2026, 11, 27, 10, 53, 58).getTime();
		expect(formatResultTime(ts)).toBe("12-27 10:53");
		expect(formatResultDateTime(ts)).toBe("2026-12-27 10:53:58");
		expect(formatResultTime(0)).toBe("未知时间");
		expect(formatDuration(5.2)).toBe("0:05");
		expect(formatDuration(65)).toBe("1:05");
		expect(formatDuration(0)).toBe("");
		expect(formatDuration(Number.NaN)).toBe("");
		expect(formatFileSize(1361809)).toBe("1.3 MB");
		expect(formatFileSize(0)).toBe("");
		expect(modeShortLabel("text")).toBe("文生");
		expect(modeShortLabel("image")).toBe("图生");
		expect(modeShortLabel("first_last")).toBe("首尾帧");
	});

	it("设置归一化保留合法结果记录并补齐空数组", () => {
		expect(normalizeSettings(undefined).results).toEqual([]);
		const settings = normalizeSettings({
			results: [
				{ path: "JXG-AI-Video/a.mp4", createdAt: 123, mode: "text", prompt: "hi" },
				{ bad: true },
			],
		});
		expect(settings.results).toEqual([{ path: "JXG-AI-Video/a.mp4", createdAt: 123, mode: "text", prompt: "hi" }]);
	});
});
