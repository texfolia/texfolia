import type { ObjectStore } from "./types";

// The Workers adapters for a coordinator's storage.

export function artifactStore(bucket: R2Bucket): ObjectStore {
  const open: ObjectStore["open"] = async (key, offset = 0) => {
    const object = await bucket.get(
      key,
      offset ? { range: { offset } } : undefined,
    );
    return object ? { size: object.size, body: object.body } : null;
  };
  const createOptions = (key: string) => ({
    onlyIf: new Headers({ "If-None-Match": "*" }),
    httpMetadata: key.endsWith(".pdf")
      ? { contentType: "application/pdf" }
      : undefined,
  });
  return {
    open,
    async create(key, value) {
      return (await bucket.put(key, value, createOptions(key))) !== null;
    },
    upload(key, size, { create }) {
      // R2 needs the length of a streamed body up front.
      const { readable, writable } = new FixedLengthStream(size);
      return {
        body: writable,
        saved: bucket
          .put(key, readable, create ? createOptions(key) : undefined)
          .then((object) => object !== null),
      };
    },
    remove: (key) => bucket.delete(key),
    async *keys(prefix, before) {
      let cursor: string | undefined;
      do {
        const page = await bucket.list({ prefix, cursor });
        for (const object of page.objects)
          if (before === undefined || object.uploaded.getTime() < before)
            yield object.key;
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
    },
  };
}
