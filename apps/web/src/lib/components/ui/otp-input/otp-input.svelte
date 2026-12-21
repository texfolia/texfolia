<script lang="ts">
  import { OTPInput as Primitive } from "@ui-sdk/svelte/otp-input";
  import type { ComponentProps } from "svelte";

  import styles from "./otp-input.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { value = $bindable(), class: className = "", ...rest }: Props = $props();
</script>

<Primitive bind:value class="{styles.root} {className}" {...rest} />
