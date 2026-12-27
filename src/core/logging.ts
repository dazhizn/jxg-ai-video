/** 将文本中出现的任何密钥替换为掩码，用于日志与错误展示。 */
export function redactSecrets(text: string, secrets: Array<string | undefined | null>): string {
	let result = text;
	const unique = [...new Set(secrets.filter((secret): secret is string => typeof secret === "string" && secret.trim().length > 0))]
		.sort((a, b) => b.length - a.length);
	for (const secret of unique) {
		const trimmed = secret.trim();
		for (const candidate of new Set([secret, trimmed, encodeURIComponent(trimmed)])) {
			if (candidate.length >= 4) {
				result = result.split(candidate).join("***");
			}
		}
	}
	return result;
}

export function formatLogLine(entry: { time: string; level: string; message: string }): string {
	return `[${entry.time}] [${entry.level.toUpperCase()}] ${entry.message}`;
}
