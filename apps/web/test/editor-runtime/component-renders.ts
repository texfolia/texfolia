declare global {
  interface Window {
    /** How often each component rendered, counted by `componentRenders`. */
    componentRenders: Record<string, number>;
  }
}

/**
 * Counts each component's renders, as React DevTools does: React reports
 * every commit to this hook, and a component rendered when its fiber
 * performed work. Subtrees that bailed out keep their child fibers, so the
 * walk skips them.
 */
export function componentRenders() {
  type Fiber = {
    tag: number;
    type: unknown;
    flags: number;
    child: Fiber | null;
    sibling: Fiber | null;
    alternate: Fiber | null;
  };
  const performedWork = 1;
  // Function, class, forwardRef, memo and simple memo components.
  const components = new Set([0, 1, 11, 14, 15]);
  const counts: Record<string, number> = {};
  window.componentRenders = counts;
  const name = (type: unknown): string | undefined => {
    if (!type) return undefined;
    if (typeof type === "function")
      return (
        (type as { displayName?: string }).displayName ??
        (type as { name?: string }).name
      );
    const inner = type as { type?: unknown; render?: unknown };
    return name(inner.type ?? inner.render);
  };
  const count = (fiber: Fiber) => {
    const key = name(fiber.type);
    if (key) counts[key] = (counts[key] ?? 0) + 1;
  };
  const mounted = (fiber: Fiber | null) => {
    for (let node = fiber; node; node = node.sibling) {
      if (components.has(node.tag)) count(node);
      mounted(node.child);
    }
  };
  const updated = (next: Fiber, previous: Fiber) => {
    if (components.has(next.tag) && next.flags & performedWork) count(next);
    if (next.child === previous.child) return;
    for (let child = next.child; child; child = child.sibling)
      if (child.alternate) updated(child, child.alternate);
      else {
        if (components.has(child.tag)) count(child);
        mounted(child.child);
      }
  };
  const noop = () => {};
  Object.assign(window, {
    __REACT_DEVTOOLS_GLOBAL_HOOK__: {
      supportsFiber: true,
      renderers: new Map(),
      inject: () => 1,
      checkDCE: noop,
      onScheduleFiberRoot: noop,
      onCommitFiberUnmount: noop,
      onPostCommitFiberRoot: noop,
      onCommitFiberRoot(_id: number, root: { current: Fiber }) {
        const current = root.current;
        if (current.alternate) updated(current, current.alternate);
        else mounted(current.child);
      },
    },
  });
}

/** Returns the counts since the last call, and starts counting again. */
export function takeComponentRenders() {
  const taken = { ...window.componentRenders };
  for (const key of Object.keys(window.componentRenders))
    delete window.componentRenders[key];
  return taken;
}
