import { createServer } from "node:http";
import { open, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { runtimeConfigFromEnvironment } from "./src/runtime-config.js";
import { contentSecurityPolicy, frameAncestors } from "./src/security-headers.js";

const directory = fileURLToPath(new URL("./dist/", import.meta.url));
const config = runtimeConfigFromEnvironment(process.env);
const publicConfig = JSON.stringify(config);
const ancestors = frameAncestors(process.env.POLKA_FRAME_ANCESTORS);
const policy = contentSecurityPolicy(config, ancestors);
const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
};

type Encoding = "br" | "gzip" | "identity";
const extensions = { br: ".br", gzip: ".gz", identity: "" };
function acceptedEncodings(header: string | undefined): Encoding[] {
  if (!header?.trim()) return ["identity"];
  const weights = new Map<string, number>();
  for (const item of header.toLowerCase().split(",")) {
    const [coding, ...params] = item
      .trim()
      .split(";")
      .map((part) => part.trim());
    if (!coding) continue;
    const quality = params.length
      ? /^q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.exec(params.join(";"))
      : undefined;
    const weight = quality ? Number(quality[1]) : params.length ? 0 : 1;
    const name = coding === "x-gzip" ? "gzip" : coding;
    weights.set(name, Math.max(weights.get(name) ?? 0, weight));
  }
  const wildcard = weights.get("*");
  const ranked = (["br", "gzip", "identity"] as const).map((coding) => ({
    coding,
    weight: weights.get(coding) ?? (coding === "identity" ? 0 : (wildcard ?? 0)),
  }));
  const accepted = ranked
    .filter(({ weight }) => weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .map(({ coding }) => coding);
  // An implicit identity representation is the fallback when no requested coding is available.
  if (!weights.has("identity") && wildcard !== 0) accepted.push("identity");
  return accepted;
}

const server = createServer((request, response) => {
  void (async () => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "same-origin");
    response.setHeader("Content-Security-Policy", policy);
    if (!ancestors.length) response.setHeader("X-Frame-Options", "DENY");
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" });
      response.end();
      return;
    }
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(request.url ?? "/", "http://web.internal").pathname);
    } catch {
      response.writeHead(400);
      response.end();
      return;
    }
    const accepted = acceptedEncodings(request.headers["accept-encoding"]);
    const head = request.method === "HEAD";
    response.setHeader("Vary", "Accept-Encoding");
    if (pathname === "/polka-config.json") {
      response.setHeader("Cache-Control", "no-store");
      if (!accepted.includes("identity")) {
        response.writeHead(406).end();
        return;
      }
      response.writeHead(200, {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(publicConfig),
      });
      response.end(head ? undefined : publicConfig);
      return;
    }
    let path = resolve(directory, "." + pathname);
    if ((path !== resolve(directory) && !path.startsWith(directory)) || /\.(br|gz)$/.test(path)) {
      response.writeHead(404).end();
      return;
    }
    if (!extname(pathname) && !pathname.startsWith("/assets/")) path = resolve(directory, "index.html");
    const original = await stat(path, { throwIfNoEntry: false });
    if (!original?.isFile()) {
      response.writeHead(404).end();
      return;
    }
    for (const coding of accepted) {
      const variant = path + extensions[coding];
      const info = coding === "identity" ? original : await stat(variant, { throwIfNoEntry: false });
      if (!info?.isFile()) continue;
      const file = head ? undefined : await open(variant, "r");
      try {
        if (coding !== "identity") response.setHeader("Content-Encoding", coding);
        response.writeHead(200, {
          "Content-Type": mime[extname(path)] ?? "application/octet-stream",
          "Content-Length": info.size,
          "Cache-Control": path.startsWith(resolve(directory, "assets") + sep)
            ? "public, max-age=31536000, immutable"
            : "no-cache",
        });
        if (file) await pipeline(file.createReadStream({ autoClose: false }), response);
        else response.end();
      } finally {
        await file?.close();
      }
      return;
    }
    response.writeHead(406).end();
  })().catch(() => {
    if (!response.headersSent) response.writeHead(500);
    response.end();
  });
});
server.listen(Number(process.env.PORT ?? 4173), "0.0.0.0");
process.on("SIGTERM", () => server.close());
