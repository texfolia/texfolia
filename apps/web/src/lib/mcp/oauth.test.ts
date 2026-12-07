import { expect, spyOn, test } from "bun:test";

import { createClientMetadataFetch, mcpResource } from "./oauth";

const fetchMetadata = createClientMetadataFetch("https://app.texfolia.com");

test("the MCP resource is the endpoint's URL", () => {
  expect(mcpResource("https://app.texfolia.com")).toBe(
    "https://app.texfolia.com/mcp",
  );
  expect(mcpResource("http://localhost:3000")).toBe(
    "http://localhost:3000/mcp",
  );
});

test.each([
  ["http://client.example.com/metadata.json", /HTTPS/],
  ["https://127.0.0.1/metadata.json", /public host name/],
  ["https://[::1]/metadata.json", /public host name/],
  ["https://8.8.8.8/metadata.json", /public host name/],
  ["https://localhost/metadata.json", /public host name/],
  ["https://metadata.google.internal/metadata.json", /public host name/],
  ["https://app.texfolia.com/metadata.json", /public host name/],
])("refuses %s", async (url, message) => {
  const fetched = spyOn(globalThis, "fetch");
  try {
    await expect(Promise.resolve(fetchMetadata(url))).rejects.toThrow(message);
    expect(fetched).not.toHaveBeenCalled();
  } finally {
    fetched.mockRestore();
  }
});

test("refuses methods other than GET and HEAD", async () => {
  await expect(
    Promise.resolve(
      fetchMetadata("https://client.example.com/metadata.json", {
        method: "POST",
      }),
    ),
  ).rejects.toThrow(/GET or HEAD/);
});

test("fetches a public host without following redirects", async () => {
  const fetched = spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(null, { status: 302, headers: { Location: "https://x" } }),
  );
  try {
    const response = await fetchMetadata(
      "https://client.example.com/metadata.json",
    );

    expect(response.status).toBe(302);

    const [request, init] = fetched.mock.calls[0] ?? [];

    expect((request as Request).url).toBe(
      "https://client.example.com/metadata.json",
    );
    expect(init).toEqual({ redirect: "manual" });
  } finally {
    fetched.mockRestore();
  }
});
