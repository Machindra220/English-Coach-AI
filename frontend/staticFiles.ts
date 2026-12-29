/**
 * Small downloads for slow connections, for `npm run build` + `npm run preview`:
 * - the build writes a Brotli copy (.br) next to every large text or WebAssembly file, and the preview server sends it;
 * - files whose name contains a content hash are kept by the browser for a year and never asked for again;
 * - the camera models of the Presentation Coach (about 30 MB) are kept for 30 days.
 * A production web server such as Caddy can use the same .br files (`file_server { precompressed br }`).
 */
import { createReadStream, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import type { Plugin } from "vite";

const TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
};
const MIN_BYTES = 1024;

export function cacheControl(path: string): string | null {
  if (path.startsWith("/assets/")) return "public, max-age=31536000, immutable";
  if (path.startsWith("/mediapipe/")) return "public, max-age=2592000";
  return null;
}

/** The file in `root` for a request path, or null if there is none. Never leaves `root`. */
export function findFile(root: string, path: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  const base = normalize(root + sep);
  const file = normalize(join(base, decoded));
  return !decoded.includes("\0") && file.startsWith(base) && existsSync(file) && statSync(file).isFile() ? file : null;
}

export function staticFiles(headers: Record<string, string>): Plugin {
  let dist = "";
  return {
    name: "static-files",
    configResolved(config) {
      dist = normalize(join(config.root, config.build.outDir));
    },
    closeBundle: {
      order: "post",
      handler() {
        if (!existsSync(dist)) return;
        for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
          const file = join(entry.parentPath, entry.name);
          if (!entry.isFile() || !(extname(file) in TYPES) || statSync(file).size < MIN_BYTES) continue;
          const data = readFileSync(file);
          // The strongest level takes too long for the 10 MB WebAssembly file.
          const quality = data.length < 2_000_000 ? 11 : 9;
          writeFileSync(`${file}.br`, brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } }));
        }
      },
    },
    configurePreviewServer(server) {
      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const path = (req.url ?? "").split("?")[0];
        const cache = cacheControl(path);
        if (!cache || (req.method !== "GET" && req.method !== "HEAD")) return next();
        const file = findFile(dist, path);
        if (!file) {
          // Not the app's page, which would otherwise be sent for unknown addresses: a missing part must fail cleanly.
          res.writeHead(404, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
          return res.end("Not found");
        }
        const type = TYPES[extname(file)];
        const small = `${file}.br`;
        if (!type || req.headers.range || !/\bbr\b/.test(String(req.headers["accept-encoding"] ?? "")) || !existsSync(small)) {
          res.setHeader("Cache-Control", cache); // the preview server keeps this and adds the rest
          return next();
        }
        res.writeHead(200, {
          ...headers,
          "Content-Type": type,
          "Content-Encoding": "br",
          "Content-Length": statSync(small).size,
          "Cache-Control": cache,
          Vary: "Accept-Encoding",
        });
        if (req.method === "HEAD") return res.end();
        createReadStream(small).pipe(res);
      });
    },
  };
}
