// @ts-expect-error: a JSON module, embedded by workerd.ts.
import data from "cases.json";
// The Worker workerd.ts runs. GET /start instantiates the WASM module;
// GET /run?case=<name>&candidate=<ts|tsTuned|rust>&n=<runs> parses a case n
// times. workerd's clock only moves on I/O, so workerd.ts times requests
// from outside.
// @ts-expect-error: workerd's module rules give the compiled module.
import wasm from "parser.wasm";

import type { Case } from "./cases.js";
import { parseWith, startWasm } from "./runtime-entry.js";

const cases = new Map((data as Case[]).map((c) => [c.name, c]));
let started = false;

export default {
  fetch(request: Request) {
    const url = new URL(request.url);
    if (url.pathname === "/start") {
      if (!started) startWasm(wasm as WebAssembly.Module);
      started = true;
      return new Response("ok");
    }
    const testCase = cases.get(url.searchParams.get("case") ?? "");
    const candidate = url.searchParams.get("candidate") as
      "ts" | "tsTuned" | "rust";
    if (!testCase) return new Response("no such case", { status: 404 });
    const runs = Number(url.searchParams.get("n"));
    let count = 0;
    for (let i = 0; i < runs; i++)
      count += parseWith(candidate, testCase).length;
    return Response.json({ count });
  },
};
