<script lang="ts">
  import { ChevronRight } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  import styles from "./breadcrumb.module.css";

  interface Props {
    class?: string;
    children?: Snippet;
  }

  let { class: className = "", children }: Props = $props();
</script>

<li
  data-slot="breadcrumb-separator"
  role="presentation"
  aria-hidden="true"
  class="{styles.sep} {className}"
>
  {#if children}
    {@render children()}
  {:else}
    <ChevronRight />
  {/if}
</li>
