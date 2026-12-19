import assert from "node:assert/strict";

import { r2Endpoint } from "~/server/storage/buckets";
import { s3Bucket } from "~/server/storage/s3-bucket";

// The S3 adapter against the MinIO that `bun run infra:start` runs, configured by
// the web app's .env.
const env = process.env;
assert(env.R2_ACCOUNT_ID, "Run bun run test:s3-bucket");
const endpoint = r2Endpoint(env.R2_ACCOUNT_ID);
const bucket = s3Bucket({
  endpoint,
  accessKeyId: env.R2_ACCESS_KEY_ID!,
  secretAccessKey: env.R2_SECRET_ACCESS_KEY!,
  region: "auto",
  bucket: env.ARTIFACTS_BUCKET ?? "texfolia-compilations",
});
const prefix = `s3-bucket-test/${crypto.randomUUID()}/`;
const keys = ["a.txt", "nested/b c.pdf", "ünïcode+plus.bin"].map(
  (name) => prefix + name,
);

try {
  const created = await bucket.put(keys[0]!, "hello world", {
    onlyIf: new Headers({ "If-None-Match": "*" }),
  });
  assert.equal(created?.size, 11);
  assert.equal(
    await bucket.put(keys[0]!, "other", {
      onlyIf: new Headers({ "If-None-Match": "*" }),
    }),
    null,
    "a create-only write to an existing key is refused",
  );
  assert.equal(await (await bucket.get(keys[0]!))?.text(), "hello world");

  const offset = await bucket.get(keys[0]!, { range: { offset: 6 } });
  assert.equal(offset?.size, 11, "an offset read reports the whole size");
  assert.equal(await offset?.text(), "world");

  await bucket.put(keys[1]!, new Blob(["%PDF"]).stream(), {
    httpMetadata: { contentType: "application/pdf" },
  });
  const pdf = await bucket.get(keys[1]!);
  assert.equal(pdf?.httpMetadata?.contentType, "application/pdf");
  assert.equal(await pdf?.text(), "%PDF");
  await bucket.put(keys[2]!, new Uint8Array([0, 255]));
  assert.deepEqual(
    new Uint8Array(await (await bucket.get(keys[2]!))!.arrayBuffer()),
    new Uint8Array([0, 255]),
  );

  const listed: string[] = [];
  let cursor: string | undefined;
  let pages = 0;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 2 });
    pages++;
    for (const object of page.objects) {
      assert(object.uploaded.getTime() > Date.now() - 60_000);
      listed.push(object.key);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  assert.equal(pages, 2, "listing pages by its limit");
  assert.deepEqual(listed.sort(), [...keys].sort());

  await bucket.delete(keys[0]!);
  assert.equal(await bucket.get(keys[0]!), null);
  await bucket.delete(keys);
  assert.deepEqual((await bucket.list({ prefix })).objects, []);
  console.info("S3 bucket passed against", endpoint);
} finally {
  await bucket.delete(keys);
}
