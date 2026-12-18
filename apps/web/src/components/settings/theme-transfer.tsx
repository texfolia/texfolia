import { Copy, Download, Upload } from "@lucide/solid";
import { FileInput, FileInputTrigger } from "@ui-sdk/solid/file-input";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/solid/popover";
import { Textarea } from "@ui-sdk/solid/textarea";
import { createSignal, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import {
  exportTheme,
  importTheme,
  type Appearance,
} from "~/lib/editor/themes/appearance";
import type { Mode, Palette } from "~/lib/editor/themes/roles";

import styles from "./appearance-page.module.css";
import controlStyles from "~/components/ui/button.module.css";

export function ThemeTransfer(props: {
  appearance: Appearance;
  palettes: Record<Mode, Palette>;
  onImport: (appearance: Appearance) => void;
}) {
  const [importOpen, setImportOpen] = createSignal(false);
  const [importText, setImportText] = createSignal("");
  const [importError, setImportError] = createSignal("");
  const [exportStatus, setExportStatus] = createSignal("");
  function exportJson() {
    return exportTheme(props.palettes);
  }

  function downloadExport() {
    const blob = new Blob([exportJson()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "texfolia-theme.json";
    link.click();
    URL.revokeObjectURL(url);
    setExportStatus("Downloaded texfolia-theme.json");
  }

  async function copyExport() {
    try {
      await navigator.clipboard.writeText(exportJson());
      setExportStatus("Copied theme JSON");
    } catch {
      setExportStatus("Could not copy to clipboard");
    }
  }

  function applyImport(text: string) {
    const parsed = importTheme(text);
    if (!parsed) {
      setImportError("Not a valid Texfolia theme JSON file.");
      return;
    }
    setImportError("");
    setImportText("");
    setImportOpen(false);
    props.onImport({
      ...props.appearance,
      light: "custom/light",
      dark: "custom/dark",
      custom: parsed,
    });
  }

  async function onFileSelected(file: File | undefined) {
    if (!file) return;
    try {
      applyImport(await file.text());
    } catch {
      setImportError("Could not read this file.");
    }
  }

  return (
    <>
      <Popover open={importOpen()} onOpenChange={setImportOpen}>
        <PopoverTrigger
          class={controlStyles.button}
          data-variant="outline"
          data-size="sm"
        >
          <Upload aria-hidden="true" class="size-3.5" />
          Import
        </PopoverTrigger>
        <PopoverContent
          class={styles.ioPopover}
          side="bottom"
          align="end"
          sideOffset={6}
        >
          <PopoverTitle class="text-xs font-medium">
            Import theme JSON
          </PopoverTitle>
          <FileInput
            aria-label="Theme file"
            onReject={() => setImportError("Choose a JSON file.")}
            accept={["application/json", ".json"]}
            onValueChange={(files) => void onFileSelected(files[0])}
          >
            <FileInputTrigger
              class={controlStyles.button}
              data-size="sm"
              data-variant="outline"
            >
              Choose JSON file
            </FileInputTrigger>
          </FileInput>
          <Textarea
            class="bg-background border-control text-foreground min-h-28 w-full rounded-md border p-2 font-mono text-xs"
            aria-label="Theme JSON"
            placeholder='Paste {"texfolia":"theme","version":1,...}'
            value={importText()}
            onValueChange={setImportText}
          />
          <Show when={importError()}>
            {(message) => (
              <p role="alert" class="text-destructive text-xs">
                {message()}
              </p>
            )}
          </Show>
          <Button
            size="sm"
            onClick={() => applyImport(importText())}
            disabled={!importText().trim()}
          >
            Apply JSON
          </Button>
        </PopoverContent>
      </Popover>
      <Popover
        onOpenChange={(open) => {
          if (!open) setExportStatus("");
        }}
      >
        <PopoverTrigger
          class={controlStyles.button}
          data-variant="outline"
          data-size="sm"
        >
          <Download aria-hidden="true" class="size-3.5" />
          Export
        </PopoverTrigger>
        <PopoverContent
          class={styles.ioPopover}
          side="bottom"
          align="end"
          sideOffset={6}
        >
          <PopoverTitle class="text-xs font-medium">
            Export custom theme
          </PopoverTitle>
          <div class="flex gap-2">
            <Button variant="outline" size="sm" onClick={downloadExport}>
              <Download aria-hidden="true" class="size-3.5" />
              Download JSON
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void copyExport()}
            >
              <Copy aria-hidden="true" class="size-3.5" />
              Copy JSON
            </Button>
          </div>
          <Show when={exportStatus()}>
            {(note) => (
              <p role="status" class="text-muted-foreground text-xs">
                {note()}
              </p>
            )}
          </Show>
        </PopoverContent>
      </Popover>
    </>
  );
}
