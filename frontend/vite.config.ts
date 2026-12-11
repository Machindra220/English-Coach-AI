/// <reference types="vitest/config" />
import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { extraConnectFromEnv, securityHeaders } from "./securityHeaders.ts";

const backend = process.env.VITE_BACKEND_URL ?? "http://127.0.0.1:8000";
const extraConnect = extraConnectFromEnv(process.env.CSP_EXTRA_CONNECT);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    // The browser talks to the backend through this proxy, so no API keys or
    // backend URLs are compiled into the frontend.
    proxy: { "/api": { target: backend, changeOrigin: false } },
    allowedHosts: [".trycloudflare.com"],
    headers: securityHeaders({ dev: true, extraConnect }),
  },
  // `npm run build && npm run preview` serves the production build with the production policy.
  preview: {
    host: "127.0.0.1",
    port: 4173,
    proxy: { "/api": { target: backend, changeOrigin: false } },
    allowedHosts: [".trycloudflare.com"],
    headers: securityHeaders({ dev: false, extraConnect }),
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    restoreMocks: true,
  },
});
