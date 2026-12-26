import { Plus, Trash2, X } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";

import * as Alert from "#lib/components/ui/alert.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import { Checkbox } from "#lib/components/ui/checkbox.tsx";
import * as Dialog from "#lib/components/ui/dialog.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import { OptionSelect, optionsOf } from "#lib/components/ui/option-select.tsx";
import {
  alignColumn,
  alignmentOf,
  type Citation,
  deleteColumn,
  deleteRow,
  type Figure,
  type Grid,
  hasCaption,
  hasCells,
  hasRegularColumns,
  insertColumn,
  insertRow,
  isLabel,
  isWidth,
  readCitation,
  readFigure,
  readTable,
  setCell,
  type Table,
  type TextField,
  writeCitation,
  writeFigure,
  writeTable,
} from "#lib/editor/rich-text/latex/objects.ts";
import type {
  FormKind,
  FormTarget,
} from "#lib/editor/rich-text/source-views.ts";

import styles from "./source-form.module.css";

const names: Record<FormKind, string> = {
  figure: "figure",
  table: "table",
  cite: "citation",
};

const readers = { figure: readFigure, table: readTable, cite: readCitation };

/** Whether a form can show this source. The rest is edited as text. */
export const canEditInForm = ({ kind, raw }: FormTarget) =>
  readers[kind](raw) !== null;

interface SourceFormProps {
  /** What to edit. The form opens when this changes. */
  target: FormTarget | undefined;
  /** The project's files, among them its images. */
  images: readonly string[];
  /** The keys that can be cited. */
  citations: readonly string[];
  onClosed: () => void;
}

/** Edits a figure, a table or a citation without its LaTeX. */
export function SourceForm({ target, ...props }: SourceFormProps) {
  const [closed, setClosed] = useState<FormTarget>();
  const next = useRef<() => void>(undefined);
  const close = (then?: () => void) => {
    next.current = then;
    setClosed(target);
  };
  return (
    <Dialog.Root
      open={target !== undefined && target !== closed}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      onOpenChangeComplete={(open) => {
        if (open) return;
        // The source takes the focus once the dialog has given it back.
        (next.current ?? props.onClosed)();
        next.current = undefined;
      }}
    >
      <Dialog.Backdrop />
      {target && (
        <Dialog.Content width={target.kind === "table" ? "48rem" : "28rem"}>
          <Dialog.Header>
            <Dialog.Title>
              {target.openSource ? "Edit" : "Insert"} {names[target.kind]}
            </Dialog.Title>
          </Dialog.Header>
          <TargetForm
            target={target}
            images={props.images}
            citations={props.citations}
            onClose={close}
          />
        </Dialog.Content>
      )}
    </Dialog.Root>
  );
}

function TargetForm({
  target,
  images,
  citations,
  onClose,
}: Omit<SourceFormProps, "target" | "onClosed"> & {
  target: FormTarget;
  onClose: (then?: () => void) => void;
}) {
  const [error, setError] = useState("");

  /** Saves new source, or shows why it cannot be. */
  function save(result: { raw: string } | { error: string }) {
    if ("error" in result) return setError(result.error);
    const current = target.current();
    if (current === undefined)
      return setError("This is no longer in the document.");
    if (current !== target.raw)
      return setError(
        "Someone changed this while you were editing it. Close this form and open it again to continue from their version.",
      );
    if (result.raw !== target.raw || !target.openSource)
      target.save(result.raw);
    onClose();
  }

  const form = {
    raw: target.raw,
    onSave: save,
    footer: (
      <>
        {error && <Alert.Notice variant="error">{error}</Alert.Notice>}
        <Dialog.Footer>
          {target.openSource && (
            <Button
              type="button"
              variant="ghost"
              className="me-auto"
              onClick={() => onClose(target.openSource)}
            >
              Edit source
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => onClose()}>
            Cancel
          </Button>
          <Button type="submit">
            {target.openSource ? "Apply" : "Insert"}
          </Button>
        </Dialog.Footer>
      </>
    ),
  };
  switch (target.kind) {
    case "figure":
      return <FigureForm {...form} images={images} />;
    case "table":
      return <TableForm {...form} />;
    case "cite":
      return <CitationForm {...form} citations={citations} />;
  }
}

interface FormProps {
  raw: string;
  onSave: (result: { raw: string } | { error: string }) => void;
  footer: ReactNode;
}

/** Keeps a form's submit from reaching the page around it. */
const submitting = (save: () => void) => (event: FormEvent) => {
  event.preventDefault();
  event.stopPropagation();
  save();
};

const badLabel = "A label cannot hold braces, commas or special characters.";
const badLatex =
  "That LaTeX does not end where the text does. Check its braces.";

const imageFile = /\.(?:png|jpe?g|pdf|eps|svg)$/i;

function FigureForm({
  raw,
  onSave,
  footer,
  images,
}: FormProps & { images: readonly string[] }) {
  const [figure, setFigure] = useState<Figure>(() => readFigure(raw)!);

  function save() {
    if (figure.images.some(({ path }) => !path.trim()))
      return onSave({ error: "Choose an image." });
    const known = readFigure(raw)!.images;
    if (
      figure.images.some(
        ({ width }, index) =>
          // A width that was there already can be anything.
          width !== known[index]?.width && !isWidth(width.trim()),
      )
    )
      return onSave({
        error:
          "Give a width as a share of the text, such as 80%, or as a length, such as 6cm.",
      });
    if (!isLabel(figure.label ?? "")) return onSave({ error: badLabel });
    const next = writeFigure(raw, {
      ...figure,
      images: figure.images.map(({ path, width }) => ({
        path,
        width: width.trim(),
      })),
    });
    onSave(hasCaption(next, figure) ? { raw: next } : { error: badLatex });
  }

  const setImage = (
    index: number,
    changes: Partial<Figure["images"][number]>,
  ) =>
    setFigure({
      ...figure,
      images: figure.images.map((image, at) =>
        at === index ? { ...image, ...changes } : image,
      ),
    });

  return (
    <form className={styles.form} onSubmit={submitting(save)}>
      <Dialog.Body className={styles.body}>
        {figure.images.map((image, index) => {
          const suffix = figure.images.length > 1 ? ` ${index + 1}` : "";
          return (
            // A figure's images are only known by their place.
            // eslint-disable-next-line react/no-array-index-key
            <div key={index} className={styles.pair}>
              <Field.Root>
                <Field.Label>Image{suffix}</Field.Label>
                <OptionSelect
                  aria-label={`Image${suffix}`}
                  placeholder="Choose an image"
                  options={imageOptions(images, image.path)}
                  value={image.path}
                  onValueChange={(path) => setImage(index, { path })}
                />
              </Field.Root>
              <Field.Root>
                <Field.Label>Width{suffix}</Field.Label>
                <Input
                  value={image.width}
                  placeholder="80% or 6cm"
                  onValueChange={(width) => setImage(index, { width })}
                />
              </Field.Root>
            </div>
          );
        })}
        <CaptionFields
          value={figure}
          onChange={(changes) => setFigure({ ...figure, ...changes })}
          labelPlaceholder="fig:results"
        />
      </Dialog.Body>
      {footer}
    </form>
  );
}

/** The project's images, and the path that the figure has now. */
function imageOptions(paths: readonly string[], current: string) {
  const images = paths.filter(
    (path) =>
      imageFile.test(path) &&
      // LaTeX finds an image without its extension.
      path.replace(/\.[^.]+$/, "") !== current,
  );
  return [...new Set([...(current ? [current] : []), ...images])].map(
    (path) => ({ value: path, label: path }),
  );
}

function CaptionFields({
  value: { caption, label },
  onChange,
  labelPlaceholder,
}: {
  value: Pick<Figure, "caption" | "label">;
  onChange: (changes: Partial<Pick<Figure, "caption" | "label">>) => void;
  labelPlaceholder: string;
}) {
  return (
    <>
      {caption && (
        <TextInput
          label="Caption"
          value={caption}
          onChange={(next) => onChange({ caption: next })}
        />
      )}
      {caption && label !== null && (
        <Field.Root>
          <Field.Label>Label</Field.Label>
          <Input
            value={label}
            placeholder={labelPlaceholder}
            onValueChange={(next) => onChange({ label: next })}
          />
          <Field.Description>
            The name that references use for it.
          </Field.Description>
        </Field.Root>
      )}
    </>
  );
}

function TextInput({
  label,
  description,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  description?: string;
  placeholder?: string;
  value: TextField;
  onChange: (value: TextField) => void;
}) {
  return (
    <Field.Root>
      <Field.Label>{label}</Field.Label>
      <Input
        value={value.text}
        placeholder={placeholder}
        className={value.latex ? "font-mono" : undefined}
        onValueChange={(text) => onChange({ ...value, text })}
      />
      {(value.latex || description) && (
        <Field.Description>
          {value.latex
            ? "This text has formatting, so it shows as LaTeX."
            : description}
        </Field.Description>
      )}
    </Field.Root>
  );
}

const alignments = { left: "Left", center: "Center", right: "Right" };

function TableForm({ raw, onSave, footer }: FormProps) {
  const [table, setTable] = useState<Table>(() => readTable(raw)!);
  const { grid } = table;

  function save() {
    if (!isLabel(table.label ?? "")) return onSave({ error: badLabel });
    const next = writeTable(raw, table);
    onSave(
      hasCaption(next, table) && (!grid || hasCells(next, grid))
        ? { raw: next }
        : { error: badLatex },
    );
  }

  return (
    <form className={styles.form} onSubmit={submitting(save)}>
      <Dialog.Body className={styles.body}>
        <CaptionFields
          value={table}
          onChange={(changes) => setTable({ ...table, ...changes })}
          labelPlaceholder="tab:results"
        />
        {grid ? (
          <GridFields
            grid={grid}
            onChange={(next) => setTable({ ...table, grid: next })}
          />
        ) : (
          <p className="text-muted-foreground text-sm">
            The cells of this table are written in a way that only its source
            can show.
          </p>
        )}
      </Dialog.Body>
      {footer}
    </form>
  );
}

function GridFields({
  grid,
  onChange,
}: {
  grid: Grid;
  onChange: (grid: Grid) => void;
}) {
  const isRegular = hasRegularColumns(grid);
  return (
    <div className="flex flex-col gap-2">
      <div className={styles.gridScroll}>
        <table className={styles.grid} aria-label="Cells">
          {isRegular && (
            <thead>
              <tr>
                {grid.columns!.map((_, column) => (
                  // eslint-disable-next-line react/no-array-index-key
                  <th key={column} scope="col">
                    <div className="flex items-center gap-1">
                      <ColumnAlignment
                        grid={grid}
                        column={column}
                        onChange={onChange}
                      />
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={`Remove column ${column + 1}`}
                        disabled={grid.columns!.length < 2}
                        onClick={() => onChange(deleteColumn(grid, column))}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                  </th>
                ))}
                <td />
              </tr>
            </thead>
          )}
          <tbody>
            {grid.rows.map(({ cells }, row) => (
              // eslint-disable-next-line react/no-array-index-key
              <tr key={row}>
                {cells.map(({ field }, column) => (
                  // eslint-disable-next-line react/no-array-index-key
                  <td key={column}>
                    <Input
                      size="sm"
                      aria-label={`Row ${row + 1}, column ${column + 1}`}
                      className={field.latex ? "font-mono" : undefined}
                      value={field.text}
                      onValueChange={(text) =>
                        onChange(setCell(grid, row, column, { ...field, text }))
                      }
                    />
                  </td>
                ))}
                <td>
                  <div className="flex">
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`Insert a row above row ${row + 1}`}
                      onClick={() => onChange(insertRow(grid, row))}
                    >
                      <Plus aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`Remove row ${row + 1}`}
                      disabled={grid.rows.length < 2}
                      onClick={() => onChange(deleteRow(grid, row))}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onChange(insertRow(grid, grid.rows.length))}
        >
          <Plus aria-hidden="true" />
          <span>Add row</span>
        </Button>
        {isRegular && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onChange(insertColumn(grid, grid.columns!.length))}
          >
            <Plus aria-hidden="true" />
            <span>Add column</span>
          </Button>
        )}
      </div>
    </div>
  );
}

function ColumnAlignment({
  grid,
  column,
  onChange,
}: {
  grid: Grid;
  column: number;
  onChange: (grid: Grid) => void;
}) {
  const alignment = alignmentOf(grid, column);
  if (!alignment)
    return (
      <span className="text-muted-foreground flex-1 text-xs">Fixed width</span>
    );
  return (
    <OptionSelect
      size="sm"
      aria-label={`Alignment of column ${column + 1}`}
      className="flex-1"
      options={optionsOf(alignments)}
      value={alignment}
      onValueChange={(next) => onChange(alignColumn(grid, column, next))}
    />
  );
}

const maxShown = 50;

function CitationForm({
  raw,
  onSave,
  footer,
  citations,
}: FormProps & { citations: readonly string[] }) {
  const [citation, setCitation] = useState<Citation>(() => readCitation(raw)!);
  const [query, setQuery] = useState("");
  const listId = useId();
  const { keys, before, after } = citation;
  const setKeys = (next: string[]) => setCitation({ ...citation, keys: next });
  const found = citations.filter(
    (key) =>
      !keys.includes(key) && key.toLowerCase().includes(query.toLowerCase()),
  );

  function save() {
    if (!keys.length) return onSave({ error: "Choose a source to cite." });
    const next = writeCitation(raw, citation);
    onSave(readCitation(next) ? { raw: next } : { error: badLatex });
  }

  return (
    <form className={styles.form} onSubmit={submitting(save)}>
      <Dialog.Body className={styles.body}>
        {keys.length > 0 && (
          <ul aria-label="Cited sources" className={styles.keys}>
            {keys.map((key) => (
              <li key={key} className={styles.key}>
                <span>{key}</span>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Remove ${key}`}
                  onClick={() => setKeys(keys.filter((other) => other !== key))}
                >
                  <X aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Field.Root>
          <Field.Label>Find a source</Field.Label>
          <Input
            type="search"
            value={query}
            onValueChange={setQuery}
            placeholder="Search the bibliography"
            aria-controls={listId}
            onKeyDown={(event) => {
              // Enter adds the match, and does not save the form.
              if (event.key !== "Enter" || !query) return;
              event.preventDefault();
              if (found[0]) setKeys([...keys, found[0]]);
              setQuery("");
            }}
          />
        </Field.Root>
        <ul id={listId} aria-label="Bibliography" className={styles.sources}>
          {found.slice(0, maxShown).map((key) => (
            <li key={key}>
              <label className={styles.source}>
                <Checkbox
                  checked={false}
                  aria-label={key}
                  onCheckedChange={() => setKeys([...keys, key])}
                />
                <span>{key}</span>
              </label>
            </li>
          ))}
          {found.length > maxShown && (
            <li className="text-muted-foreground px-1.5 py-1 text-xs">
              {found.length - maxShown} more. Search to narrow them down.
            </li>
          )}
          {!found.length && (
            <li className="text-muted-foreground px-1.5 py-1 text-xs">
              {citations.length
                ? "No other sources match."
                : "This project has no bibliography yet."}
            </li>
          )}
        </ul>
        {before && (
          <TextInput
            label="Text before"
            placeholder="see"
            value={before}
            onChange={(next) => setCitation({ ...citation, before: next })}
          />
        )}
        <TextInput
          label="Text after"
          placeholder="p. 12"
          value={after}
          onChange={(next) => setCitation({ ...citation, after: next })}
        />
      </Dialog.Body>
      {footer}
    </form>
  );
}
