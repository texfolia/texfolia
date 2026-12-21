<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLTableAttributes } from "svelte/elements";

  import styles from "./table.module.css";

  interface Props extends HTMLTableAttributes {
    flush?: boolean;
    class?: string;
    tableClass?: string;
    children?: Snippet;
  }

  let {
    flush = false,
    class: className = "",
    tableClass = "",
    children,
    ...rest
  }: Props = $props();
</script>

<div
  data-slot="table-container"
  class="{styles.container} {flush ? styles.containerFlush : ''} {className}"
>
  <table data-slot="table" class="{styles.table} {tableClass}" {...rest}>
    {@render children?.()}
  </table>
</div>
