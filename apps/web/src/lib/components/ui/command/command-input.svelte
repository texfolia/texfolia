<script lang="ts">
  import { Search } from "@lucide/svelte";
  import { CommandInput as Primitive } from "@ui-sdk/svelte/command";
  import type { ComponentProps } from "svelte";

  import styles from "./command.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<div class={styles.inputWrap}>
  <Search aria-hidden="true" />
  <Primitive class={className} {...rest} />
</div>
