import { useEffect, useState } from "react";

import { whenIdle } from "#/lib/idle";

/**
 * Whether the browser has been idle since `ready` became true, for requests
 * the page does not need to show itself. Stays true once it is.
 */
export function useIdle(ready = true) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!ready || idle) return;
    return whenIdle(() => setIdle(true));
  }, [ready, idle]);
  return idle;
}
