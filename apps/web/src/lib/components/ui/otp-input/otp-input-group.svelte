<script lang="ts">
  import { OTPInputGroup as Primitive } from "@ui-sdk/svelte/otp-input";
  import type { ComponentProps } from "svelte";

  import styles from "./otp-input.module.css";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class="{styles.group} {className}" {...rest} />
