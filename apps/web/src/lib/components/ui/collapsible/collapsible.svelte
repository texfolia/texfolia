<script lang="ts">
  import { Collapsible as Primitive } from "@ui-sdk/svelte/collapsible";
  import type { ComponentProps } from "svelte";

  import styles from "./collapsible.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { open = $bindable(), class: className = "", ...rest }: Props = $props();
</script>

<Primitive bind:open class="{styles.collapsible} {className}" {...rest} />
