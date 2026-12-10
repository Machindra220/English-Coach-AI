#!/usr/bin/env node
/**
 * One-time setup for the AI Presentation Coach.
 *
 * Copies the MediaPipe WebAssembly runtime from node_modules and downloads the
 * three open-source models into public/mediapipe/, so the browser loads them
 * from this app instead of a CDN. The folder is git-ignored.
 *
 * Usage: npm run vision:setup        (add --force to re-download)
 */
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "mediapipe");
const force = process.argv.includes("--force");

const MODELS_BASE = "https://storage.googleapis.com/mediapipe-models";
// Pinned versions with their SHA-256, so a changed or corrupted download is rejected.
const MODELS = [
  {
    file: "pose_landmarker_lite.task",
    url: `${MODELS_BASE}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
    sha256: "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a",
  },
  {
    file: "face_landmarker.task",
    url: `${MODELS_BASE}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
    sha256: "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
  },
  {
    file: "hand_landmarker.task",
    url: `${MODELS_BASE}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
    sha256: "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1",
  },
];
const WASM = ["vision_wasm_internal.js", "vision_wasm_internal.wasm"];

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const exists = (p) => stat(p).then(() => true, () => false);

async function main() {
  const wasmSrc = join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
  if (!(await exists(wasmSrc))) {
    console.error("@mediapipe/tasks-vision is not installed. Run `npm install` first.");
    process.exit(1);
  }
  await mkdir(join(out, "wasm"), { recursive: true });
  await mkdir(join(out, "models"), { recursive: true });

  for (const f of WASM) {
    await copyFile(join(wasmSrc, f), join(out, "wasm", f));
    console.log(`copied   wasm/${f}`);
  }

  for (const m of MODELS) {
    const dest = join(out, "models", m.file);
    if (!force && (await exists(dest)) && sha256(await readFile(dest)) === m.sha256) {
      console.log(`ok       models/${m.file}`);
      continue;
    }
    process.stdout.write(`download models/${m.file} ... `);
    const res = await fetch(m.url);
    if (!res.ok) throw new Error(`${m.url} -> HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (sha256(buf) !== m.sha256) throw new Error(`${m.file}: checksum mismatch, refusing to install`);
    await writeFile(dest, buf);
    console.log(`${(buf.length / 1e6).toFixed(1)} MB`);
  }
  console.log("\nAI Presentation Coach models are ready in public/mediapipe/.");
}

main().catch((err) => {
  console.error(`\nvision:setup failed: ${err.message}`);
  console.error("Check your internet connection (or proxy) and run `npm run vision:setup` again.");
  process.exit(1);
});
