import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { SAMPLES } from "./examples.ts";

/** /<見本の id>/design と /<見本の id>/actual で、デザイン版と実装版のページを返す */
export async function startSampleServer(): Promise<{ origin: string; close: () => void }> {
	const server = createServer((request, response) => {
		const [, id, version] = (request.url ?? "").split("/");
		const sample = SAMPLES.find((s) => s.id === id);
		if (!sample) {
			response.writeHead(404).end();
			return;
		}
		const style = version === "design" ? sample.design : sample.design + sample.cssAddedForActual;
		response.setHeader("content-type", "text/html; charset=utf-8");
		response.end(`<!doctype html><html lang="ja"><meta charset="utf-8"><style>body { margin: 0 } ${style}</style>${sample.html}</html>`);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}
