import { createParts } from "@ui-sdk/solid/primitive";

import { inlineName } from "~/primitives/inline-name";

const { Root: InlineName, Input: InlineNameInput } = createParts(inlineName, {
  input: "input",
});

export { InlineName, InlineNameInput };
