import {
  createParts,
  usePart,
  usePrimitive,
  type PartProps,
} from "@ui-sdk/solid/primitive";
import { createContext, omit, useContext } from "solid-js";

import { sidebar, type SidebarOptions } from "./sidebar";

const SidebarHold = createContext<(held: boolean) => void>();

export function useSidebarHold() {
  const hold = useContext(SidebarHold);
  if (!hold) throw new Error("useSidebarHold must be used inside Sidebar.");
  return hold;
}

export function Sidebar(props: SidebarOptions & PartProps<"nav">) {
  const handle = usePrimitive(sidebar, () => ({
    collapsible: props.collapsible,
    expanded: props.expanded,
    defaultExpanded: props.defaultExpanded,
    onExpandedChange: props.onExpandedChange,
  }));
  const rest = omit(
    props,
    "collapsible",
    "expanded",
    "defaultExpanded",
    "onExpandedChange",
  );
  return (
    <SidebarHold value={(held) => handle.api.hold(held)}>
      {usePart(handle, "root", undefined, rest, "nav")}
    </SidebarHold>
  );
}

export const {
  Content: SidebarContent,
  Footer: SidebarFooter,
  Group: SidebarGroup,
  GroupLabel: SidebarGroupLabel,
  List: SidebarList,
  Item: SidebarItem,
  Link: SidebarLink,
  Label: SidebarLabel,
} = createParts(sidebar, {
  content: "div",
  footer: "div",
  group: "section",
  "group-label": "h2",
  list: "ul",
  item: "li",
  link: "a",
  label: "span",
});
