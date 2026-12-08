import { type ComponentType, lazy, type ReactNode, Suspense } from "react";

/**
 * Lazy-loads a component only in the browser. Callers pass
 * `import.meta.env.SSR ? null : async () => ...` so Vite constant-folds the
 * dynamic import away during the server build and keeps client-only UI/charts
 * out of `dist/server`.
 */
export function clientLazy<P extends object = Record<string, never>>(
  load: (() => Promise<ComponentType<P>>) | null,
): (props: P) => ReactNode {
  if (!load) return () => null;
  const Component = lazy(async () => ({ default: await load() }));
  return function ClientLazy(props: P) {
    return (
      <Suspense fallback={null}>
        <Component {...props} />
      </Suspense>
    );
  };
}
