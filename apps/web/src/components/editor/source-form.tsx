import {
  Cancel01Icon,
  Delete02Icon,
  PlusSignIcon,
} from "@hugeicons/core-free-icons";
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";

import { Message } from "#components/message.tsx";
import { OptionSelect, optionsOf } from "#components/option-select.tsx";
import { Button } from "#components/ui/button.tsx";
import { Checkbox } from "#components/ui/checkbox.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogTitle,
} from "#components/ui/dialog.tsx";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field.tsx";
import { Icon } from "#components/ui/icon.tsx";
import { Input } from "#components/ui/input.tsx";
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
    <Dialog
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
      {target && (
        <DialogContent
          className={target.kind === "table" ? "max-w-3xl" : undefined}
        >
          <DialogHeader>
            <DialogTitle>
              {target.openSource ? "Edit" : "Insert"} {names[target.kind]}
            </DialogTitle>
          </DialogHeader>
          <TargetForm
            target={target}
            images={props.images}
            citations={props.citations}
            onClose={close}
          />
        </DialogContent>
      )}
    </Dialog>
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
      <DialogFooter>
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
        <Button type="submit">{target.openSource ? "Apply" : "Insert"}</Button>
        <Message variant="error" className="basis-full">
          {error}
        </Message>
      </DialogFooter>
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
    <form className="contents" onSubmit={submitting(save)}>
      <DialogPanel className="flex flex-col gap-4">
        {figure.images.map((image, index) => {
          const suffix = figure.images.length > 1 ? ` ${index + 1}` : "";
          return (
            // A figure's images are only known by their place.
            // eslint-disable-next-line react/no-array-index-key
            <div
              key={index}
              className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3"
            >
              <Field>
                <FieldLabel>Image{suffix}</FieldLabel>
                <OptionSelect
                  aria-label={`Image${suffix}`}
                  placeholder="Choose an image"
                  options={imageOptions(images, image.path)}
                  value={image.path}
                  onValueChange={(path) => setImage(index, { path })}
                />
              </Field>
              <Field>
                <FieldLabel>Width{suffix}</FieldLabel>
                <Input
                  value={image.width}
                  placeholder="80% or 6cm"
                  onValueChange={(width) => setImage(index, { width })}
                />
              </Field>
            </div>
          );
        })}
        <CaptionFields
          value={figure}
          onChange={(changes) => setFigure({ ...figure, ...changes })}
          labelPlaceholder="fig:results"
        />
      </DialogPanel>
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
        <Field>
          <FieldLabel>Label</FieldLabel>
          <Input
            value={label}
            placeholder={labelPlaceholder}
            onValueChange={(next) => onChange({ label: next })}
          />
          <FieldDescription>
            The name that references use for it.
          </FieldDescription>
        </Field>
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
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Input
        value={value.text}
        placeholder={placeholder}
        className={value.latex ? "font-mono" : undefined}
        onValueChange={(text) => onChange({ ...value, text })}
      />
      {(value.latex || description) && (
        <FieldDescription>
          {value.latex
            ? "This text has formatting, so it shows as LaTeX."
            : description}
        </FieldDescription>
      )}
    </Field>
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
    <form className="contents" onSubmit={submitting(save)}>
      <DialogPanel className="flex flex-col gap-4">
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
      </DialogPanel>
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
      <div className="max-h-96 overflow-auto overscroll-none">
        <table
          className="border-separate border-spacing-1 [&_td]:min-w-28 [&_th]:min-w-28 [&_th]:font-normal [&_tr>td:last-child]:w-[1%] [&_tr>td:last-child]:min-w-0"
          aria-label="Cells"
        >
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
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Remove column ${column + 1}`}
                        disabled={grid.columns!.length < 2}
                        onClick={() => onChange(deleteColumn(grid, column))}
                      >
                        <Icon icon={Delete02Icon} />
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
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Insert a row above row ${row + 1}`}
                      onClick={() => onChange(insertRow(grid, row))}
                    >
                      <Icon icon={PlusSignIcon} />
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remove row ${row + 1}`}
                      disabled={grid.rows.length < 2}
                      onClick={() => onChange(deleteRow(grid, row))}
                    >
                      <Icon icon={Delete02Icon} />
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
          variant="outline"
          onClick={() => onChange(insertRow(grid, grid.rows.length))}
        >
          <Icon icon={PlusSignIcon} />
          <span>Add row</span>
        </Button>
        {isRegular && (
          <Button
            type="button"
            variant="outline"
            onClick={() => onChange(insertColumn(grid, grid.columns!.length))}
          >
            <Icon icon={PlusSignIcon} />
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
    <form className="contents" onSubmit={submitting(save)}>
      <DialogPanel className="flex flex-col gap-4">
        {keys.length > 0 && (
          <ul aria-label="Cited sources" className="flex flex-wrap gap-1">
            {keys.map((key) => (
              <li
                key={key}
                className="bg-muted flex items-center gap-0.5 rounded-sm ps-2 font-mono text-xs"
              >
                <span>{key}</span>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remove ${key}`}
                  onClick={() => setKeys(keys.filter((other) => other !== key))}
                >
                  <Icon icon={Cancel01Icon} />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Field>
          <FieldLabel>Find a source</FieldLabel>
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
        </Field>
        <ul
          id={listId}
          aria-label="Bibliography"
          className="max-h-48 overflow-y-auto overscroll-none rounded-md border p-1"
        >
          {found.slice(0, maxShown).map((key) => (
            <li key={key}>
              <label className="hover:bg-accent flex items-center gap-2 rounded-sm px-1.5 py-1 font-mono text-xs">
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
      </DialogPanel>
      {footer}
    </form>
  );
}
