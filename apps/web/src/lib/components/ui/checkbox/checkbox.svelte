<script lang="ts">
  import { Check, Minus } from "@lucide/svelte";
  import {
    Checkbox as UiCheckbox,
    CheckboxIndicator,
  } from "@ui-sdk/svelte/checkbox";

  import styles from "./checkbox.module.css";

  interface Props {
    checked?: boolean;
    defaultChecked?: boolean;
    indeterminate?: boolean;
    disabled?: boolean;
    name?: string;
    value?: string;
    "aria-label"?: string;
    class?: string;
    onCheckedChange?: (checked: boolean) => void;
  }

  let {
    checked = $bindable(),
    defaultChecked,
    indeterminate = false,
    disabled = false,
    name,
    value,
    "aria-label": ariaLabel,
    class: className = "",
    onCheckedChange,
  }: Props = $props();
</script>

{#if checked !== undefined}
  <UiCheckbox
    bind:checked
    {indeterminate}
    {disabled}
    {name}
    {value}
    aria-label={ariaLabel}
    onCheckedChange={(next) => onCheckedChange?.(next === true)}
    class="{styles.checkbox} {className}"
  >
    <CheckboxIndicator class={styles.indicator}>
      {#if indeterminate}
        <Minus aria-hidden="true" />
      {:else}
        <Check aria-hidden="true" />
      {/if}
    </CheckboxIndicator>
  </UiCheckbox>
{:else}
  <UiCheckbox
    {defaultChecked}
    {indeterminate}
    {disabled}
    {name}
    {value}
    aria-label={ariaLabel}
    onCheckedChange={(next) => onCheckedChange?.(next === true)}
    class="{styles.checkbox} {className}"
  >
    <CheckboxIndicator class={styles.indicator}>
      {#if indeterminate}
        <Minus aria-hidden="true" />
      {:else}
        <Check aria-hidden="true" />
      {/if}
    </CheckboxIndicator>
  </UiCheckbox>
{/if}
