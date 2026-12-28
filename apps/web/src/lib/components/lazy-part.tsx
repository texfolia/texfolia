import { CatchBoundary } from "@tanstack/react-router";
import { type ComponentType, lazy, useState } from "react";

import { Button } from "#lib/components/ui/button.tsx";

export interface LoadFailedProps {
  retry: () => void;
}

function LoadFailed({ retry }: LoadFailedProps) {
  return (
    <div className="flex flex-col items-start gap-2 p-4 text-sm" role="alert">
      <p>This did not load. Check your connection, then try again.</p>
      <Button size="sm" variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}

/**
 * A component whose code loads when it first shows, or with `preload` before
 * that. A failure stays inside it, so the rest of the page and its edits remain.
 */
export function lazyPart<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
  Failed: ComponentType<LoadFailedProps> = LoadFailed,
) {
  const start = () => lazy(async () => ({ default: await load() }));
  // React remembers a failure, so trying again takes a new component.
  let Loaded = start();
  function LazyPart(props: Props) {
    const [attempt, setAttempt] = useState(0);
    return (
      <CatchBoundary
        getResetKey={() => attempt}
        errorComponent={() => (
          <Failed
            retry={() => {
              Loaded = start();
              setAttempt(attempt + 1);
            }}
          />
        )}
      >
        <Loaded {...props} />
      </CatchBoundary>
    );
  }
  const preload = () => void load().catch(() => {});
  return Object.assign(LazyPart, { preload });
}
