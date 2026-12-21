<script lang="ts">
  import { Separator as UiSeparator } from "@ui-sdk/svelte/separator";

  import styles from "./separator.module.css";

  interface Props {
    orientation?: "horizontal" | "vertical";
    decorative?: boolean;
    class?: string;
  }

  let {
    orientation = "horizontal",
    decorative = true,
    class: className = "",
  }: Props = $props();
</script>

<UiSeparator
  {orientation}
  {decorative}
  class="{styles.separator} {className}"
/>
