<script lang="ts">
  import { Toolbar as Primitive } from "@ui-sdk/svelte/toolbar";
  import type { ComponentProps } from "svelte";

  import styles from "./toolbar.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.toolbar} {className}" {...rest} />
