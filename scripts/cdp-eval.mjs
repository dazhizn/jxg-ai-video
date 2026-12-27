// 开发期验证脚本：对运行中的 Obsidian 测试实例执行一段 JS 表达式。
// 用法：node scripts/cdp-eval.mjs <debug-port> < expression.js
import fs from "node:fs";

const port = process.argv[2];
if (!port) {
	console.error("usage: node scripts/cdp-eval.mjs <debug-port> < expression.js");
	process.exit(1);
}
const expression = fs.readFileSync(0, "utf8");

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

await send("Runtime.enable");
const response = await send("Runtime.evaluate", {
	expression,
	awaitPromise: true,
	returnByValue: true,
	userGesture: true,
});
if (response.result?.exceptionDetails) {
	console.error(JSON.stringify(response.result.exceptionDetails, null, 2));
	process.exit(1);
}
const value = response.result?.result?.value;
console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));
socket.close();
process.exit(0);
