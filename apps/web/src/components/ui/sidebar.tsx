import { Menu, X } from "@lucide/solid";
import {
  type DrawerController,
  createDrawerController,
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/solid/drawer";
import { Input } from "@ui-sdk/solid/input";
import {
  createParts,
  usePart,
  usePrimitive,
  type PartProps,
} from "@ui-sdk/solid/primitive";
import { Separator } from "@ui-sdk/solid/separator";
import { Toggle } from "@ui-sdk/solid/toggle";
import {
  createContext,
  createSignal,
  omit,
  onSettled,
  Show,
  useContext,
  type ComponentProps,
  type ParentProps,
} from "solid-js";

import { Button, type ButtonProps } from "./button";
import { sidebar, type SidebarOptions } from "./sidebar-primitive";
import { Skeleton } from "./skeleton";

import styles from "./sidebar.module.css";

type SidebarContextValue = {
  label: () => string;
  mobile: () => boolean;
  drawer: DrawerController;
};

const SidebarContext = createContext<SidebarContextValue>();

export function useSidebar() {
  const context = useContext(SidebarContext);
  if (!context)
    throw new Error("Sidebar parts must be inside SidebarProvider.");
  return context;
}

export function SidebarProvider(
  props: ParentProps<{ label: string; variant?: "inset" | "sidebar" }>,
) {
  const drawer = createDrawerController();
  const [mobile, setMobile] = createSignal(false);
  onSettled(() => {
    const query = window.matchMedia("(width < 48rem)");
    function sync() {
      if (!query.matches) drawer.close();
      setMobile(query.matches);
    }
    setMobile(query.matches);
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  });
  return (
    <SidebarContext value={{ label: () => props.label, mobile, drawer }}>
      <div class={styles.provider} data-variant={props.variant ?? "inset"}>
        {props.children}
      </div>
    </SidebarContext>
  );
}

export function SidebarTrigger(props: { class?: string }) {
  const { drawer, label, mobile } = useSidebar();
  return (
    <Show
      when={mobile()}
      fallback={
        <span
          aria-hidden="true"
          class={[
            "inline-flex shrink-0 items-center justify-center md:hidden",
            props.class ?? "size-10",
          ]}
        >
          <Menu class="size-5" />
        </span>
      }
    >
      <DrawerTrigger
        controller={drawer}
        class={[
          "shrink-0 border-0 bg-transparent p-0 md:hidden",
          props.class ?? "size-10",
        ]}
        aria-label={`Open ${label().toLowerCase()} navigation`}
      >
        <Menu aria-hidden="true" class="size-5" />
      </DrawerTrigger>
    </Show>
  );
}

export function Sidebar(
  props: Omit<SidebarOptions, "onNavigate"> & PartProps<"nav">,
) {
  const { drawer, label, mobile } = useSidebar();
  return (
    <Show
      when={mobile()}
      fallback={<SidebarRoot {...props} aria-label={label()} />}
    >
      <Drawer controller={drawer} side="start" preventEdgeSwipe>
        <DrawerBackdrop />
        <DrawerContent class={styles.drawer} keepMounted>
          <DrawerTitle class="sr-only">{label()} navigation</DrawerTitle>
          <DrawerClose
            aria-label={`Close ${label().toLowerCase()} navigation`}
            class="absolute end-3 top-3 size-10 border-0 bg-transparent p-0"
          >
            <X aria-hidden="true" class="size-5" />
          </DrawerClose>
          <SidebarRoot
            {...props}
            aria-label={label()}
            collapsible={false}
            expanded
            onNavigate={() => drawer.close()}
          />
        </DrawerContent>
      </Drawer>
    </Show>
  );
}

export function SidebarSeparator() {
  return <Separator decorative class={styles.separator} />;
}

export function SidebarInset(props: ParentProps<{ class?: string }>) {
  return <main class={[styles.inset, props.class]}>{props.children}</main>;
}

const SidebarHold = createContext<(held: boolean) => void>();

export function useSidebarHold() {
  const hold = useContext(SidebarHold);
  if (!hold) throw new Error("useSidebarHold must be used inside Sidebar.");
  return hold;
}

function SidebarRoot(props: SidebarOptions & PartProps<"nav">) {
  const handle = usePrimitive(sidebar, () => ({
    collapsible: props.collapsible,
    expanded: props.expanded,
    defaultExpanded: props.defaultExpanded,
    onExpandedChange: props.onExpandedChange,
    onNavigate: props.onNavigate,
  }));
  const rest = omit(
    props,
    "collapsible",
    "expanded",
    "defaultExpanded",
    "onExpandedChange",
    "onNavigate",
  );
  return (
    <SidebarHold value={(held) => handle.api.hold(held)}>
      {usePart(handle, "root", undefined, rest, "nav")}
    </SidebarHold>
  );
}

export const {
  Header: SidebarHeader,
  Content: SidebarContent,
  Footer: SidebarFooter,
  Group: SidebarGroup,
  GroupLabel: SidebarGroupLabel,
  GroupContent: SidebarGroupContent,
  MenuSub: SidebarMenuSub,
  MenuSubItem: SidebarMenuSubItem,
  MenuBadge: SidebarMenuBadge,
  List: SidebarMenu,
  Item: SidebarMenuItem,
  Link: SidebarMenuLink,
  Label: SidebarLabel,
} = createParts(sidebar, {
  header: "div",
  content: "div",
  footer: "div",
  group: "section",
  "group-label": "h2",
  "group-content": "div",
  "menu-sub": "ul",
  "menu-sub-item": "li",
  "menu-badge": "span",
  list: "ul",
  item: "li",
  link: "a",
  label: "span",
});

export function SidebarInput(props: ComponentProps<typeof Input>) {
  return <Input {...props} data-sidebar="input" />;
}

export function SidebarGroupAction(props: ButtonProps) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      {...props}
      data-sidebar="group-action"
    />
  );
}

export function SidebarMenuAction(props: ButtonProps) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      {...props}
      data-sidebar="menu-action"
    />
  );
}

export function SidebarMenuButton(
  props: ComponentProps<typeof Toggle> & {
    size?: "sm" | "default" | "lg";
    variant?: "default" | "outline";
  },
) {
  const rest = omit(props, "size", "variant");
  return (
    <Toggle
      {...rest}
      data-sidebar="menu-button"
      data-size={props.size ?? "default"}
      data-variant={props.variant ?? "default"}
    />
  );
}

export function SidebarMenuSkeleton(props: {
  showIcon?: boolean;
  account?: boolean;
  badge?: boolean;
}) {
  return (
    <div
      aria-busy="true"
      data-slot="sidebar-menu-skeleton"
      data-size={props.account ? "lg" : "default"}
      data-sidebar="menu-button"
    >
      <Show
        when={props.account}
        fallback={
          <Show when={props.showIcon}>
            <Skeleton class="size-4 shrink-0 rounded-sm" />
          </Show>
        }
      >
        <Skeleton class="size-8 shrink-0 rounded-full" />
      </Show>
      <span class="grid min-w-0 flex-1 gap-1 in-data-collapsed:hidden">
        <Skeleton class="h-3.5 w-2/3" />
        <Show when={props.account}>
          <Skeleton class="h-3 w-full" />
        </Show>
      </span>
      <Show when={props.badge || props.account}>
        <Skeleton class="h-3.5 w-5 shrink-0 in-data-collapsed:hidden" />
      </Show>
    </div>
  );
}

export function SidebarMenuSubButton(
  props: ComponentProps<typeof SidebarMenuLink>,
) {
  return (
    <SidebarMenuLink {...props} data-size="sm" data-sidebar="menu-sub-button" />
  );
}
