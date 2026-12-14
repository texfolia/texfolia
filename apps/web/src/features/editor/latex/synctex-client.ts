import type {
  SyncTexBox,
  SyncTexWorkerRequest,
  SyncTexWorkerResponse,
} from "./synctex";

type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;

export type SyncTexClient = {
  /** Loads and indexes the SyncTeX artifact in the worker. */
  load: (url: string, paths: Iterable<string>) => Promise<boolean>;
  /** Forward search: source path + 1-based line -> PDF box. */
  forward: (
    url: string,
    paths: Iterable<string>,
    path: string,
    line: number,
  ) => Promise<SyncTexBox | null>;
  /** Inverse search: 1-based PDF page + coordinates -> source line. */
  inverse: (
    url: string,
    paths: Iterable<string>,
    page: number,
    x: number,
    y: number,
  ) => Promise<SyncTexBox | null>;
  /** Releases the currently indexed SyncTeX map in the worker. */
  clear: () => void;
  /** Terminates the worker and rejects pending requests. */
  terminate: () => void;
};

function resolveUrl(url: string) {
  if (typeof location === "undefined") return url;
  try {
    return new URL(url, location.href).href;
  } catch {
    return url;
  }
}

/**
 * Manages a dedicated SyncTeX Web Worker that streams, decompresses, parses,
 * and queries SyncTeX maps off the main thread.
 */
export function createSyncTexClient(createWorker: () => Worker): SyncTexClient {
  let worker: Worker | undefined;
  let nextId = 0;
  let loadedUrl: string | null = null;
  let failedUrl: string | null = null;
  let inflight: { url: string; promise: Promise<boolean> } | null = null;

  const pending = new Map<
    number,
    {
      resolve: (response: SyncTexWorkerResponse) => void;
      reject: (error: Error) => void;
    }
  >();

  function reset(reason: string) {
    const instance = worker;
    worker = undefined;
    loadedUrl = null;
    failedUrl = null;
    inflight = null;
    instance?.terminate();
    const failed = [...pending.values()];
    pending.clear();
    for (const { reject } of failed) reject(new Error(reason));
  }

  function start() {
    const instance = createWorker();
    instance.onmessage = ({ data }: MessageEvent<SyncTexWorkerResponse>) => {
      const request = pending.get(data.id);
      pending.delete(data.id);
      request?.resolve(data);
    };
    instance.onerror = instance.onmessageerror = () => {
      if (worker !== instance) return;
      reset("The SyncTeX worker failed.");
    };
    worker = instance;
    return instance;
  }

  function send<T extends SyncTexWorkerResponse["type"]>(
    message: WithoutId<Extract<SyncTexWorkerRequest, { type: T }>>,
  ) {
    return new Promise<Extract<SyncTexWorkerResponse, { type: T }>>(
      (resolve, reject) => {
        const target = worker ?? start();
        const id = ++nextId;
        pending.set(id, {
          resolve: resolve as (response: SyncTexWorkerResponse) => void,
          reject,
        });
        try {
          target.postMessage({ ...message, id });
        } catch (error) {
          pending.delete(id);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      },
    );
  }

  async function load(rawUrl: string, paths: Iterable<string>) {
    const url = resolveUrl(rawUrl);
    if (loadedUrl === url) return true;
    if (failedUrl === url) return false;
    if (inflight?.url === url) return inflight.promise;

    const promise = send<"load">({
      type: "load",
      url,
      paths: [...paths],
    })
      .then((response) => {
        if (response.aborted) return false;
        if (response.ok) {
          loadedUrl = url;
          failedUrl = null;
          return true;
        }
        if (loadedUrl === url) loadedUrl = null;
        failedUrl = url;
        return false;
      })
      .catch(() => false)
      .finally(() => {
        if (inflight?.promise === promise) inflight = null;
      });

    inflight = { url, promise };
    return promise;
  }

  async function forward(
    rawUrl: string,
    paths: Iterable<string>,
    path: string,
    line: number,
  ) {
    const url = resolveUrl(rawUrl);
    if (!(await load(url, paths))) return null;
    try {
      const response = await send<"forward">({
        type: "forward",
        url,
        path,
        line,
      });
      return response.box;
    } catch {
      return null;
    }
  }

  async function inverse(
    rawUrl: string,
    paths: Iterable<string>,
    page: number,
    x: number,
    y: number,
  ) {
    const url = resolveUrl(rawUrl);
    if (!(await load(url, paths))) return null;
    try {
      const response = await send<"inverse">({
        type: "inverse",
        url,
        page,
        x,
        y,
      });
      return response.box;
    } catch {
      return null;
    }
  }

  function clear() {
    loadedUrl = null;
    failedUrl = null;
    inflight = null;
    if (!worker) return;
    void send<"clear">({ type: "clear" }).catch(() => {});
  }

  function terminate() {
    reset("The SyncTeX worker was terminated.");
  }

  return { load, forward, inverse, clear, terminate };
}
