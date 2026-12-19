import type { BuildInput } from "../../lib/builds/build-input";
import type { ObjectStore } from "../../lib/builds/types";

export type StoredObject = { bytes: Uint8Array; uploaded: number };

const encode = (value: string | Uint8Array) =>
  typeof value === "string" ? new TextEncoder().encode(value) : value;

export function memoryStore(
  objects = new Map<string, StoredObject>(),
): ObjectStore {
  const put = (key: string, value: string | Uint8Array) => {
    objects.set(key, { bytes: encode(value), uploaded: Date.now() });
  };
  const open: ObjectStore["open"] = async (key, offset = 0) => {
    const object = objects.get(key);
    return object
      ? {
          size: object.bytes.length,
          body: new Blob([new Uint8Array(object.bytes).slice(offset)]).stream(),
        }
      : null;
  };
  const create: ObjectStore["create"] = async (key, value) => {
    if (objects.has(key)) return false;
    put(key, value);
    return true;
  };
  return {
    open,
    create,
    async remove(key) {
      objects.delete(key);
    },
    async *keys(prefix, before = Infinity) {
      for (const [key, object] of objects)
        if (key.startsWith(prefix) && object.uploaded < before) yield key;
    },
  };
}

/** What a test build compiles: tests name it in the build's version. */
export const buildText = (input: BuildInput) => input.version;

/** A one-file project. */
export const emptyProject: BuildInput = {
  engine: "pdflatex",
  mainFile: "main.tex",
  version: "",
  sources: [],
};
