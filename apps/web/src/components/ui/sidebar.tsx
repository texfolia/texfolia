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
import {
  createParts,
  usePart,
  usePrimitive,
  type PartProps,
} from "@ui-sdk/solid/primitive";
import {
  createContext,
  createSignal,
  omit,
  onSettled,
  Show,
  useContext,
  type ParentProps,
} from "solid-js";

import {
  sidebar,
  type SidebarOptions,
} from "~/components/ui/sidebar-primitive";

import styles from "~/styles/sidebar.module.css";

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
  props: ParentProps<{
    label: string;
    variant?: "sidebar" | "inset";
  }>,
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
      <div class={styles.provider} data-variant={props.variant ?? "sidebar"}>
        {props.children}
      </div>
    </SidebarContext>
  );
}

export function SidebarTrigger() {
  const { drawer, label, mobile } = useSidebar();
  return (
    <Show
      when={mobile()}
      fallback={
        <span
          aria-hidden="true"
          class="inline-flex size-10 shrink-0 items-center justify-center md:hidden"
        >
          <Menu class="size-5" />
        </span>
      }
    >
      <DrawerTrigger
        controller={drawer}
        class="size-10 border-0 bg-transparent p-0 md:hidden"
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
  list: "ul",
  item: "li",
  link: "a",
  label: "span",
});
