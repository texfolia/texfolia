<script lang="ts">
  import { Command as Primitive } from "@ui-sdk/svelte/command";
  import type { ComponentProps } from "svelte";

  import styles from "./command.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.command} {className}" {...rest} />
