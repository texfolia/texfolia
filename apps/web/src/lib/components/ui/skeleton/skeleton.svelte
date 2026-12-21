<script lang="ts">
  import styles from "./skeleton.module.css";

  interface Props {
    class?: string;
    style?: string;
  }

  let { class: className = "", style }: Props = $props();
</script>

<div
  data-slot="skeleton"
  aria-hidden="true"
  class="{styles.skeleton} {className}"
  {style}
></div>
