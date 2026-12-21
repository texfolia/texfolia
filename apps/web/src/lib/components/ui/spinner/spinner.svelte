<script lang="ts">
  import { Loader2 } from "@lucide/svelte";

  import styles from "./spinner.module.css";

  interface Props {
    size?: "sm" | "default" | "lg";
    class?: string;
    label?: string;
  }

  let { size = "default", class: className = "", label }: Props = $props();
</script>

<Loader2
  class="{styles.spinner} {className}"
  data-slot="spinner"
  data-size={size}
  role={label ? "status" : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : "true"}
/>
