import { pdfFrameType } from "#/features/collaboration/protocol";

/**
 * A finished PDF pushed over the project's collaboration socket, so other tabs
 * and convergence builds skip the storage round trip. One binary frame: the
 * PDF frame type, a 4-byte big-endian header length, the JSON header, then the
 * PDF.
 */
export type PushedPdf = {
  /** The storage key of the PDF artifact the frame carries. */
  key: string;
  sha256?: string;
  bytes: Uint8Array;
};

/** The largest PDF pushed; bigger ones are read from storage. */
export const maxPushedPdfBytes = 2 * 1024 * 1024;

export function encodePdfFrame({ key, sha256, bytes }: PushedPdf) {
  const header = new TextEncoder().encode(
    JSON.stringify({ type: "pdf", key, ...(sha256 ? { sha256 } : {}) }),
  );
  const frame = new Uint8Array(5 + header.byteLength + bytes.byteLength);
  frame[0] = pdfFrameType;
  new DataView(frame.buffer).setUint32(1, header.byteLength);
  frame.set(header, 5);
  frame.set(bytes, 5 + header.byteLength);
  return frame;
}

export function decodePdfFrame(data: ArrayBuffer): PushedPdf | null {
  if (data.byteLength < 5 || new Uint8Array(data, 0, 1)[0] !== pdfFrameType)
    return null;
  const length = new DataView(data).getUint32(1);
  if (length > data.byteLength - 5) return null;
  let header: unknown;
  try {
    header = JSON.parse(
      new TextDecoder().decode(new Uint8Array(data, 5, length)),
    );
  } catch {
    return null;
  }
  if (
    !header ||
    typeof header !== "object" ||
    !("type" in header) ||
    header.type !== "pdf" ||
    !("key" in header) ||
    typeof header.key !== "string"
  )
    return null;
  const sha256 =
    "sha256" in header && typeof header.sha256 === "string"
      ? header.sha256
      : undefined;
  return {
    key: header.key,
    ...(sha256 ? { sha256 } : {}),
    bytes: new Uint8Array(data, 5 + length),
  };
}
