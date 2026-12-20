import { LucideProvider } from "@lucide/solid";
import { useLocation } from "@solidjs/router";
import { HotkeysProvider } from "@tanstack/solid-hotkeys";
import { Loading, type ParentProps, Show } from "solid-js";

import { AgentApprovals } from "~/components/workspace/agent-approvals";
import { PageSkeleton } from "~/layouts/page-skeleton";
import { usesWorkspaceTheme } from "~/lib/editor/themes/page-theme";
import { ThemeProvider } from "~/providers/theme-provider";
import { Router } from "~/router";

import "./App.css";

function PageSurface(props: ParentProps) {
  const location = useLocation();
  return (
    <Show
      when={usesWorkspaceTheme(location.pathname)}
      fallback={props.children}
    >
      <ThemeProvider>{props.children}</ThemeProvider>
    </Show>
  );
}

export default function App() {
  return (
    <HotkeysProvider>
      <LucideProvider strokeWidth={1}>
        <Router>
          {(props) => (
            <PageSurface>
              <Loading fallback={<PageSkeleton />}>
                {props.children}
                <AgentApprovals />
              </Loading>
            </PageSurface>
          )}
        </Router>
      </LucideProvider>
    </HotkeysProvider>
  );
}
