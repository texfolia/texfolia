<script lang="ts">
  import { ProgressIndicator as Primitive } from "@ui-sdk/svelte/progress";
  import type { ComponentProps } from "svelte";

  import styles from "./progress.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.indicator} {className}" {...rest} />
