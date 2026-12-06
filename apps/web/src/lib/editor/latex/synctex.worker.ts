import {
  loadSyncTex,
  pdfToSource,
  sourceToPdf,
  type SyncTex,
  type SyncTexWorkerRequest,
  type SyncTexWorkerResponse,
} from "./synctex";

export type SyncTexFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export function createSyncTexWorkerHandler(
  postMessage: (message: SyncTexWorkerResponse) => void,
  fetchImpl: SyncTexFetch = fetch,
) {
  let current: { url: string; index: SyncTex } | null = null;
  let activeLoad: {
    id: number;
    url: string;
    controller: AbortController;
  } | null = null;

  return async function handle(data: SyncTexWorkerRequest) {
    if (data.type === "clear") {
      activeLoad?.controller.abort();
      activeLoad = null;
      current = null;
      postMessage({ id: data.id, type: "clear" });
      return;
    }

    if (data.type === "forward") {
      const box =
        current?.url === data.url
          ? sourceToPdf(current.index, data.path, data.line)
          : null;
      postMessage({ id: data.id, type: "forward", box });
      return;
    }

    if (data.type === "inverse") {
      const box =
        current?.url === data.url
          ? pdfToSource(current.index, data.page, data.x, data.y)
          : null;
      postMessage({ id: data.id, type: "inverse", box });
      return;
    }

    // data.type === "load"
    if (current?.url === data.url) {
      postMessage({ id: data.id, type: "load", ok: true });
      return;
    }

    activeLoad?.controller.abort();
    const controller = new AbortController();
    activeLoad = { id: data.id, url: data.url, controller };

    try {
      const response = await fetchImpl(data.url, {
        signal: controller.signal,
      });
      if (!response.ok) {
        if (activeLoad?.id === data.id) current = null;
        postMessage({ id: data.id, type: "load", ok: false });
        return;
      }
      const index = await loadSyncTex(response, data.paths, controller.signal);
      if (controller.signal.aborted) {
        postMessage({ id: data.id, type: "load", ok: false, aborted: true });
        return;
      }
      current = { url: data.url, index };
      postMessage({ id: data.id, type: "load", ok: true });
    } catch {
      if (controller.signal.aborted) {
        postMessage({ id: data.id, type: "load", ok: false, aborted: true });
      } else {
        if (activeLoad?.id === data.id) current = null;
        postMessage({ id: data.id, type: "load", ok: false });
      }
    } finally {
      if (activeLoad?.id === data.id) activeLoad = null;
    }
  };
}

if (
  typeof self !== "undefined" &&
  typeof self.postMessage === "function" &&
  typeof window === "undefined"
) {
  const handle = createSyncTexWorkerHandler((message) =>
    self.postMessage(message),
  );
  self.onmessage = ({ data }: MessageEvent<SyncTexWorkerRequest>) => {
    void handle(data);
  };
}
