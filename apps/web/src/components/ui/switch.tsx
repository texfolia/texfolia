import type { ComponentProps } from "@solidjs/web"
import * as SwitchPrimitive from "@ui-sdk/solid/switch"
import { omit } from "solid-js"

import { cn } from "#/lib/utils"
type SwitchProps = Omit<
  ComponentProps<typeof SwitchPrimitive.Switch>,
  "class"
> & {
  class?: string
  size?: "sm" | "default"
}
const Switch = (props: SwitchProps) => {
  const rest = omit(props, "class", "children", "size")
  return (
    <SwitchPrimitive.Switch
      {...rest}
      data-size={props.size ?? "default"}
      class={cn(
        "shrink-0 rounded-2xl border-2 group-has-[:focus-visible]/field-label:ring-0 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[size=default]:h-5 data-[size=default]:w-8 data-[size=sm]:h-4 data-[size=sm]:w-6 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-checked:border-primary data-checked:bg-primary group-has-[:focus-visible]/field-label:data-checked:border-primary data-unchecked:border-transparent data-unchecked:bg-input/90 group-has-[:focus-visible]/field-label:data-unchecked:border-transparent peer group/switch relative inline-flex items-center justify-start p-0 transition-all outline-none after:absolute after:-inset-x-3 after:-inset-y-2 data-disabled:cursor-not-allowed data-disabled:opacity-50",
        props.class
      )}
    >
      <SwitchPrimitive.SwitchThumb
        class={cn(
          "rounded-2xl bg-background shadow-sm not-dark:bg-clip-padding group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 data-checked:ltr:translate-x-[calc(100%-4px)] data-checked:rtl:-translate-x-[calc(100%-4px)] dark:data-checked:bg-primary-foreground data-unchecked:ltr:translate-x-0 data-unchecked:rtl:-translate-x-0 dark:data-unchecked:bg-foreground pointer-events-none block rounded-[inherit] ring-0 transition-transform"
        )}
      />
    </SwitchPrimitive.Switch>
  )
}
export { Switch, type SwitchProps }
