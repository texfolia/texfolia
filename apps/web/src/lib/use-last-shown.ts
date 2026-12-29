import { useState } from "react";

/**
 * The value, or the last one there was. A dialog stays on screen while it
 * closes, and this keeps what it says, and so its size, the same until then.
 */
export function useLastShown<Value>(value: Value | null) {
  const [last, setLast] = useState(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
}
