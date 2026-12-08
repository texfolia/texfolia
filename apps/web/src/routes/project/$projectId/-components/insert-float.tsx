import { Button } from "@texfolia/ui/components/button";
import { Checkbox } from "@texfolia/ui/components/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@texfolia/ui/components/field";
import { Input } from "@texfolia/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@texfolia/ui/components/native-select";
import {
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
} from "@texfolia/ui/components/popover";
import { cn } from "cn";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  captionProblem,
  defaultFigureWidth,
  defaultFloatPlacement,
  figureSnippet,
  graphicsPath,
  labelFromCaption,
  type LatexSnippet,
  tableSnippet,
  uniqueLabel,
  validFloatPlacement,
  validLabel,
  validLength,
} from "#/lib/editor/table/floats";
import type { TableAlign, TableRuleStyle } from "#/lib/editor/table/table";

/** What the figure and table forms know about the project. */
export type FloatInsertContext = {
  /** Project paths of images `\includegraphics` can load. */
  images: readonly string[];
  /** Every `\label` defined in the project, read when the form renders. */
  labels: () => readonly string[];
  /** Calls the listener when `labels` may have changed. */
  subscribeLabels?: (listener: () => void) => () => void;
  /** The main file, whose folder graphics paths are relative to. */
  mainPath?: string;
  /** Uploads image files into the project and returns their paths. */
  upload?: (files: File[]) => Promise<string[]>;
};

const noSubscribe = () => () => {};

type FormProps = {
  context: FloatInsertContext;
  indent: string;
  onInsert: (snippet: LatexSnippet) => void;
  onCancel: () => void;
};

const placements: [string, string][] = [
  ["htbp", "Best fit (htbp)"],
  ["h", "Here, if possible (h)"],
  ["t", "Top of a page (t)"],
  ["b", "Bottom of a page (b)"],
  ["p", "Page of floats (p)"],
  ["H", "Exactly here (H, float package)"],
  ["", "LaTeX default"],
];

/** Caption, label, placement and span, shared by both forms. */
function useFloatFields(prefix: "fig" | "tab", context: FloatInsertContext) {
  const [caption, setCaption] = useState("");
  // Follows the caption until the label is edited.
  const [typedLabel, setTypedLabel] = useState<string | null>(null);
  const [placement, setPlacement] = useState(defaultFloatPlacement);
  const [starred, setStarred] = useState(false);
  // Follows the analysis, which may still be reading a just-inserted label.
  const labels = useSyncExternalStore(
    context.subscribeLabels ?? noSubscribe,
    context.labels,
  );
  const taken = new Set(labels);
  const suggested = labelFromCaption(prefix, caption);
  const label =
    typedLabel ?? (suggested ? uniqueLabel(suggested, taken) : `${prefix}:`);
  const trimmedLabel = label.trim();
  // A bare prefix means no label.
  const usedLabel = trimmedLabel === `${prefix}:` ? "" : trimmedLabel;
  const labelError = !usedLabel
    ? undefined
    : !validLabel(usedLabel)
      ? "Use letters, digits and : . _ - / + only."
      : taken.has(usedLabel)
        ? "taken"
        : undefined;
  const captionError = captionProblem(caption);
  const placementError = validFloatPlacement(placement, starred)
    ? undefined
    : `${prefix === "fig" ? "figure*" : "table*"} can't use this placement.`;
  return {
    caption,
    setCaption,
    label,
    usedLabel,
    setLabel: setTypedLabel,
    placement,
    setPlacement,
    starred,
    setStarred,
    taken,
    errors: {
      caption: captionError,
      label: labelError,
      placement: placementError,
    },
    valid: !captionError && !labelError && !placementError,
  };
}

type FloatFields = ReturnType<typeof useFloatFields>;

function FloatFieldset({
  fields,
  environment,
}: {
  fields: FloatFields;
  environment: "figure" | "table";
}) {
  const id = useId();
  const {
    caption,
    setCaption,
    label,
    usedLabel,
    setLabel,
    placement,
    setPlacement,
    starred,
    setStarred,
    taken,
    errors,
  } = fields;
  const alternative =
    errors.label === "taken" ? uniqueLabel(usedLabel, taken) : "";
  return (
    <>
      <Field data-invalid={!!errors.caption || undefined}>
        <FieldLabel htmlFor={`${id}-caption`}>Caption</FieldLabel>
        <Input
          id={`${id}-caption`}
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
          placeholder="Optional; $math$ and \commands work"
          autoComplete="off"
          aria-invalid={!!errors.caption}
          aria-describedby={errors.caption ? `${id}-caption-error` : undefined}
        />
        <FieldError id={`${id}-caption-error`}>{errors.caption}</FieldError>
      </Field>
      <Field data-invalid={!!errors.label || undefined}>
        <FieldLabel htmlFor={`${id}-label`}>Label</FieldLabel>
        <Input
          id={`${id}-label`}
          value={label}
          onChange={(event) => setLabel(event.target.value.trim())}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!errors.label}
          aria-describedby={`${id}-label-note`}
        />
        {errors.label === "taken" ? (
          <FieldError id={`${id}-label-note`} className="text-xs">
            “{usedLabel}” is already used in this project.{" "}
            <Button
              type="button"
              variant="link"
              className="h-auto p-0 text-xs"
              onClick={() => setLabel(alternative)}
            >
              Use “{alternative}”
            </Button>
          </FieldError>
        ) : errors.label ? (
          <FieldError id={`${id}-label-note`} className="text-xs">
            {errors.label}
          </FieldError>
        ) : (
          <FieldDescription id={`${id}-label-note`} className="text-xs">
            {usedLabel ? (
              <>
                Refer to it with <code>{`\\ref{${usedLabel}}`}</code>.
              </>
            ) : (
              "No label will be added."
            )}
          </FieldDescription>
        )}
      </Field>
      <Field data-invalid={!!errors.placement || undefined}>
        <FieldLabel htmlFor={`${id}-placement`}>Placement</FieldLabel>
        <NativeSelect
          id={`${id}-placement`}
          size="sm"
          className="w-full"
          value={placement}
          onChange={(event) => setPlacement(event.target.value)}
          aria-invalid={!!errors.placement}
          aria-describedby={
            errors.placement ? `${id}-placement-error` : undefined
          }
        >
          {placements.map(([value, title]) => (
            <NativeSelectOption
              key={value}
              value={value}
              disabled={starred && !validFloatPlacement(value, true)}
            >
              {title}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <FieldError id={`${id}-placement-error`} className="text-xs">
          {errors.placement}
        </FieldError>
      </Field>
      <Field orientation="horizontal">
        <Checkbox
          id={`${id}-starred`}
          checked={starred}
          onCheckedChange={(checked) => {
            setStarred(checked);
            if (checked && !validFloatPlacement(placement, true))
              setPlacement("tp");
          }}
        />
        <FieldLabel htmlFor={`${id}-starred`} className="font-normal">
          Span both columns ({environment}*)
        </FieldLabel>
      </Field>
    </>
  );
}

function Preview({ snippet }: { snippet: LatexSnippet }) {
  return (
    <details className="text-xs">
      <summary className="text-muted-foreground cursor-pointer select-none">
        Preview LaTeX
      </summary>
      <pre
        aria-label="LaTeX to insert"
        className="bg-muted mt-1 max-h-40 overflow-auto rounded-md p-2 font-mono text-[11px] whitespace-pre"
      >
        {snippet.text}
      </pre>
    </details>
  );
}

const firstTabbableSelector =
  'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), [tabindex="0"]';

function FormShell({
  title,
  description,
  onSubmit,
  onCancel,
  submitLabel,
  disabled,
  children,
}: {
  title: string;
  description: string;
  onSubmit: () => void;
  onCancel: () => void;
  submitLabel: string;
  disabled: boolean;
  children: ReactNode;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const form = formRef.current;
    if (!form || form.contains(document.activeElement)) return;
    form.querySelector<HTMLElement>(firstTabbableSelector)?.focus();
  }, []);
  return (
    <form
      ref={formRef}
      className="flex flex-col gap-3"
      noValidate
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!disabled) onSubmit();
      }}
    >
      <PopoverHeader>
        <PopoverTitle>{title}</PopoverTitle>
        <PopoverDescription className="text-xs">
          {description}
        </PopoverDescription>
      </PopoverHeader>
      {children}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={disabled}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

const noImage = "";

export function InsertFigureForm({
  context,
  indent,
  onInsert,
  onCancel,
}: FormProps) {
  const id = useId();
  const fields = useFloatFields("fig", context);
  const [image, setImage] = useState(noImage);
  const [uploaded, setUploaded] = useState<string[]>([]);
  const [width, setWidth] = useState(defaultFigureWidth);
  const [centering, setCentering] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const images = [...new Set([...context.images, ...uploaded])].sort((a, b) =>
    a.localeCompare(b),
  );
  const widthError =
    width.trim() && !validLength(width)
      ? "Use a length such as 0.8\\linewidth or 6cm, or leave it empty."
      : undefined;
  const snippet = figureSnippet({
    path: image && graphicsPath(image, context.mainPath),
    caption: fields.caption,
    label: fields.usedLabel,
    placement: fields.placement,
    starred: fields.starred,
    width,
    centering,
    indent,
  });

  async function upload(files: File[]) {
    if (!context.upload || !files.length) return;
    setUploading(true);
    setUploadError("");
    try {
      const [path] = await context.upload(files.slice(0, 1));
      if (path) {
        setUploaded((previous) => [...previous, path]);
        setImage(path);
      }
    } catch (error) {
      setUploadError(
        error instanceof Error
          ? error.message
          : "The image could not be uploaded. Try again.",
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <FormShell
      title="Insert figure"
      description="Adds a figure environment at the cursor."
      submitLabel="Insert figure"
      disabled={!fields.valid || !!widthError || uploading}
      onSubmit={() => onInsert(snippet)}
      onCancel={onCancel}
    >
      <Field>
        <FieldLabel htmlFor={`${id}-image`}>Image</FieldLabel>
        <NativeSelect
          id={`${id}-image`}
          size="sm"
          className="w-full"
          value={image}
          onChange={(event) => setImage(event.target.value)}
          disabled={uploading}
          aria-describedby={`${id}-image-note`}
        >
          <NativeSelectOption value={noImage}>
            Choose later (type the path)
          </NativeSelectOption>
          {images.map((path) => (
            <NativeSelectOption key={path} value={path}>
              {path}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {context.upload && (
          <>
            <input
              ref={fileInput}
              type="file"
              accept="image/*,.pdf,.eps"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                event.target.value = "";
                void upload(files);
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading}
              onClick={() => fileInput.current?.click()}
            >
              {uploading ? "Uploading…" : "Upload from computer…"}
            </Button>
          </>
        )}
        {uploadError ? (
          <FieldError id={`${id}-image-note`} className="text-xs">
            {uploadError}
          </FieldError>
        ) : (
          <FieldDescription id={`${id}-image-note`} className="text-xs">
            {images.length
              ? `${images.length} ${images.length === 1 ? "image" : "images"} in this project.`
              : "No images in this project yet."}
          </FieldDescription>
        )}
      </Field>
      <Field data-invalid={!!widthError || undefined}>
        <FieldLabel htmlFor={`${id}-width`}>Width</FieldLabel>
        <Input
          id={`${id}-width`}
          value={width}
          onChange={(event) => setWidth(event.target.value)}
          list={`${id}-widths`}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!widthError}
          aria-describedby={`${id}-width-note`}
        />
        <datalist id={`${id}-widths`}>
          {["0.25", "0.5", "0.8", ""].map((fraction) => (
            <option key={fraction} value={`${fraction}\\linewidth`} />
          ))}
        </datalist>
        {widthError ? (
          <FieldError id={`${id}-width-note`} className="text-xs">
            {widthError}
          </FieldError>
        ) : (
          <FieldDescription id={`${id}-width-note`} className="text-xs">
            Empty keeps the image's own size.
          </FieldDescription>
        )}
      </Field>
      <Field orientation="horizontal">
        <Checkbox
          id={`${id}-centering`}
          checked={centering}
          onCheckedChange={setCentering}
        />
        <FieldLabel htmlFor={`${id}-centering`} className="font-normal">
          Center
        </FieldLabel>
      </Field>
      <FloatFieldset fields={fields} environment="figure" />
      <Preview snippet={snippet} />
    </FormShell>
  );
}

const maxRows = 8;
const maxColumns = 10;

/** Picks a table size by sweeping over a grid, with arrow keys or a pointer. */
function SizeGrid({
  size,
  onSize,
}: {
  size: { rows: number; columns: number };
  onSize: (size: { rows: number; columns: number }) => void;
}) {
  const [hover, setHover] = useState<{ rows: number; columns: number } | null>(
    null,
  );
  const hintId = useId();
  const cells = useRef(new Map<string, HTMLButtonElement>());
  const shown = hover ?? size;
  const move = (rows: number, columns: number) => {
    const next = {
      rows: Math.min(maxRows, Math.max(1, rows)),
      columns: Math.min(maxColumns, Math.max(1, columns)),
    };
    onSize(next);
    cells.current.get(`${next.rows}x${next.columns}`)?.focus();
  };
  return (
    <div className="flex flex-col gap-1">
      <div
        role="group"
        aria-label="Table size"
        aria-describedby={hintId}
        className="grid w-fit gap-0.5"
        style={{ gridTemplateColumns: `repeat(${maxColumns}, 1rem)` }}
        onPointerLeave={() => setHover(null)}
      >
        {Array.from({ length: maxRows }, (_, row) =>
          Array.from({ length: maxColumns }, (_, column) => {
            const rows = row + 1;
            const columns = column + 1;
            const selected = rows === size.rows && columns === size.columns;
            return (
              <button
                key={`${rows}x${columns}`}
                ref={(element) => {
                  if (element) cells.current.set(`${rows}x${columns}`, element);
                  else cells.current.delete(`${rows}x${columns}`);
                }}
                type="button"
                tabIndex={selected ? 0 : -1}
                aria-label={`${rows} by ${columns}`}
                aria-pressed={selected}
                className={cn(
                  "focus-visible:ring-ring size-4 rounded-[3px] border outline-none focus-visible:ring-2",
                  rows <= shown.rows && columns <= shown.columns
                    ? "border-primary bg-primary/25"
                    : "border-border bg-background",
                )}
                onPointerEnter={() => setHover({ rows, columns })}
                onClick={() => onSize({ rows, columns })}
                onKeyDown={(event) => {
                  const step: Record<string, [number, number]> = {
                    ArrowUp: [-1, 0],
                    ArrowDown: [1, 0],
                    ArrowLeft: [0, -1],
                    ArrowRight: [0, 1],
                  };
                  const delta = step[event.key];
                  if (event.key === "Home") move(rows, 1);
                  else if (event.key === "End") move(rows, maxColumns);
                  else if (delta) move(rows + delta[0], columns + delta[1]);
                  else return;
                  event.preventDefault();
                }}
              />
            );
          }),
        )}
      </div>
      <p
        id={hintId}
        aria-live="polite"
        className="text-muted-foreground text-xs tabular-nums"
      >
        {shown.rows} × {shown.columns}
        <span className="sr-only">
          {" "}
          rows by columns. Use the arrow keys to resize.
        </span>
      </p>
    </div>
  );
}

export function InsertTableForm({
  context,
  indent,
  onInsert,
  onCancel,
}: FormProps) {
  const id = useId();
  const fields = useFloatFields("tab", context);
  const [size, setSize] = useState({ rows: 3, columns: 3 });
  const [header, setHeader] = useState(true);
  const [align, setAlign] = useState<TableAlign>("l");
  const [rules, setRules] = useState<TableRuleStyle>("booktabs");
  const snippet = tableSnippet({
    ...size,
    header,
    align,
    rules,
    caption: fields.caption,
    label: fields.usedLabel,
    placement: fields.placement,
    starred: fields.starred,
    indent,
  });
  return (
    <FormShell
      title="Insert table"
      description="Choose a size, then insert an empty table at the cursor."
      submitLabel={`Insert ${size.rows} × ${size.columns} table`}
      disabled={!fields.valid}
      onSubmit={() => onInsert(snippet)}
      onCancel={onCancel}
    >
      <SizeGrid size={size} onSize={setSize} />
      <div className="grid grid-cols-2 gap-2">
        <Field>
          <FieldLabel htmlFor={`${id}-align`}>Columns</FieldLabel>
          <NativeSelect
            id={`${id}-align`}
            size="sm"
            className="w-full"
            value={align}
            onChange={(event) => setAlign(event.target.value as TableAlign)}
          >
            <NativeSelectOption value="l">Left</NativeSelectOption>
            <NativeSelectOption value="c">Center</NativeSelectOption>
            <NativeSelectOption value="r">Right</NativeSelectOption>
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-rules`}>Rules</FieldLabel>
          <NativeSelect
            id={`${id}-rules`}
            size="sm"
            className="w-full"
            value={rules}
            onChange={(event) => setRules(event.target.value as TableRuleStyle)}
          >
            <NativeSelectOption value="booktabs">booktabs</NativeSelectOption>
            <NativeSelectOption value="hline">\hline</NativeSelectOption>
          </NativeSelect>
        </Field>
      </div>
      <Field orientation="horizontal">
        <Checkbox
          id={`${id}-header`}
          checked={header}
          onCheckedChange={setHeader}
        />
        <FieldLabel htmlFor={`${id}-header`} className="font-normal">
          First row is a header
        </FieldLabel>
      </Field>
      <FloatFieldset fields={fields} environment="table" />
      <Preview snippet={snippet} />
    </FormShell>
  );
}
