import { useRef } from "react";

import {
  type PdfFile,
  PdfViewer,
  type PdfViewerHandle,
} from "#/components/texfolia/pdf-viewer";
import { reportCompilePreview } from "#/lib/compile";
import {
  pdfToSource,
  type SyncTex,
  type SyncTexBox,
} from "#/lib/editor/latex/synctex";
import { useAppShortcut } from "#/providers/shortcuts-provider";
import { useTheme } from "#/providers/theme-provider";

type PdfSync = {
  index: SyncTex;
  reveal: (path: string, line: number) => void;
  target: SyncTexBox | null;
};

/** The public PDF viewer, with the app's theme, shortcut, SyncTeX and telemetry. */
export default function PdfPreview({
  file,
  filename,
  sync,
}: {
  file: PdfFile;
  filename?: string;
  sync?: PdfSync;
}) {
  const { pdfMode, setPdfMode, dark } = useTheme(
    ({ appearance, setPdfMode, theme }) => ({
      pdfMode: appearance.pdfMode,
      setPdfMode,
      dark: theme.mode === "dark",
    }),
  );
  const container = useRef<HTMLDivElement>(null);
  const viewer = useRef<PdfViewerHandle>(null);
  useAppShortcut("pdfSearch", () => viewer.current?.openSearch(), {
    target: container,
  });
  return (
    <div ref={container} className="contents">
      <PdfViewer
        ref={viewer}
        file={file}
        filename={filename}
        pdfMode={pdfMode}
        onPdfModeChange={setPdfMode}
        dark={dark}
        searchShortcut={false}
        target={sync?.target}
        onReveal={
          sync &&
          ((page, x, y) => {
            const location = pdfToSource(sync.index, page, x, y);
            if (location) sync.reveal(location.path, location.line);
          })
        }
        onPreviewEvent={(event) => reportCompilePreview(file, event)}
      />
    </div>
  );
}
