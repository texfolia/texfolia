import * as v from "valibot";

// The TeX Live engines a project can compile with. The compiler runs each
// through latexmk.
export const compileEngines = ["pdflatex", "xelatex", "lualatex"] as const;
export const compileEngineSchema = v.picklist(compileEngines);
export type CompileEngine = v.InferOutput<typeof compileEngineSchema>;
export const defaultCompileEngine: CompileEngine = "pdflatex";
