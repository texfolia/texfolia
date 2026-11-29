import type { ComponentProps, ReactNode } from "react";

import { InputGroup, InputGroupTextarea } from "#/components/ui/input-group";

export function PromptInput({
  children,
  onKeyDown,
  ...props
}: Omit<ComponentProps<typeof InputGroupTextarea>, "children"> & {
  children: ReactNode;
}) {
  return (
    <InputGroup>
      <InputGroupTextarea
        className="max-h-40 min-h-24 p-3"
        {...props}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (
            event.defaultPrevented ||
            event.nativeEvent.isComposing ||
            event.key !== "Enter" ||
            event.shiftKey
          )
            return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
      />
      {children}
    </InputGroup>
  );
}
