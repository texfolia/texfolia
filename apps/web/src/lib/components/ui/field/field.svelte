<script lang="ts">
  import { Field as Primitive } from "@ui-sdk/svelte/field";
  import type { ComponentProps } from "svelte";

  import styles from "./field.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.field} {className}" {...rest} />
