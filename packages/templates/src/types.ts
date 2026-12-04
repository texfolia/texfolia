/**
 * One file a starter copies into a new project. Text files hold UTF-8 text;
 * binary files hold base64.
 */
export type StarterFile = {
  /** A relative path with `/` separators, such as `chapters/intro.tex`. */
  path: string;
  kind: "text" | "binary";
  content: string;
};

/** What a list of starters shows: no file contents, so it stays small. */
export type StarterSummary = {
  id: string;
  title: string;
  description: string;
  /** The URL of an image of the starter's first page. */
  preview: string;
  /** The file the starter's texfolia.toml compiles, from `[compile] main`. */
  main: string;
  /** The TeX engine, from `[compile] engine`. */
  engine: string;
  /** Every file the starter copies, sorted, without contents. */
  paths: readonly string[];
};

/** A built-in project starter, read from `starters/<id>/`. */
export type Starter = {
  id: string;
  title: string;
  description: string;
  files: readonly StarterFile[];
};
