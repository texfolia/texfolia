import { getSearchQuery, setSearchQuery } from "@codemirror/search";
import {
  type EditorView,
  type Panel,
  runScopeHandlers,
} from "@codemirror/view";
import { flushSync, mount, unmount } from "svelte";

import SearchPanel from "./source-search-panel.svelte";

export function createSourceSearchPanel(view: EditorView): Panel {
  const dom = document.createElement("div");
  dom.addEventListener("keydown", (event) => {
    if (
      !event.defaultPrevented &&
      runScopeHandlers(view, event, "search-panel")
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  const props = $state({
    view,
    query: getSearchQuery(view.state),
    readOnly: view.state.readOnly,
    onQuery: (query: ReturnType<typeof getSearchQuery>) => {
      if (!query.eq(getSearchQuery(view.state))) {
        view.dispatch({ effects: setSearchQuery.of(query) });
      }
    },
  });
  const component = mount(SearchPanel, { target: dom, props });
  flushSync();
  return {
    dom,
    update(update) {
      props.query = getSearchQuery(update.state);
      props.readOnly = update.state.readOnly;
    },
    mount() {
      dom.querySelector<HTMLInputElement>("[main-field]")?.select();
    },
    destroy() {
      void unmount(component);
    },
  };
}
