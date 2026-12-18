import { RotateCcw } from "@lucide/solid";
import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerAreaThumb,
  ColorPickerEyeDropper,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSliderThumb,
  ColorPickerSwatch,
  ColorPickerSwatches,
  ColorPickerSwatchItem,
} from "@ui-sdk/solid/color-picker";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/solid/popover";
import { createMemo, For, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { contrast, hex, isHex, type Hex } from "~/lib/editor/themes/color";
import type { Palette, Role } from "~/lib/editor/themes/roles";

import styles from "./appearance-page.module.css";

export function TokenRow(props: {
  role: Role;
  palette: Palette;
  overridden: boolean;
  swatches: readonly Hex[];
  onSetColor: (value: Hex) => void;
  onResetColor: () => void;
}) {
  const color = () => props.palette[props.role.key];
  const lowContrast = createMemo(() => {
    const check = props.role.contrast;
    if (!check) return undefined;
    const against = props.palette[check.against ?? "background"];
    const ratio = contrast(color(), against);
    return ratio < check.minimum ? ratio : undefined;
  });

  return (
    <div class={styles.tokenRow}>
      <span class={styles.tokenLabel}>
        <span>{props.role.label}</span>
        <Show when={props.role.sample}>
          {(sample) => (
            <code
              class="truncate font-mono text-[0.7rem]"
              style={{ color: color() }}
            >
              {sample()}
            </code>
          )}
        </Show>
      </span>
      <span class={styles.tokenMeta}>
        <Show when={lowContrast()}>
          {(ratio) => (
            <span
              class="text-destructive font-mono text-[0.6875rem] font-medium tabular-nums"
              title={`Contrast ratio ${ratio().toFixed(1)}:1 is below ${props.role.contrast!.minimum}:1`}
            >
              {ratio().toFixed(1)}:1
            </span>
          )}
        </Show>
        <span class="text-muted-foreground font-mono text-[0.7rem] tabular-nums">
          {color()}
        </span>
      </span>
      <Show
        when={props.overridden}
        fallback={
          <span class="text-muted-foreground text-[0.6875rem]">Auto</span>
        }
      >
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Reset ${props.role.label} to auto`}
          onClick={props.onResetColor}
        >
          <RotateCcw aria-hidden="true" class="size-3" />
        </Button>
      </Show>
      <ColorPicker
        class="w-fit"
        aria-label={props.role.label}
        format="hex"
        value={color()}
        onValueChange={(next) => {
          const normalized = next.toLowerCase();
          if (isHex(normalized)) props.onSetColor(hex(normalized));
        }}
      >
        <Popover>
          <PopoverTrigger
            class={styles.swatchTrigger}
            style={{ background: color() }}
            aria-label={`Edit ${props.role.label} color`}
          />
          <PopoverContent
            class="bg-popover text-popover-foreground border-border z-50 grid w-64 gap-3 rounded-xl border p-3 shadow-lg"
            side="bottom"
            align="end"
            sideOffset={6}
          >
            <PopoverTitle class="text-xs font-medium">
              {props.role.label}
            </PopoverTitle>
            <ColorPickerArea>
              <ColorPickerAreaThumb />
            </ColorPickerArea>
            <ColorPickerSlider channel="hue">
              <ColorPickerSliderThumb />
            </ColorPickerSlider>
            <div class={styles.pickerRow}>
              <ColorPickerSwatch />
              <ColorPickerInput aria-label={`${props.role.label} hex`} />
              <ColorPickerEyeDropper
                aria-label={`Pick ${props.role.label} from screen`}
              />
            </div>
            <ColorPickerSwatches
              class="flex flex-wrap gap-1.5"
              aria-label={`Theme colors for ${props.role.label}`}
            >
              <For each={props.swatches}>
                {(swatch) => <ColorPickerSwatchItem value={swatch} />}
              </For>
            </ColorPickerSwatches>
          </PopoverContent>
        </Popover>
      </ColorPicker>
    </div>
  );
}
