export type ProjectsView = "grid" | "list";

const viewKey = "texfolia:projects-view";

export function savedProjectsView(): ProjectsView {
  try {
    return localStorage.getItem(viewKey) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}

export function saveProjectsView(view: ProjectsView) {
  try {
    localStorage.setItem(viewKey, view);
  } catch {
    // Blocked storage only forgets the choice.
  }
}
