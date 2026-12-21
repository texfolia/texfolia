<script lang="ts">
  import {
    AlertCircle,
    AlertTriangle,
    CheckCircle2,
    Info,
  } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import styles from "./alert.module.css";

  export type AlertVariant =
    "default" | "info" | "success" | "warning" | "error";

  interface Props extends HTMLAttributes<HTMLDivElement> {
    variant?: AlertVariant;
    role?: "alert" | "status";
    class?: string;
    children?: Snippet;
  }

  let {
    variant = "default",
    role,
    class: className = "",
    children,
    ...rest
  }: Props = $props();

  const resolvedRole = $derived(
    role ?? (variant === "error" || variant === "warning" ? "alert" : "status"),
  );
</script>

<div
  data-slot="alert"
  data-variant={variant}
  role={resolvedRole}
  class="{styles.alert} {className}"
  {...rest}
>
  <span class={styles.icon} aria-hidden="true">
    {#if variant === "error"}
      <AlertCircle />
    {:else if variant === "warning"}
      <AlertTriangle />
    {:else if variant === "success"}
      <CheckCircle2 />
    {:else}
      <Info />
    {/if}
  </span>
  <div class={styles.body}>
    {@render children?.()}
  </div>
</div>
