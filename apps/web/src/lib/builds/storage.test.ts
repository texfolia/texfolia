import { expect, test } from "bun:test";

import { isBuildFileKey, readBuildFile } from "./storage";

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
