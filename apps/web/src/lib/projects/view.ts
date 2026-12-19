import { getRequestEvent } from "@solidjs/web";

export type ProjectsView = "grid" | "list";

const viewKey = "texfolia-projects-view";
let currentView: ProjectsView | undefined;

export function savedProjectsView(): ProjectsView {
  if (currentView) return currentView;
  const cookies =
    typeof document === "undefined"
      ? getRequestEvent()?.request.headers.get("cookie")
      : document.cookie;
  return cookies?.split(/;\s*/).includes(`${viewKey}=list`) ? "list" : "grid";
}

export function saveProjectsView(view: ProjectsView) {
  currentView = view;
  void globalThis.cookieStore
    ?.set({
      name: viewKey,
      value: view,
      path: "/",
      expires: Date.now() + 31536000000,
    })
    .catch(() => {});
}
