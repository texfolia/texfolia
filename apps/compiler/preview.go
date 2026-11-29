package main

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

const maxPreviewBytes = 4 * 1024 * 1024

// renderPreview draws the first page. The PDF is untrusted, so Poppler runs in
// the slot's sandbox, and its output is read without following links.
func (s *slot) renderPreview(ctx context.Context, pdfName string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, previewTimeout)
	defer cancel()
	temporary := filepath.Join(s.runDir(), "tmp")
	command := limitedCommand(ctx, s.box, "pdftoppm", "-f", "1", "-singlefile", "-scale-to", "1200", "-png",
		filepath.Join(s.source(), "out", pdfName), filepath.Join(temporary, "preview"))
	command.Env = []string{"PATH=" + os.Getenv("PATH"), "HOME=" + s.home()}
	if err := runLimited(command, s.box); err != nil {
		return nil, fmt.Errorf("render preview: %w", err)
	}
	root, err := os.OpenRoot(temporary)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	file, err := openRegular(root, "preview.png")
	if err != nil {
		return nil, err
	}
	defer file.Close()
	preview, err := io.ReadAll(io.LimitReader(file, maxPreviewBytes+1))
	if err != nil || len(preview) > maxPreviewBytes {
		return nil, fmt.Errorf("invalid preview size")
	}
	return preview, nil
}
