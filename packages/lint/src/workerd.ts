// Cloudflare Workers can't compile WebAssembly from bytes at run time, but
// they import .wasm files as compiled modules. The linter instantiates this
// one the first time it's used, so a Worker that never lints doesn't pay for
// it at startup.
import { provideLintWasmModule } from "./browser.js";
import wasmModule from "./wasm/texfolia_wasm_bg.wasm";

provideLintWasmModule(wasmModule);

export * from "./browser.js";
