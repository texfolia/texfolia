<script lang="ts">
  import { DialogContent as Primitive } from "@ui-sdk/svelte/dialog";
  import type { ComponentProps } from "svelte";

  import styles from "./dialog.module.css";

  type Props = ComponentProps<typeof Primitive> & { width?: string };

  let { width, style = "", class: className = "", ...rest }: Props = $props();

  const mergedStyle = $derived(
    width ? `--dialog-width: ${width}; ${style}` : style,
  );
</script>

<Primitive
  class="{styles.content} {className}"
  style={mergedStyle || undefined}
  {...rest}
/>
