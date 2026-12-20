<script lang="ts">
  import { Button as Root } from "@ui-sdk/svelte/button";
  import type { ComponentProps, Snippet } from "svelte";
  import type { HTMLAnchorAttributes } from "svelte/elements";

  import styles from "./button.module.css";

  type Variant =
    "default" | "outline" | "secondary" | "ghost" | "destructive" | "link";
  type Size =
    "default" | "xs" | "sm" | "lg" | "icon" | "icon-xs" | "icon-sm" | "icon-lg";

  type Props = ComponentProps<typeof Root> &
    Partial<
      Pick<HTMLAnchorAttributes, "href" | "target" | "rel" | "download">
    > & {
      variant?: Variant;
      size?: Size;
      children?: Snippet;
    };

  let {
    variant = "default",
    size = "default",
    href,
    class: className = "",
    children,
    ...rest
  }: Props = $props();

  const mergedClass = $derived(
    `${styles.button} ${typeof className === "string" ? className : ""}`.trim(),
  );
</script>

{#if href}
  <a
    {href}
    {...rest as HTMLAnchorAttributes}
    data-variant={variant}
    data-size={size}
    class={mergedClass}
  >
    {#if children}
      {@render children()}
    {/if}
  </a>
{:else}
  <Root
    {...rest}
    {children}
    data-variant={variant}
    data-size={size}
    class={mergedClass}
  />
{/if}
