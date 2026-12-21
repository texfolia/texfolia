<script lang="ts">
  import { DialogDescription as Primitive } from "@ui-sdk/svelte/dialog";
  import type { ComponentProps } from "svelte";

  import styles from "./dialog.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.description} {className}" {...rest} />
