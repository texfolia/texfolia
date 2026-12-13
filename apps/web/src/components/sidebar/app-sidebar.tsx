import type { JSX } from "@solidjs/web";
import { PartAttributesProvider } from "@ui-sdk/solid/primitive";
import { Show, type ParentProps } from "solid-js";

import { sidebar } from "./sidebar";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarItem,
  SidebarLabel,
  SidebarLink,
} from "./sidebar-parts";

const classes: Record<string, string> = {
  root: "bg-muted flex h-full w-60 shrink-0 flex-col gap-4 overflow-x-hidden overflow-y-auto p-2 transition-[width] duration-200 ease-out data-collapsed:w-12",
  content: "flex min-h-0 flex-1 flex-col gap-4",
  footer: "group/footer shrink-0",
  group: "grid gap-0.5",
  "group-label":
    "text-muted-foreground h-6 truncate px-2 text-xs leading-6 font-medium transition-opacity data-collapsed:opacity-0",
  list: "grid gap-0.5",
  link: "text-muted-foreground hover:bg-background/70 hover:text-foreground data-current:bg-background data-current:text-foreground focus-visible:ring-ring relative flex h-8 w-full min-w-0 shrink-0 items-center gap-2 overflow-hidden rounded-md px-2 text-sm whitespace-nowrap outline-none focus-visible:ring-2 data-collapsed:w-8 [&>svg]:size-4 [&>svg]:shrink-0",
  label: "min-w-0 truncate data-collapsed:sr-only",
};

export const appSidebarLinkClass = classes.link!;

export function AppSidebar(
  props: ParentProps<{
    label: string;
    collapsible?: boolean;
    footer?: JSX.Element;
  }>,
) {
  return (
    <PartAttributesProvider
      primitive={sidebar}
      attributes={(slot, partProps) => ({
        ...partProps,
        class: [classes[slot] ?? "", partProps.class],
      })}
    >
      <Sidebar aria-label={props.label} collapsible={props.collapsible}>
        <SidebarContent>{props.children}</SidebarContent>
        <Show when={props.footer}>
          <SidebarFooter>{props.footer}</SidebarFooter>
        </Show>
      </Sidebar>
    </PartAttributesProvider>
  );
}

export function AppSidebarLink(
  props: ParentProps<{ href: string; label: string; current?: boolean }>,
) {
  return (
    <SidebarItem>
      <SidebarLink href={props.href} current={props.current}>
        {props.children}
        <SidebarLabel>{props.label}</SidebarLabel>
      </SidebarLink>
    </SidebarItem>
  );
}

export function AppShell(
  props: ParentProps<{ sidebar: JSX.Element; class?: string }>,
) {
  return (
    <div class="bg-muted flex h-dvh overflow-hidden">
      {props.sidebar}
      <main
        class={[
          "bg-background border-border my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border shadow-sm",
          props.class ?? "",
        ]}
      >
        {props.children}
      </main>
    </div>
  );
}
