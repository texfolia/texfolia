<script lang="ts">
  import { Textarea as UiTextarea } from "@ui-sdk/svelte/textarea";
  import type { HTMLTextareaAttributes } from "svelte/elements";

  import styles from "./textarea.module.css";

  interface Props {
    value?: string;
    defaultValue?: string;
    size?: "sm" | "default";
    class?: string;
    textareaClass?: string;
    name?: string;
    id?: string;
    rows?: number;
    placeholder?: string;
    required?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    "aria-label"?: string;
    onValueChange?: (value: string) => void;
    onkeydown?: HTMLTextareaAttributes["onkeydown"];
    [key: string]: unknown;
  }

  let {
    value = $bindable(),
    defaultValue,
    size = "default",
    class: className = "",
    textareaClass = "",
    onValueChange,
    ...rest
  }: Props = $props();
</script>

<span
  data-slot="textarea-control"
  data-size={size}
  class="{styles.control} {className}"
>
  {#if value !== undefined}
    <UiTextarea
      bind:value
      onValueChange={(next) => onValueChange?.(next)}
      class="{styles.textarea} {textareaClass}"
      {...rest}
    />
  {:else}
    <UiTextarea
      {defaultValue}
      onValueChange={(next) => onValueChange?.(next)}
      class="{styles.textarea} {textareaClass}"
      {...rest}
    />
  {/if}
</span>
