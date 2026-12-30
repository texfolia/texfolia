import {
  AnnotationEditorType,
  AnnotationMode,
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
// Reads a global that `pdfjs-dist` sets, so it has to come after it.
import {
  EventBus,
  FindState,
  LinkTarget,
  PDFFindController,
  PDFLinkService,
  PDFViewer,
} from "pdfjs-dist/web/pdf_viewer.mjs";

import styles from "./pdf-viewer.module.css";

GlobalWorkerOptions.workerSrc = workerSrc;

const FIT_WIDTH = "page-width";

/** A box on a page, in points from the page's top left corner. */
export interface PdfTarget {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Which match shows, and how many there are. */
type Matches = { current: number; total: number };

export interface PdfView {
  page: number;
  pageCount: number;
  fitsWidth: boolean;
  /** Null until a search has an answer. */
  matches: Matches | null;
}

/** The top left corner of what shows, in the page's own coordinates. */
type Place = { pageNumber: number; left: number; top: number };

/** Shows PDFs in `container` with the viewer that comes with pdf.js. */
export class PdfPages {
  readonly #events = new EventBus();
  readonly #links = new PDFLinkService({
    eventBus: this.#events,
    externalLinkTarget: LinkTarget.BLANK,
  });
  readonly #viewer: PDFViewer;
  readonly #resize: ResizeObserver;
  readonly #mark = document.createElement("div");
  #scale = FIT_WIDTH;
  #target: PdfTarget | null = null;
  #place: Place | null = null;

  constructor(
    container: HTMLDivElement,
    onChange: (change: Partial<PdfView>) => void,
    onError: () => void,
  ) {
    const viewer = new PDFViewer({
      container,
      eventBus: this.#events,
      linkService: this.#links,
      findController: new PDFFindController({
        eventBus: this.#events,
        linkService: this.#links,
      }),
      annotationMode: AnnotationMode.ENABLE,
      annotationEditorMode: AnnotationEditorType.DISABLE,
      enableSelectionRendering: false,
    });
    this.#viewer = viewer;
    this.#links.setViewer(viewer);
    this.#mark.className = styles.mark;
    this.#mark.ariaLabel = "Source location in PDF";

    const events = this.#events;
    events.on("pagesinit", () => {
      const place = this.#place;
      viewer.currentScaleValue = this.#scale;
      if (place) this.#goTo(place);
      else if (this.#target) this.#reveal(this.#target);
      for (const page of container.querySelectorAll("[data-page-number]")) {
        page.removeAttribute("data-l10n-id");
        page.ariaLabel = `PDF page ${page.getAttribute("data-page-number")}`;
      }
      onChange({
        page: viewer.currentPageNumber,
        pageCount: viewer.pagesCount,
        matches: null,
      });
    });
    events.on("pagechanging", ({ pageNumber }: { pageNumber: number }) =>
      onChange({ page: pageNumber }),
    );
    events.on(
      "scalechanging",
      ({ scale, presetValue }: { scale: number; presetValue?: string }) => {
        this.#scale = presetValue ?? String(scale);
        onChange({ fitsWidth: presetValue === FIT_WIDTH });
      },
    );
    events.on("updateviewarea", ({ location }: { location: Place }) => {
      this.#place = location;
    });
    events.on(
      "pagerendered",
      ({ pageNumber, error }: { pageNumber: number; error: unknown }) => {
        if (error) onError();
        // Drawing a page removes everything that pdf.js did not put there.
        if (pageNumber === this.#target?.page) this.#placeMark(this.#target);
      },
    );
    events.on(
      "updatefindmatchescount",
      ({ matchesCount }: { matchesCount: Matches }) => {
        if (matchesCount.total) onChange({ matches: matchesCount });
      },
    );
    events.on(
      "updatefindcontrolstate",
      ({ state, matchesCount }: { state: number; matchesCount: Matches }) =>
        onChange({
          matches: state === FindState.PENDING ? null : matchesCount,
        }),
    );

    // Hiding or moving a panel gives it no size, and loses its scroll offset.
    this.#resize = new ResizeObserver(() => {
      if (!container.clientWidth || !viewer.pagesCount) return;
      const place = this.#place;
      viewer.currentScaleValue = this.#scale;
      if (place) this.#goTo(place);
      viewer.update();
    });
    this.#resize.observe(container);
  }

  /**
   * Loads a PDF. It replaces the one that shows only once it has loaded, and
   * keeps the zoom and the place in the document.
   */
  async open(url: string, signal: AbortSignal) {
    const task = getDocument({ url });
    const cancel = () => void task.destroy();
    signal.addEventListener("abort", cancel);
    const pdf = await task.promise;
    signal.removeEventListener("abort", cancel);
    if (signal.aborted) return;
    this.#show(pdf);
  }

  /** Scrolls to a place in the document and marks it. */
  setTarget(target: PdfTarget | null) {
    this.#target = target;
    this.#mark.remove();
    if (!target) return;
    this.#place = null;
    if (this.#viewer.pagesCount) this.#reveal(target);
  }

  /** The page and the point in it that a mouse event is at. */
  pointAt({ target, clientX, clientY }: MouseEvent) {
    const page =
      target instanceof Element && target.closest("[data-page-number]");
    if (!page) return null;
    const number = Number(page.getAttribute("data-page-number"));
    const { scale } = this.#viewer.getPageView(number - 1).viewport;
    const { left, top } = page.getBoundingClientRect();
    return {
      page: number,
      x: (clientX - left) / scale,
      y: (clientY - top) / scale,
    };
  }

  goToPage(page: number) {
    if (page >= 1 && page <= this.#viewer.pagesCount)
      this.#viewer.currentPageNumber = page;
  }

  zoomIn() {
    this.#viewer.increaseScale();
  }

  zoomOut() {
    this.#viewer.decreaseScale();
  }

  fitWidth() {
    this.#viewer.currentScaleValue = FIT_WIDTH;
  }

  /** Marks every match and shows one. An empty query clears them. */
  find(query: string, step?: "next" | "previous") {
    this.#events.dispatch(query ? "find" : "findbarclose", {
      type: step ? "again" : "",
      query,
      findPrevious: step === "previous",
      highlightAll: true,
    });
  }

  close() {
    this.#resize.disconnect();
    this.#show(null);
  }

  #show(pdf: PDFDocumentProxy | null) {
    const previous = this.#viewer.pdfDocument;
    this.#viewer.setDocument(pdf);
    this.#links.setDocument(pdf);
    void previous?.loadingTask.destroy();
  }

  #goTo({ pageNumber, left, top }: Place) {
    this.#viewer.scrollPageIntoView({
      pageNumber: Math.min(pageNumber, this.#viewer.pagesCount),
      destArray: [null, { name: "XYZ" }, left, top, null],
      allowNegativeOffset: true,
    });
  }

  #reveal(target: PdfTarget) {
    const page = this.#viewer.getPageView(target.page - 1);
    if (!page) return;
    const { scale } = page.viewport;
    const [left, top] = page.getPagePoint(target.x * scale, target.y * scale);
    this.#viewer.scrollPageIntoView({
      pageNumber: target.page,
      destArray: [null, { name: "XYZ" }, left, top, null],
      center: "both",
    });
    this.#placeMark(target);
  }

  #placeMark({ page, x, y, width, height }: PdfTarget) {
    const { style } = this.#mark;
    style.setProperty("--x", `${x}px`);
    style.setProperty("--y", `${y}px`);
    style.setProperty("--width", `${width}px`);
    style.setProperty("--height", `${height}px`);
    this.#viewer.getPageView(page - 1)?.div.append(this.#mark);
  }
}
