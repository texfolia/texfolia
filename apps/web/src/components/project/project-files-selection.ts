import { createParts } from "@ui-sdk/solid/primitive";

import { projectFilesSelection } from "~/primitives/project-files-selection";

export const {
  Root: ProjectFilesSelection,
  Item: ProjectFilesSelectionItem,
  Lasso: ProjectFilesSelectionLasso,
} = createParts(projectFilesSelection, {
  root: "div",
  item: "span",
  lasso: "div",
});
