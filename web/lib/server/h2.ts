// One POST over HTTP/2. Sensor Bio's SDK token endpoint refuses HTTP/1.x (status 464), and
// the built-in fetch does not promise HTTP/2, so this call uses Node's http2 client directly.

import http2 from "node:http2";

export interface H2Answer {
  status: number;
  body: string;
}

export function h2Post(origin: string, path: string, headers: Record<string, string>, body: string, timeoutMs = 10_000): Promise<H2Answer> {
  return new Promise((resolve, reject) => {
    const session = http2.connect(origin);
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      session.close();
      fn();
    };
    const timer = setTimeout(() => finish(() => {
      session.destroy();
      reject(new Error("timeout"));
    }), timeoutMs);
    session.on("error", (e) => finish(() => reject(e)));
    const req = session.request({
      ":method": "POST",
      ":path": path,
      "content-length": String(Buffer.byteLength(body)),
      ...headers,
    });
    let status = 0;
    const chunks: Buffer[] = [];
    req.on("response", (h) => {
      status = Number(h[":status"]) || 0;
    });
    req.on("data", (c: Buffer) => {
      // The answer is a few hundred bytes; anything large is not what was asked for.
      if (chunks.reduce((n, x) => n + x.length, 0) < 65_536) chunks.push(c);
    });
    req.on("end", () => finish(() => resolve({ status, body: Buffer.concat(chunks).toString("utf8") })));
    req.on("error", (e) => finish(() => reject(e)));
    req.end(body);
  });
}
