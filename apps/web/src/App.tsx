import { LucideProvider } from "@lucide/solid";
import { useLocation } from "@solidjs/router";
import { HotkeysProvider } from "@tanstack/solid-hotkeys";
import { Loading, Show, type ParentProps } from "solid-js";

import { AgentApprovals } from "~/components/agent-approvals";
import { PageSkeleton } from "~/components/ui/page-skeleton";
import { ThemeProvider } from "~/providers/theme-provider";
import { Router } from "~/router";

import "./App.css";

function PageSurface(props: ParentProps) {
  const location = useLocation();
  const inApp = () =>
    /^\/(?:projects|project|settings)(?:\/|$)/.test(location.pathname);
  return (
    <Show when={inApp()} fallback={props.children}>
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
