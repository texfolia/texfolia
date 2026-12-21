<script lang="ts">
  import { X } from "@lucide/svelte";
  import {
    Input as UiInput,
    InputClear,
    InputGroup,
  } from "@ui-sdk/svelte/input";
  import type { Snippet } from "svelte";
  import type { HTMLInputAttributes } from "svelte/elements";

  import styles from "./input.module.css";

  interface Props {
    value?: string;
    defaultValue?: string;
    size?: "sm" | "default" | "lg";
    clearable?: boolean;
    leading?: Snippet;
    trailing?: Snippet;
    class?: string;
    inputClass?: string;
    name?: string;
    id?: string;
    type?: HTMLInputAttributes["type"];
    placeholder?: string;
    required?: boolean;
    disabled?: boolean;
    readonly?: boolean;
    autocomplete?: HTMLInputAttributes["autocomplete"];
    min?: HTMLInputAttributes["min"];
    max?: HTMLInputAttributes["max"];
    step?: HTMLInputAttributes["step"];
    maxlength?: number;
    "aria-label"?: string;
    onValueChange?: (value: string) => void;
    oninput?: HTMLInputAttributes["oninput"];
    onkeydown?: HTMLInputAttributes["onkeydown"];
    [key: string]: unknown;
  }

  let {
    value = $bindable(),
    defaultValue,
    size = "default",
    clearable = false,
    leading,
    trailing,
    class: className = "",
    inputClass = "",
    onValueChange,
    ...rest
  }: Props = $props();
  const grouped = $derived(Boolean(leading || trailing || clearable));
</script>

{#if grouped}
  <InputGroup
    data-slot="input-control"
    data-size={size}
    class="{styles.control} {className}"
  >
    {#if leading}
      <span class={styles.addon} aria-hidden="true">
        {@render leading()}
      </span>
    {/if}

    {#if value !== undefined}
      <UiInput
        bind:value
        onValueChange={(next) => onValueChange?.(next)}
        class="{styles.input} {inputClass}"
        {...rest}
      />
    {:else}
      <UiInput
        {defaultValue}
        onValueChange={(next) => onValueChange?.(next)}
        class="{styles.input} {inputClass}"
        {...rest}
      />
    {/if}

    {#if clearable && value}
      <InputClear
        aria-label="Clear"
        class={styles.clear}
        onclick={() => {
          value = "";
          onValueChange?.("");
        }}
      >
        <X aria-hidden="true" />
      </InputClear>
    {/if}

    {#if trailing}
      {@render trailing()}
    {/if}
  </InputGroup>
{:else if value !== undefined}
  <UiInput
    data-size={size}
    bind:value
    onValueChange={(next) => onValueChange?.(next)}
    class="{styles.standalone} {className} {inputClass}"
    {...rest}
  />
{:else}
  <UiInput
    data-size={size}
    {defaultValue}
    onValueChange={(next) => onValueChange?.(next)}
    class="{styles.standalone} {className} {inputClass}"
    {...rest}
  />
{/if}
