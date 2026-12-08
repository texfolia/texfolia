import { memo, useCallback, useMemo, useRef } from "react";
import { Page } from "react-pdf";

import { rotatePdfPoint, type SyncTexBox } from "#/lib/editor/latex/synctex";
import type { PageBox, PageSize, PagesLayout } from "#/lib/pdf/layout";
import { markItem } from "#/lib/pdf/search";

const pageLoading = (
  <p role="status" className="p-8 text-sm text-(--pdf-original-foreground)">
    Loading page…
  </p>
);

const pageError = (
  <p role="alert" className="text-destructive p-8 text-sm">
    Could not render this page. Try another page or reopen the PDF.
  </p>
);

type ItemMarks = ReadonlyMap<
  number,
  readonly { from: number; to: number; match: number }[]
>;

type PageActions = {
  /**
   * Ctrl/Cmd-click on a point of a page, in points from its top left. Returns
   * false when SyncTeX can't reveal it now, leaving the click to the page.
   */
  onReveal?: (page: number, x: number, y: number) => boolean;
  onRendered: (page: number) => void;
  onFailed: () => void;
};

/** One page, in its place among the others. */
const PdfPage = memo(function PdfPage({
  number,
  size,
  box,
  scale,
  drawnScale,
  rotation,
  target,
  marks,
  currentMatch,
  layers,
  onReveal,
  onRendered,
  onFailed,
}: {
  number: number;
  size: PageSize;
  box: PageBox;
  scale: number;
  /** The scale to draw at, which follows `scale` once it settles. */
  drawnScale: number;
  rotation: number;
  target: SyncTexBox | undefined;
  marks: ItemMarks | undefined;
  /** The current match, or -1 when it is on another page. */
  currentMatch: number;
  /** Whether to add the text and link layers, not just the canvas. */
  layers: boolean;
} & PageActions) {
  const element = useRef<HTMLDivElement>(null);
  const totalRotation = (size.rotation + rotation) % 360;
  // The renderer's identity redraws the text, so pages without matches have none.
  const textRenderer = useMemo(
    () =>
      marks &&
      (({ str, itemIndex }: { str: string; itemIndex: number }) =>
        markItem(
          str,
          (marks.get(itemIndex) ?? []).map(({ from, to, match }) => ({
            from,
            to,
            current: match === currentMatch,
          })),
        )),
    [marks, currentMatch],
  );
  const handleRenderSuccess = useCallback(
    () => onRendered(number),
    [onRendered, number],
  );
  const corners = target && [
    rotatePdfPoint(
      target.x / size.width,
      target.y / size.height,
      totalRotation,
    ),
    rotatePdfPoint(
      (target.x + target.width) / size.width,
      (target.y + target.height) / size.height,
      totalRotation,
    ),
  ];
  return (
    <div
      ref={element}
      data-page={number}
      className="absolute left-1/2 -translate-x-1/2 overflow-hidden shadow-md"
      style={{ top: box.top, width: box.width, height: box.height }}
      onClickCapture={(event) => {
        if (
          !onReveal ||
          event.button !== 0 ||
          !(event.metaKey || event.ctrlKey)
        )
          return;
        const bounds = element.current?.getBoundingClientRect();
        if (!bounds?.width || !bounds.height) return;
        const point = rotatePdfPoint(
          (event.clientX - bounds.left) / bounds.width,
          (event.clientY - bounds.top) / bounds.height,
          -totalRotation,
        );
        if (!onReveal(number, point.x * size.width, point.y * size.height))
          return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <div
        className="w-fit origin-top-left"
        style={
          scale === drawnScale
            ? undefined
            : { transform: `scale(${scale / drawnScale})` }
        }
      >
        <Page
          pageNumber={number}
          scale={drawnScale}
          rotate={totalRotation}
          suspense={false}
          renderTextLayer={layers}
          renderAnnotationLayer={layers}
          customTextRenderer={textRenderer}
          onRenderSuccess={handleRenderSuccess}
          onRenderError={onFailed}
          loading={pageLoading}
          error={pageError}
        />
      </div>
      {corners?.[0] && corners[1] && (
        <div
          aria-label="Source location in PDF"
          className="border-primary bg-primary/20 pointer-events-none absolute min-h-1 min-w-1 border"
          style={{
            left: `${Math.min(corners[0].x, corners[1].x) * 100}%`,
            top: `${Math.min(corners[0].y, corners[1].y) * 100}%`,
            width: `${Math.abs(corners[1].x - corners[0].x) * 100}%`,
            height: `${Math.abs(corners[1].y - corners[0].y) * 100}%`,
          }}
        />
      )}
    </div>
  );
});

/** A column of pages. Only those from `first` to `last` are drawn. */
export function PdfPages({
  sizes,
  layout,
  first,
  last,
  target,
  marks,
  currentMatch,
  ...page
}: {
  sizes: readonly PageSize[];
  layout: PagesLayout;
  /** Page indexes, inclusive. */
  first: number;
  last: number;
  scale: number;
  drawnScale: number;
  rotation: number;
  target: SyncTexBox | null;
  marks: ReadonlyMap<number, ItemMarks> | undefined;
  currentMatch: number;
  layers: boolean;
} & PageActions) {
  return (
    <div
      className="relative min-w-full"
      style={{ width: layout.width, height: layout.height }}
    >
      {sizes.map((size, index) => {
        const box = layout.boxes[index];
        if (!box || index < first || index > last) return null;
        const number = index + 1;
        const pageMarks = marks?.get(number);
        // Moving to another match redraws the text of only the pages that
        // gain or lose it.
        const holdsCurrent =
          pageMarks &&
          [...pageMarks.values()].some((items) =>
            items.some(({ match }) => match === currentMatch),
          );
        return (
          <PdfPage
            key={number}
            number={number}
            size={size}
            box={box}
            target={target?.page === number ? target : undefined}
            marks={pageMarks}
            currentMatch={holdsCurrent ? currentMatch : -1}
            {...page}
          />
        );
      })}
    </div>
  );
}
