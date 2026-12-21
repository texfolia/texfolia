<script lang="ts">
  import { Button as UiButton } from "@ui-sdk/svelte/button";
  import type { Snippet } from "svelte";
  import type {
    HTMLAnchorAttributes,
    HTMLButtonAttributes,
  } from "svelte/elements";

  import Spinner from "../spinner/spinner.svelte";

  import styles from "./button.module.css";

  export type ButtonVariant =
    | "default"
    | "outline"
    | "secondary"
    | "ghost"
    | "destructive"
    | "destructive-outline"
    | "link";

  export type ButtonSize =
    | "xs"
    | "sm"
    | "default"
    | "lg"
    | "xl"
    | "icon-xs"
    | "icon-sm"
    | "icon"
    | "icon-lg"
    | "icon-xl";

  interface Props {
    variant?: ButtonVariant;
    size?: ButtonSize;
    href?: string;
    loading?: boolean;
    disabled?: boolean;
    type?: "button" | "submit" | "reset";
    class?: string;
    children?: Snippet;
    onclick?: (event: MouseEvent) => unknown;
    "aria-label"?: string;
    "aria-busy"?: HTMLButtonAttributes["aria-busy"];
    title?: string;
    id?: string;
    form?: string;
    target?: HTMLAnchorAttributes["target"];
    rel?: HTMLAnchorAttributes["rel"];
    download?: HTMLAnchorAttributes["download"];
    [key: string]: unknown;
  }

  let {
    variant = "default",
    size = "default",
    href,
    loading = false,
    disabled = false,
    type = "button",
    class: className = "",
    children,
    ...rest
  }: Props = $props();

  const mergedClass = $derived(`${styles.button} ${className}`.trim());
</script>

{#if href}
  <UiButton
    class={mergedClass}
    data-variant={variant}
    data-size={size}
    data-loading={loading ? "" : undefined}
    disabled={disabled || loading}
    {...rest}
  >
    {#snippet render({ props })}
      <a {...props} {href}>
        {@render children?.()}
        {#if loading}
          <span class={styles.spinnerWrap} aria-hidden="true">
            <Spinner size="sm" />
          </span>
        {/if}
      </a>
    {/snippet}
  </UiButton>
{:else}
  <UiButton
    {type}
    class={mergedClass}
    data-variant={variant}
    data-size={size}
    data-loading={loading ? "" : undefined}
    disabled={disabled || loading}
    {...rest}
  >
    {@render children?.()}
    {#if loading}
      <span class={styles.spinnerWrap} aria-hidden="true">
        <Spinner size="sm" />
      </span>
    {/if}
  </UiButton>
{/if}
