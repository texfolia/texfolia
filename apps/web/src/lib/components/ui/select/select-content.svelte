<script lang="ts">
  import { SelectContent as Primitive } from "@ui-sdk/svelte/select";
  import type { ComponentProps } from "svelte";

  import styles from "./select.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.content} {className}" {...rest} />
