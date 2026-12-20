import { eq } from "drizzle-orm";

import { user } from "#lib/server/db/schema.ts";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  const [row] = await locals.db
    .select({ settings: user.settings })
    .from(user)
    .where(eq(user.id, locals.user!.id))
    .limit(1);

  const raw = (row?.settings ?? {}) as Record<string, unknown>;
  const editor = (raw.editor ?? {}) as Record<string, unknown>;
  const compile = (raw.compile ?? {}) as Record<string, unknown>;
  const spelling = (raw.spelling ?? {}) as Record<string, unknown>;

  return {
    preferences: {
      keymap:
        editor.keymap === "vim" || raw.vimMode === true ? "vim" : "default",
      fontSize: typeof editor.fontSize === "number" ? editor.fontSize : 13.5,
      wrapLines:
        typeof editor.wrapLines === "boolean" ? editor.wrapLines : true,
      lintDelay: typeof editor.lintDelay === "number" ? editor.lintDelay : 250,
      defaultEngine:
        typeof compile.defaultEngine === "string"
          ? compile.defaultEngine
          : typeof raw.defaultEngine === "string"
            ? raw.defaultEngine
            : "pdflatex",
      autoCompile:
        typeof compile.autoCompile === "boolean"
          ? compile.autoCompile
          : typeof raw.autoCompile === "boolean"
            ? raw.autoCompile
            : true,
      autoCompileDelay:
        typeof compile.autoCompileDelay === "number"
          ? compile.autoCompileDelay
          : 1500,
      spellingLanguage:
        typeof spelling.language === "string" ? spelling.language : "en-US",
      spellingGrammar:
        typeof spelling.grammar === "boolean" ? spelling.grammar : true,
    },
  };
};
