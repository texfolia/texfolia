<script lang="ts">
  import { TreeItemIndicator as Primitive } from "@ui-sdk/svelte/tree";
  import type { ComponentProps } from "svelte";

  import styles from "./tree.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.indicator} {className}" {...rest} />
