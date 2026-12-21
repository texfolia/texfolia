<script lang="ts">
  import { MenuContent as Primitive } from "@ui-sdk/svelte/menu";
  import type { ComponentProps } from "svelte";

  import styles from "./menu.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.content} {className}" {...rest} />
