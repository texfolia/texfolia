import { getContext, setContext } from "svelte";

const APP_SHELL_KEY = Symbol("texfolia:app-shell");

export interface AppShellContext {
  openMobileNav: () => void;
}

export function setAppShellContext(ctx: AppShellContext) {
  setContext(APP_SHELL_KEY, ctx);
}

export function getAppShellContext(): AppShellContext | undefined {
  return getContext<AppShellContext | undefined>(APP_SHELL_KEY);
}
