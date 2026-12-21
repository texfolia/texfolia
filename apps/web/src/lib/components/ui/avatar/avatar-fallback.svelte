<script lang="ts">
  import { AvatarFallback as Primitive } from "@ui-sdk/svelte/avatar";
  import type { ComponentProps } from "svelte";

  import styles from "./avatar.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.fallback} {className}" {...rest} />
