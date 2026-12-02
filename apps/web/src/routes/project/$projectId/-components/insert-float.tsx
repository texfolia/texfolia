import {
  captionProblem,
  defaultFigureWidth,
  defaultFloatPlacement,
  figureSnippet,
  graphicsPath,
  labelFromCaption,
  type LatexSnippet,
  type TableAlign,
  type TableRuleStyle,
  tableSnippet,
  uniqueLabel,
  validFloatPlacement,
  validLabel,
  validLength,
} from "@texfolia/latex-table";
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";

import { TablePicker } from "#/components/editor/table-picker";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "#/components/ui/native-select";
import {
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
} from "#/components/ui/popover";

/** What the figure and table forms know about the project. */
export type FloatInsertContext = {
  /** Project paths of images `\includegraphics` can load. */
  images: readonly string[];
  /** Every `\label` defined in the project, read when the form renders. */
  labels: () => readonly string[];
  /** The main file, whose folder graphics paths are relative to. */
  mainPath?: string;
  /** Uploads image files into the project and returns their paths. */
  upload?: (files: File[]) => Promise<string[]>;
};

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
  const taken = new Set(context.labels());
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
  return (
    <form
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
      <TablePicker value={size} onValueChange={setSize} />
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
