import type { ReactNode } from "react";

import { InputGroup } from "#/components/ui/input-group";

/** The assistant's message box: a rich-text input with controls below it. */
export function PromptInput({
  children,
  disabled,
}: {
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <InputGroup
      data-disabled={disabled || undefined}
      className="h-auto flex-col items-stretch"
    >
      {children}
    </InputGroup>
  );
}
