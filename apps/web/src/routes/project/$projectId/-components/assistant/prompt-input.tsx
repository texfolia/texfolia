import { InputGroup } from "@texfolia/ui/components/input-group";
import type { ReactNode } from "react";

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
