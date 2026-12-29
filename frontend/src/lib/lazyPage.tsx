import { Component, lazy, type ComponentType, type ReactNode } from "react";
import { Alert } from "@/components/Alert";
import { Button } from "@/components/ui/button";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Tries again when a part of the app can't be downloaded, which happens on unreliable connections. */
export async function loadWithRetry<T>(load: () => Promise<T>, delays = [1000, 3000]): Promise<T> {
  for (const delay of delays) {
    try {
      return await load();
    } catch {
      await wait(delay);
    }
  }
  return load();
}

/** A page that is downloaded when it is first opened, so the first visit stays small. */
export function lazyPage<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return lazy(() => loadWithRetry(load).then((m) => ({ default: m[name] })));
}

/** Shown when a page can't be downloaded, also after the app was updated while it was open. */
export class PageErrorBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback) return this.props.fallback;
    return (
      <div className="mx-auto w-full max-w-3xl p-6">
        <Alert tone="error" title="This page couldn't be opened">
          <p>The connection may have dropped, or the app was updated. Reload to try again.</p>
          <Button size="sm" className="mt-3" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </Alert>
      </div>
    );
  }
}
