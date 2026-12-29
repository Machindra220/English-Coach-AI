/// <reference types="vitest/config" />
import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type ProxyOptions } from "vite";
import { extraConnectFromEnv, securityHeaders } from "./securityHeaders.ts";
import { staticFiles } from "./staticFiles.ts";

const backend = process.env.VITE_BACKEND_URL ?? "http://127.0.0.1:8000";
const extraConnect = extraConnectFromEnv(process.env.CSP_EXTRA_CONNECT);

const previewHeaders = securityHeaders({ dev: false, extraConnect });

/**
 * Adds the address of the browser to X-Forwarded-For. The backend uses the last address that isn't this proxy
 * for its sign-in and request limits, so a visitor can't get around them by sending that header.
 */
const api: ProxyOptions = {
  target: backend,
  changeOrigin: false,
  configure: (proxy) => {
    proxy.on("proxyRes", (res) => void delete res.headers.server); // no need to tell which server software runs
    proxy.on("proxyReq", (proxyReq, req) => {
      const before = req.headers["x-forwarded-for"];
      proxyReq.setHeader("X-Forwarded-For", [before, req.socket.remoteAddress].flat().filter(Boolean).join(", "));
    });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), staticFiles(previewHeaders)],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    // The browser talks to the backend through this proxy, so no API keys or
    // backend URLs are compiled into the frontend.
    proxy: { "/api": api },
    allowedHosts: [".trycloudflare.com"],
    cors: false, // the app only calls its own address
    headers: securityHeaders({ dev: true, extraConnect }),
  },
  // `npm run build && npm run preview` serves the production build with the production policy.
  preview: {
    host: "127.0.0.1",
    port: 4173,
    proxy: { "/api": api },
    allowedHosts: [".trycloudflare.com"],
    cors: false,
    headers: previewHeaders,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    restoreMocks: true,
  },
});
