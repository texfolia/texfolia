<script lang="ts">
  import { AlertDialogTrigger as Primitive } from "@ui-sdk/svelte/alert-dialog";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class={className} {...rest} />
