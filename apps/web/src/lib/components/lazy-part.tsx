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
  let loaded: ComponentType<Props> | undefined;
  const start = () => lazy(async () => ({ default: (loaded = await load()) }));
  // React remembers a failure, so trying again takes a new component.
  let Loading = start();
  function LazyPart(props: Props) {
    const [attempt, setAttempt] = useState(0);
    // Code that is here already shows at once, without a fallback before it.
    const [Part, setPart] = useState<ComponentType<Props>>(
      () => loaded ?? Loading,
    );
    return (
      <CatchBoundary
        getResetKey={() => attempt}
        errorComponent={() => (
          <Failed
            retry={() => {
              Loading = start();
              setPart(() => Loading);
              setAttempt(attempt + 1);
            }}
          />
        )}
      >
        <Part {...props} />
      </CatchBoundary>
    );
  }
  function preload() {
    if (loaded) return;
    load().then(
      (part) => (loaded = part),
      () => {},
    );
  }
  return Object.assign(LazyPart, { preload });
}
