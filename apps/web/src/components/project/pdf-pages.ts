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

/** How much of a page shows: its width, all of it, or a scale. */
export type PdfZoom = "page-width" | "page-fit" | number;

/** Where on the screen a gesture zooms, which stays in place. */
type Point = { clientX: number; clientY: number };

/** Safari's own events for a pinch on a trackpad. */
type GestureEvent = UIEvent & Point & { scale: number };

/** A mouse wheel turns in larger steps than a trackpad. */
const maxWheelStep = 25;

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
  scale: number;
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
  readonly #container: HTMLDivElement;
  readonly #closed = new AbortController();
  #scale = "page-width";
  /** What pdf.js has rounded off the zoom of a gesture so far. */
  #zoomLeft = 1;
  #target: PdfTarget | null = null;
  #place: Place | null = null;
  #dark = false;
  /** A copy of the pages of the last PDF, over the ones being drawn. */
  #cover: HTMLElement | null = null;
  readonly #drawn = new Set<number>();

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
      // Finds where the pictures are, without offering a menu on any of them.
      imagesRightClickMinSize: Infinity,
    });
    this.#viewer = viewer;
    this.#container = container;
    this.#listenForPinch();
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
        scale: viewer.currentScale,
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
        onChange({ scale });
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
        if (this.#dark) this.#showPictures(pageNumber);
        this.#drawn.add(pageNumber);
        this.#uncover();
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

  /** Pictures keep their colors on dark pages. */
  setDark(dark: boolean) {
    this.#dark = dark;
    for (const pictures of this.#container.querySelectorAll(
      `.${styles.pictures}`,
    ))
      pictures.remove();
    if (dark) for (const page of this.#drawn) this.#showPictures(page);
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

  zoomTo(zoom: PdfZoom) {
    this.#viewer.currentScaleValue = String(zoom);
  }

  /** Zooms while a gesture goes on, and draws the pages sharp once it rests. */
  #zoomBy(factor: number, { clientX, clientY }: Point) {
    const viewer = this.#viewer;
    if (!viewer.pagesCount) return;
    const { left, top } = this.#container.getBoundingClientRect();
    const wanted = viewer.currentScale * this.#zoomLeft * factor;
    viewer.updateScale({
      scaleFactor: wanted / viewer.currentScale,
      origin: [clientX - left, clientY - top],
      drawingDelay: 300,
    });
    const rest = wanted / viewer.currentScale;
    this.#zoomLeft = Math.abs(rest - 1) < 0.1 ? rest : 1;
  }

  #listenForPinch() {
    const on = (type: string, listener: (event: never) => void) =>
      this.#container.addEventListener(type, listener as EventListener, {
        passive: false,
        signal: this.#closed.signal,
      });

    // Browsers report a pinch on a trackpad as a wheel with Control held.
    on("wheel", (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const pixels = event.deltaMode ? event.deltaY * 20 : event.deltaY;
      const step = Math.max(-maxWheelStep, Math.min(maxWheelStep, pixels));
      this.#zoomBy(Math.exp(-step / 100), event);
    });

    let previous = 1;
    on("gesturestart", (event: GestureEvent) => {
      event.preventDefault();
      previous = event.scale;
    });
    on("gesturechange", (event: GestureEvent) => {
      event.preventDefault();
      this.#zoomBy(event.scale / previous, event);
      previous = event.scale;
    });

    let apart = 0;
    on("touchstart", () => {
      apart = 0;
    });
    on("touchmove", (event: TouchEvent) => {
      const [first, second] = event.touches;
      if (!first || !second) return;
      event.preventDefault();
      const distance = Math.hypot(
        first.clientX - second.clientX,
        first.clientY - second.clientY,
      );
      if (apart)
        this.#zoomBy(distance / apart, {
          clientX: (first.clientX + second.clientX) / 2,
          clientY: (first.clientY + second.clientY) / 2,
        });
      apart = distance;
    });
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
    this.#closed.abort();
    this.#resize.disconnect();
    this.#cover?.remove();
    this.#show(null);
  }

  #show(pdf: PDFDocumentProxy | null) {
    const previous = this.#viewer.pdfDocument;
    if (previous && pdf) this.#coverPages();
    this.#drawn.clear();
    this.#viewer.setDocument(pdf);
    this.#links.setDocument(pdf);
    void previous?.loadingTask.destroy();
  }

  #visiblePages() {
    const { top, bottom } = this.#container.getBoundingClientRect();
    return [
      ...this.#container.querySelectorAll<HTMLElement>("[data-page-number]"),
    ].filter((page) => {
      const box = page.getBoundingClientRect();
      return box.bottom > top && box.top < bottom;
    });
  }

  /** Replacing a PDF empties the viewer, so what showed stays on top of it. */
  #coverPages() {
    const { clientWidth, clientHeight } = this.#container;
    if (this.#cover || !clientWidth) return;
    const cover = document.createElement("div");
    cover.className = styles.cover;
    cover.ariaHidden = "true";
    cover.style.width = `${clientWidth}px`;
    cover.style.height = `${clientHeight}px`;
    const pages = document.createElement("div");
    pages.className = styles.pages;
    cover.appendChild(pages);
    const origin = this.#container.getBoundingClientRect();
    for (const page of this.#visiblePages())
      pages.appendChild(copyOf(page, origin));
    this.#container.insertAdjacentElement("afterend", cover);
    this.#cover = cover;
  }

  /** Fades to the new pages, once every one that shows is drawn. */
  #uncover() {
    const cover = this.#cover;
    if (!cover) return;
    for (const { dataset } of this.#visiblePages())
      if (!this.#drawn.has(Number(dataset.pageNumber))) return;
    this.#cover = null;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      cover.remove();
      return;
    }
    cover.animate(
      { opacity: [1, 0], filter: ["blur(0)", "blur(6px)"] },
      { duration: 240, easing: "ease-out", fill: "forwards" },
    ).onfinish = () => cover.remove();
  }

  #showPictures(pageNumber: number) {
    const view = this.#viewer.getPageView(pageNumber - 1);
    const canvas: HTMLCanvasElement | null = view?.canvas;
    const wrapper = canvas?.parentElement;
    if (!wrapper) return;
    wrapper.querySelector(`.${styles.pictures}`)?.remove();
    const pictures = document.createElement("div");
    pictures.className = styles.pictures;
    for (const picture of picturesOf(canvas, view.imageCoordinates ?? []))
      pictures.appendChild(picture);
    if (pictures.childElementCount) wrapper.appendChild(pictures);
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

/** A page as it is drawn now, where it is within `origin`. */
function copyOf(page: HTMLElement, origin: DOMRect) {
  const { left, top, width, height } = page.getBoundingClientRect();
  const copy = document.createElement("div");
  copy.className = "page";
  copy.style.left = `${left - origin.left}px`;
  copy.style.top = `${top - origin.top}px`;
  copy.style.width = `${width}px`;
  copy.style.height = `${height}px`;
  const drawing = page.querySelector(".canvasWrapper");
  if (!drawing) return copy;
  const drawn = drawing.cloneNode(true) as HTMLElement;
  // Cloning a canvas leaves out what is on it.
  const sources = drawing.querySelectorAll("canvas");
  for (const [index, canvas] of drawn.querySelectorAll("canvas").entries()) {
    const source = sources[index]!;
    if (source.width && source.height)
      canvas.getContext("2d")!.drawImage(source, 0, 0);
  }
  copy.appendChild(drawn);
  return copy;
}

/** A picture this large is a scan of the page, which turns dark as text does. */
const scanShare = 0.8;

/**
 * Copies the pictures on a page. pdf.js gives three corners of each one, top
 * left, bottom left and top right, as shares of the page.
 */
function* picturesOf(page: HTMLCanvasElement, corners: ArrayLike<number>) {
  for (let at = 0; at + 6 <= corners.length; at += 6) {
    const x = [corners[at]!, corners[at + 2]!, corners[at + 4]!];
    const y = [corners[at + 1]!, corners[at + 3]!, corners[at + 5]!];
    x.push(x[1]! + x[2]! - x[0]!);
    y.push(y[1]! + y[2]! - y[0]!);
    // Rounding inwards leaves no edge of the page around it.
    const left = Math.max(0, Math.ceil(Math.min(...x) * page.width));
    const top = Math.max(0, Math.ceil(Math.min(...y) * page.height));
    const width =
      Math.min(page.width, Math.floor(Math.max(...x) * page.width)) - left;
    const height =
      Math.min(page.height, Math.floor(Math.max(...y) * page.height)) - top;
    if (width < 1 || height < 1) continue;
    if (width * height > scanShare * page.width * page.height) continue;

    const picture = document.createElement("canvas");
    picture.width = width;
    picture.height = height;
    Object.assign(picture.style, {
      inset: "auto",
      left: `${(left / page.width) * 100}%`,
      top: `${(top / page.height) * 100}%`,
      width: `${(width / page.width) * 100}%`,
      height: `${(height / page.height) * 100}%`,
    });
    const context = picture.getContext("2d")!;
    context.beginPath();
    for (const corner of [0, 1, 3, 2])
      context.lineTo(
        x[corner]! * page.width - left,
        y[corner]! * page.height - top,
      );
    context.clip();
    context.drawImage(page, -left, -top);
    yield picture;
  }
}
