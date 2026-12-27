// 开发期验证脚本：对运行中的 Obsidian 测试实例截取指定元素或整页 PNG。
// 用法：node scripts/cdp-shot.mjs <debug-port> <out.png> [css-selector]
import fs from "node:fs";

const [port, outFile, selector] = process.argv.slice(2);
if (!port || !outFile) {
	console.error("usage: node scripts/cdp-shot.mjs <debug-port> <out.png> [css-selector]");
	process.exit(1);
}

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((target) => target.type === "page" && String(target.url).includes("index.html"));
if (!page) {
	console.error("No Obsidian page target found");
	process.exit(1);
}

const socket = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 1;
const pending = new Map();
await new Promise((resolve, reject) => {
	socket.addEventListener("open", resolve, { once: true });
	socket.addEventListener("error", reject, { once: true });
});
socket.addEventListener("message", (event) => {
	const message = JSON.parse(String(event.data));
	if (message.id && pending.has(message.id)) {
		pending.get(message.id)(message);
		pending.delete(message.id);
	}
});
function send(method, params = {}) {
	return new Promise((resolve) => {
		const id = nextId++;
		pending.set(id, resolve);
		socket.send(JSON.stringify({ id, method, params }));
	});
}

let clip;
if (selector) {
	const rectResult = await send("Runtime.evaluate", {
		expression: `(() => {
			const el = document.querySelector(${JSON.stringify(selector)});
			if (!el) return null;
			const r = el.getBoundingClientRect();
			return { x: r.x, y: r.y, width: r.width, height: r.height };
		})()`,
		returnByValue: true,
	});
	const rect = rectResult.result?.result?.value;
	if (!rect) {
		console.error(`selector not found: ${selector}`);
		process.exit(1);
	}
	clip = {
		x: Math.max(0, Math.floor(rect.x)),
		y: Math.max(0, Math.floor(rect.y)),
		width: Math.ceil(rect.width),
		height: Math.ceil(rect.height),
		scale: 1,
	};
}
const shot = await send("Page.captureScreenshot", {
	format: "png",
	captureBeyondViewport: Boolean(clip),
	...(clip ? { clip } : {}),
});
const data = shot.result?.data;
if (!data) {
	console.error("captureScreenshot failed", JSON.stringify(shot.error ?? shot));
	process.exit(1);
}
fs.writeFileSync(outFile, Buffer.from(data, "base64"));
console.log(`saved ${outFile}${clip ? ` (${clip.width}x${clip.height})` : ""}`);
socket.close();
process.exit(0);
