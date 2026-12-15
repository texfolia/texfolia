import { expect, test } from "bun:test";

import { GitFs } from "./git-fs";

test("tracks byte limits across writes, overwrites, and unlinks", async () => {
  const fs = new GitFs(10, () => new Error("limit exceeded"));

  fs.add("/a/one.txt", "12345");

  expect(fs.size("/a/one.txt")).toBe(5);

  // Overwriting replaces the old size instead of double-counting it.
  await fs.promises.writeFile("/a/one.txt", "1234567890");

  expect(fs.size("/a/one.txt")).toBe(10);

  // Exceeding the limit rejects without corrupting existing files.
  await expect(fs.promises.writeFile("/a/two.txt", "x")).rejects.toThrow(
    "limit exceeded",
  );
  expect(fs.has("/a/two.txt")).toBe(false);
  expect(await fs.promises.readFile("/a/one.txt", "utf8")).toBe("1234567890");

  // Unlinking reclaims space so new writes succeed.
  await fs.promises.unlink("/a/one.txt");

  expect(fs.has("/a/one.txt")).toBe(false);

  await fs.promises.writeFile("/a/two.txt", "1234567890");

  expect(fs.size("/a/two.txt")).toBe(10);
});

test("copies subviews of shared ArrayBuffers without retaining the whole buffer", async () => {
  const fs = new GitFs(16, () => new Error("limit exceeded"));
  const shared = new Uint8Array(100);
  shared.set([1, 2, 3, 4], 10);
  const view = shared.subarray(10, 14);

  fs.add("/slice.bin", view);
  shared[10] = 99;

  const raw = (await fs.promises.readFile("/slice.bin")) as ArrayBuffer;

  expect(raw.byteLength).toBe(4);
  expect([...new Uint8Array(raw)]).toEqual([1, 2, 3, 4]);
});

test("enforces POSIX directory and symlink error codes", async () => {
  const fs = new GitFs(1024, () => new Error("limit exceeded"));
  await fs.promises.mkdir("/dir");
  await fs.promises.writeFile("/dir/file.txt", "hi");

  await expect(fs.promises.mkdir("/dir")).rejects.toMatchObject({
    code: "EEXIST",
  });
  await expect(fs.promises.mkdir("/dir/file.txt")).rejects.toMatchObject({
    code: "EEXIST",
  });
  await expect(fs.promises.rmdir("/dir")).rejects.toMatchObject({
    code: "ENOTEMPTY",
  });
  await expect(fs.promises.readFile("/dir")).rejects.toMatchObject({
    code: "EISDIR",
  });
  await expect(fs.promises.writeFile("/dir", "x")).rejects.toMatchObject({
    code: "EISDIR",
  });
  await expect(fs.promises.readdir("/dir/file.txt")).rejects.toMatchObject({
    code: "ENOTDIR",
  });
  await expect(fs.promises.stat("/missing")).rejects.toMatchObject({
    code: "ENOENT",
  });
  await expect(fs.promises.unlink("/missing")).rejects.toMatchObject({
    code: "ENOENT",
  });
  await expect(fs.promises.readlink("/dir/file.txt")).rejects.toMatchObject({
    code: "EINVAL",
  });
  await expect(fs.promises.symlink("/dir/link")).rejects.toMatchObject({
    code: "EPERM",
  });

  await fs.promises.unlink("/dir/file.txt");
  await fs.promises.rmdir("/dir");

  expect(await fs.promises.readdir("/")).toEqual([]);
});
