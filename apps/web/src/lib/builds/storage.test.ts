import { expect, test } from "bun:test";

import {
  isBuildFileKey,
  readBuildFile,
  readBuildFileObject,
} from "~/data/builds/storage";

import { buildFileResponse } from "./storage";

const projectId = "6f1c1d8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const build = "0b7e6d5c-4b3a-4291-8f7e-6d5c4b3a2910";
const key = `projects/${projectId}/builds/${build}/out/main.pdf`;

test("build file keys belong to one project's builds", () => {
  expect(isBuildFileKey(projectId, key)).toBe(true);
  expect(isBuildFileKey(projectId, key, "out/main.pdf")).toBe(true);
  expect(isBuildFileKey(projectId, key, "main.pdf")).toBe(false);

  for (const other of [
    `projects/7f1c1d8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f/builds/${build}/main.pdf`,
    `projects/${projectId}/sources/${build}`,
    `projects/${projectId}/builds/${build}`,
    `projects/${projectId}/builds//main.pdf`,
    `projects/${projectId}/builds/${build}/../../../other/builds/x/main.pdf`,
    `projects/${projectId}/builds/${build}/./main.pdf`,
    `projects/${projectId}/builds/${build}/out//main.pdf`,
  ])
    expect(isBuildFileKey(projectId, other)).toBe(false);
});

test("finished outputs are read from storage, and only the project's", async () => {
  const reads: string[] = [];
  const bucket = {
    get: async (name: string) => {
      reads.push(name);
      return name === key
        ? ({ body: new Blob(["%PDF"]).stream() } as R2ObjectBody)
        : null;
    },
  } as Pick<R2Bucket, "get">;
  const body = await readBuildFile(projectId, key, { bucket });

  expect(await new Response(body).text()).toBe("%PDF");
  expect(
    await readBuildFile(projectId, key.replace("main", "gone"), { bucket }),
  ).toBeNull();
  expect(
    await readBuildFile("7f1c1d8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f", key, {
      bucket,
    }),
  ).toBeNull();
  expect(reads).toEqual([key, key.replace("main", "gone")]);
});

test("buildFileResponse emits Content-Length, ETag, 304, and 206 Range responses", async () => {
  const seenOptions: Array<R2GetOptions | undefined> = [];
  const bucket = {
    get: async (_name: string, options?: R2GetOptions) => {
      seenOptions.push(options);
      const hasRange =
        options?.range instanceof Headers && options.range.has("Range");
      return {
        body: new Blob([hasRange ? "%P" : "%PDF-1.7"]).stream(),
        size: 8,
        httpEtag: '"etag-123"',
        ...(hasRange ? { range: { offset: 0, length: 2 } } : {}),
      } as R2ObjectBody;
    },
  } as Pick<R2Bucket, "get">;

  const fullObj = await readBuildFileObject(projectId, key, { bucket });

  expect(fullObj).not.toBeNull();

  const fullRes = buildFileResponse(fullObj!, {
    "Content-Type": "application/pdf",
  });

  expect(fullRes.status).toBe(200);
  expect(fullRes.headers.get("Content-Length")).toBe("8");
  expect(fullRes.headers.get("ETag")).toBe('"etag-123"');
  expect(fullRes.headers.get("Accept-Ranges")).toBe("bytes");
  expect(await fullRes.text()).toBe("%PDF-1.7");

  const notModifiedObj = await readBuildFileObject(projectId, key, { bucket });
  const notModifiedRes = buildFileResponse(
    notModifiedObj!,
    { "Content-Type": "application/pdf" },
    new Headers({ "If-None-Match": '"etag-123"' }),
  );

  expect(notModifiedRes.status).toBe(304);
  expect(notModifiedRes.headers.get("ETag")).toBe('"etag-123"');

  const rangeHeaders = new Headers({ Range: "bytes=0-1" });
  const rangeObj = await readBuildFileObject(projectId, key, {
    bucket,
    range: rangeHeaders,
  });

  expect(seenOptions.at(-1)?.range).toBe(rangeHeaders);

  const rangeRes = buildFileResponse(
    rangeObj!,
    { "Content-Type": "application/pdf" },
    rangeHeaders,
  );

  expect(rangeRes.status).toBe(206);
  expect(rangeRes.headers.get("Content-Range")).toBe("bytes 0-1/8");
  expect(rangeRes.headers.get("Content-Length")).toBe("2");
  expect(rangeRes.headers.get("ETag")).toBe('"etag-123"');
  expect(await rangeRes.text()).toBe("%P");
});
