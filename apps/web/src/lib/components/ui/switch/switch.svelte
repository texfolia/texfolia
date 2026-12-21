<script lang="ts">
  import { Switch as UiSwitch, SwitchThumb } from "@ui-sdk/svelte/switch";

  import styles from "./switch.module.css";

  interface Props {
    checked?: boolean;
    defaultChecked?: boolean;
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
    disabled = false,
    name,
    value,
    "aria-label": ariaLabel,
    class: className = "",
    onCheckedChange,
  }: Props = $props();
</script>

{#if checked !== undefined}
  <UiSwitch
    bind:checked
    {disabled}
    {name}
    {value}
    aria-label={ariaLabel}
    onCheckedChange={(next) => onCheckedChange?.(next)}
    class="{styles.switch} {className}"
  >
    <SwitchThumb class={styles.thumb} />
  </UiSwitch>
{:else}
  <UiSwitch
    {defaultChecked}
    {disabled}
    {name}
    {value}
    aria-label={ariaLabel}
    onCheckedChange={(next) => onCheckedChange?.(next)}
    class="{styles.switch} {className}"
  >
    <SwitchThumb class={styles.thumb} />
  </UiSwitch>
{/if}
