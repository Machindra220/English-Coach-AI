/**
 * Security headers for the web page (index.html and the app's files).
 *
 * Used by the Vite dev server and `vite preview` (see vite.config.ts). In production, Caddy sends
 * the same headers (the Caddyfile example comes with the production deployment guide).
 *
 * The Content-Security-Policy lists exactly what the page may load or connect to:
 * - its own files ('self'), including the self-hosted MediaPipe models and WebAssembly;
 * - 'wasm-unsafe-eval': MediaPipe runs as WebAssembly (this allows compiling WebAssembly only, not JavaScript eval);
 * - blob: scripts/workers: the Gemini voice audio worklet is created from an in-memory blob;
 * - api.openai.com: the browser starts the OpenAI voice connection (WebRTC) there;
 * - wss://generativelanguage.googleapis.com: the Gemini Live voice WebSocket.
 * WebRTC audio, the microphone and the camera are not controlled by CSP; Permissions-Policy limits
 * camera and microphone to this site.
 */

export interface PolicyOptions {
  /** Vite dev server: allows its inline React refresh script and hot-reload WebSocket. */
  dev: boolean;
  /** Extra connect-src entries, e.g. a local Gemini stand-in for testing (CSP_EXTRA_CONNECT, space separated). */
  extraConnect?: string[];
}

export const PROVIDER_CONNECT = ["https://api.openai.com", "wss://generativelanguage.googleapis.com"];

export function contentSecurityPolicy({ dev, extraConnect = [] }: PolicyOptions): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'wasm-unsafe-eval'", "blob:", ...(dev ? ["'unsafe-inline'"] : [])],
    "worker-src": ["'self'", "blob:"],
    // Radix UI and Recharts add small inline styles at runtime.
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'", "data:"],
    "media-src": ["'self'", "blob:"],
    "connect-src": ["'self'", ...PROVIDER_CONNECT, ...(dev ? ["ws:", "wss:"] : []), ...extraConnect],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

export function securityHeaders(options: PolicyOptions): Record<string, string> {
  return {
    "Content-Security-Policy": contentSecurityPolicy(options),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Permissions-Policy":
      "camera=(self), microphone=(self), display-capture=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=()",
    "Cross-Origin-Opener-Policy": "same-origin",
  };
}

export function extraConnectFromEnv(value: string | undefined): string[] {
  return (value ?? "").split(/\s+/).filter((v) => /^(https?|wss?):\/\/[^\s;,']+$/.test(v));
}
