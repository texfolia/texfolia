<script lang="ts">
  import { AlertDialogDescription as Primitive } from "@ui-sdk/svelte/alert-dialog";
  import type { ComponentProps } from "svelte";

  import styles from "./alert-dialog.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.description} {className}" {...rest} />
