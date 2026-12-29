import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cacheControl, findFile } from "../staticFiles";

describe("static files", () => {
  it("lets browsers keep hashed files and models, but never the page itself", () => {
    expect(cacheControl("/assets/index-abc.js")).toMatch(/immutable/);
    expect(cacheControl("/mediapipe/hand_landmarker.task")).toMatch(/max-age=2592000/);
    for (const path of ["/", "/index.html", "/theme-init.js", "/api/sessions", "/learning/3"]) expect(cacheControl(path)).toBeNull();
  });

  it("only finds files inside the build folder", () => {
    const root = join(mkdtempSync(join(tmpdir(), "dist-")), "dist");
    mkdirSync(join(root, "assets"), { recursive: true });
    writeFileSync(join(root, "assets", "a.js"), "x");
    writeFileSync(join(root, "..", "secret.env"), "x");
    expect(findFile(root, "/assets/a.js")).toBe(join(root, "assets", "a.js"));
    for (const path of ["/assets/../../secret.env", "/assets/%2e%2e/%2e%2e/secret.env", "/assets/..%5c..%5csecret.env", "/assets/a.js%00", "/assets/%zz", "/assets", "/assets/b.js"])
      expect(findFile(root, path), path).toBeNull();
  });
});
