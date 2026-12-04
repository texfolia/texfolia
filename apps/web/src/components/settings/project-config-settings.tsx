import { IconAlertTriangle, IconFileSettings } from "@tabler/icons-react";
import { useLiveQuery } from "@tanstack/react-db";
import {
  compileEngines,
  type ConfigValue,
  type FmtConfig,
  isRuleLevel,
  type RuleLevel,
  ruleLevels,
  spellingLanguages,
} from "@texfolia/latex";
import { rules } from "@texfolia/lint";
import { Button } from "@texfolia/ui/components/button";
import { Checkbox } from "@texfolia/ui/components/checkbox";
import { Input } from "@texfolia/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@texfolia/ui/components/native-select";
import { useId, useState } from "react";

import { spellingLanguageLabels } from "#/lib/editor/spelling/languages";
import { isMainFileCandidate, projectMainFile } from "#/lib/projects/main-file";
import { projectPaths } from "#/lib/projects/paths";
import { useProjectFiles } from "#/providers/project-files-provider";
import { useSettings } from "#/providers/settings-provider";

import { SettingRow } from "./setting-row";
import type { SettingEntry } from "./settings-catalog";

type ConfigPath = readonly [string, ...string[]];

const keyLabel = (path: ConfigPath) =>
  `[${path.slice(0, -1).join(".")}] ${path.at(-1)}`;

function lookup(config: unknown, path: ConfigPath): unknown {
  let current = config;
  for (const key of path) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/**
 * One texfolia.toml key: what the file sets, whether it can be changed here,
 * and how to change it. Nothing can change while the file isn't valid.
 */
function useConfigKey(path: ConfigPath) {
  const { canWrite, invalid, value, set, check } = useSettings(
    ({ project, projectConfig, setProjectConfig }) => ({
      canWrite: !!project?.canWrite,
      invalid:
        projectConfig !== undefined &&
        projectConfig.text !== undefined &&
        projectConfig.config === undefined,
      value: lookup(projectConfig?.config, path),
      set: setProjectConfig,
      check: projectConfig?.check,
    }),
  );
  return {
    value,
    disabled: !canWrite || invalid,
    modified: value !== undefined,
    set: (next: ConfigValue | undefined) => void set(path, next),
    reset: () => void set(path, undefined),
    /** The parser's objection to a value, before it's written. */
    check: (next: ConfigValue) => check?.(path, next),
  };
}

function useProjectSettings() {
  return useSettings(({ projectConfig }) => projectConfig?.settings);
}

const engineLabels = {
  pdflatex: {
    name: "pdfLaTeX",
    detail: "The usual choice, and what most templates expect.",
  },
  xelatex: {
    name: "XeLaTeX",
    detail: "Unicode text and OpenType fonts through fontspec.",
  },
  lualatex: {
    name: "LuaLaTeX",
    detail: "Unicode, OpenType fonts and Lua code in documents.",
  },
} as const;

function MainFileRow() {
  const key = useConfigKey(["compile", "main"]);
  const files = useProjectFiles();
  const { data: nodes } = useLiveQuery(files.nodes);
  const id = useId();
  const paths = projectPaths(nodes);
  const candidates = [...paths.values()].filter(isMainFileCandidate).sort();
  const fallback = projectMainFile(paths, null)?.path;
  const chosen = typeof key.value === "string" ? key.value : "";
  return (
    <SettingRow
      id={id}
      category="Compile"
      title="Main document"
      settingKey={keyLabel(["compile", "main"])}
      description="The file Texfolia compiles, relative to texfolia.toml. Moving it here updates this setting."
      modified={key.modified}
      onReset={key.reset}
    >
      <NativeSelect
        id={id}
        className="w-full"
        value={chosen}
        disabled={key.disabled}
        onChange={(event) => key.set(event.target.value || undefined)}
      >
        <NativeSelectOption value="">
          {fallback ? `Default (${fallback})` : "Default (main.tex)"}
        </NativeSelectOption>
        {chosen && !candidates.includes(chosen) && (
          <NativeSelectOption value={chosen}>
            {chosen} (missing)
          </NativeSelectOption>
        )}
        {candidates.map((path) => (
          <NativeSelectOption key={path} value={path}>
            {path}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </SettingRow>
  );
}

function EngineRow() {
  const key = useConfigKey(["compile", "engine"]);
  const settings = useProjectSettings();
  const id = useId();
  const engine = settings?.engine ?? "pdflatex";
  return (
    <SettingRow
      id={id}
      category="Compile"
      title="Engine"
      settingKey={keyLabel(["compile", "engine"])}
      description={`The TeX Live engine that builds the PDF. The first build after a change starts from scratch. ${engineLabels[engine].detail}`}
      modified={key.modified}
      onReset={key.reset}
    >
      <NativeSelect
        id={id}
        className="w-full"
        value={engine}
        disabled={key.disabled}
        onChange={(event) => key.set(event.target.value)}
      >
        {compileEngines.map((option) => (
          <NativeSelectOption key={option} value={option}>
            {engineLabels[option].name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </SettingRow>
  );
}

function SpellingLanguageRow() {
  const key = useConfigKey(["spelling", "language"]);
  const settings = useProjectSettings();
  const id = useId();
  return (
    <SettingRow
      id={id}
      category="Spelling and grammar"
      title="Language"
      settingKey={keyLabel(["spelling", "language"])}
      description="Checks prose in LaTeX files with Harper, skipping commands, math, comments and label, reference and citation keys."
      modified={key.modified}
      onReset={key.reset}
    >
      <NativeSelect
        id={id}
        className="w-full"
        value={settings?.spelling.language ?? "en-US"}
        disabled={key.disabled}
        onChange={(event) => key.set(event.target.value)}
      >
        {spellingLanguages.map((language) => (
          <NativeSelectOption key={language} value={language}>
            {language === "off" ? "Off" : spellingLanguageLabels[language]}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </SettingRow>
  );
}

function BooleanRow({
  path,
  category,
  title,
  description,
  value,
  disabled,
}: {
  path: ConfigPath;
  category: string;
  title: string;
  description: string;
  /** The value in effect, set or not. */
  value: boolean;
  disabled?: boolean;
}) {
  const key = useConfigKey(path);
  const id = useId();
  return (
    <SettingRow
      category={category}
      title={title}
      settingKey={keyLabel(path)}
      modified={key.modified}
      onReset={key.reset}
    >
      <div className="flex items-start gap-2">
        <Checkbox
          id={id}
          className="mt-0.5"
          checked={value}
          disabled={key.disabled || disabled}
          onCheckedChange={(checked) => key.set(checked === true)}
        />
        <label htmlFor={id} className="text-muted-foreground text-sm">
          {description}
        </label>
      </div>
    </SettingRow>
  );
}

function GrammarRow() {
  const settings = useProjectSettings();
  return (
    <BooleanRow
      path={["spelling", "grammar"]}
      category="Spelling and grammar"
      title="Grammar"
      description="Check grammar as well as spelling."
      value={settings?.spelling.grammar ?? true}
      disabled={settings?.spelling.language === "off"}
    />
  );
}

type FmtKey = keyof FmtConfig;

/**
 * A number that saves once it's valid and focus leaves, or on Enter. One the
 * file can't hold stays as typed, with the reason, and isn't written.
 */
function NumberRow({
  fmtKey,
  title,
  description,
  value,
  disabled,
}: {
  fmtKey: FmtKey;
  title: string;
  description: string;
  value: number;
  disabled?: boolean;
}) {
  const path = ["fmt", fmtKey] as const;
  const key = useConfigKey(path);
  const id = useId();
  const errorId = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const problem =
    typed === null
      ? undefined
      : typed.trim() === "" || Number.isNaN(Number(typed))
        ? "Enter a number."
        : key.check(Number(typed));
  const commit = () => {
    if (typed === null || problem) return;
    if (Number(typed) !== value) key.set(Number(typed));
    setTyped(null);
  };
  return (
    <SettingRow
      id={id}
      category="Formatting"
      title={title}
      settingKey={keyLabel(path)}
      description={description}
      modified={key.modified}
      onReset={key.reset}
      error={problem ? { id: errorId, message: problem } : undefined}
    >
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        className="w-32"
        value={typed ?? value}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? errorId : undefined}
        disabled={key.disabled || disabled}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
          if (event.key === "Escape" && typed !== null) {
            event.stopPropagation();
            setTyped(null);
          }
        }}
      />
    </SettingRow>
  );
}

/**
 * A list of names, written comma-separated, saved when focus leaves. A list
 * the file can't hold stays as typed, with the reason, and isn't written.
 */
function ListRow({
  fmtKey,
  title,
  description,
  single,
}: {
  fmtKey: "lists" | "verbatims" | "no-indent-envs" | "wrap-chars";
  title: string;
  description: string;
  /** Single characters, shown quoted so a space is visible. */
  single?: boolean;
}) {
  const path = ["fmt", fmtKey] as const;
  const key = useConfigKey(path);
  const id = useId();
  const current = Array.isArray(key.value)
    ? (key.value as string[])
    : single
      ? [" "]
      : [];
  const shown = single
    ? current.map((item) => JSON.stringify(item)).join(" ")
    : current.join(", ");
  const errorId = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const parsed = typed === null ? undefined : parseList(typed, single);
  const problem =
    parsed === undefined
      ? undefined
      : typeof parsed === "string"
        ? parsed
        : key.check(parsed);
  const commit = () => {
    if (typed === null || problem || typeof parsed !== "object") return;
    if (JSON.stringify(parsed) !== JSON.stringify(current)) key.set(parsed);
    setTyped(null);
  };
  return (
    <SettingRow
      id={id}
      category="Formatting"
      title={title}
      settingKey={keyLabel(path)}
      description={description}
      modified={key.modified}
      onReset={key.reset}
      error={problem ? { id: errorId, message: problem } : undefined}
    >
      <Input
        id={id}
        className="font-mono"
        value={typed ?? shown}
        placeholder={single ? '" "' : "proof, theorem"}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? errorId : undefined}
        disabled={key.disabled}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
          if (event.key === "Escape" && typed !== null) {
            event.stopPropagation();
            setTyped(null);
          }
        }}
      />
    </SettingRow>
  );
}

function FormattingNumber(props: {
  fmtKey: "tabsize" | "wraplen" | "wrapmin";
  title: string;
  description: string;
}) {
  const settings = useProjectSettings();
  const formatting = settings?.formatting;
  const fmt = formatting?.fmt;
  const wraplen = fmt?.wraplen ?? formatting?.width ?? 80;
  const value =
    props.fmtKey === "tabsize"
      ? (fmt?.tabsize ?? formatting?.indent ?? 2)
      : props.fmtKey === "wraplen"
        ? wraplen
        : (fmt?.wrapmin ?? (wraplen < 50 ? wraplen : wraplen - 10));
  const wrap = fmt?.wrap ?? formatting?.wrap ?? true;
  return (
    <NumberRow
      {...props}
      value={value}
      disabled={props.fmtKey !== "tabsize" && !wrap}
    />
  );
}

function TabCharRow() {
  const key = useConfigKey(["fmt", "tabchar"]);
  const id = useId();
  return (
    <SettingRow
      id={id}
      category="Formatting"
      title="Indent with"
      settingKey={keyLabel(["fmt", "tabchar"])}
      description="Format document indents with spaces or tabs."
      modified={key.modified}
      onReset={key.reset}
    >
      <NativeSelect
        id={id}
        className="w-full"
        value={key.value === "tab" ? "tab" : "space"}
        disabled={key.disabled}
        onChange={(event) => key.set(event.target.value)}
      >
        <NativeSelectOption value="space">Spaces</NativeSelectOption>
        <NativeSelectOption value="tab">Tabs</NativeSelectOption>
      </NativeSelect>
    </SettingRow>
  );
}

function WrapRow() {
  const settings = useProjectSettings();
  const formatting = settings?.formatting;
  return (
    <BooleanRow
      path={["fmt", "wrap"]}
      category="Formatting"
      title="Wrap"
      description="Wrap lines longer than the line length."
      value={formatting?.fmt?.wrap ?? formatting?.wrap ?? true}
    />
  );
}

function FormatTablesRow() {
  const key = useConfigKey(["fmt", "format-tables"]);
  return (
    <BooleanRow
      path={["fmt", "format-tables"]}
      category="Formatting"
      title="Align tables"
      description="Align the columns of tables."
      value={key.value === true}
    />
  );
}

const levelLabels: Record<RuleLevel, string> = {
  off: "Off",
  error: "Error",
  warning: "Warning",
  info: "Info",
  hint: "Hint",
};

function ruleRow(rule: (typeof rules)[number]) {
  function RuleRow() {
    const path = ["lint", "rules", rule.code] as const;
    const key = useConfigKey(path);
    const id = useId();
    const level = isRuleLevel(key.value) ? key.value : rule.level;
    return (
      <SettingRow
        id={id}
        category="Linting"
        title={rule.code}
        settingKey={`[lint.rules] ${rule.code}`}
        description={rule.description}
        modified={key.modified}
        onReset={key.reset}
      >
        <NativeSelect
          id={id}
          className="w-full"
          value={level}
          disabled={key.disabled}
          onChange={(event) => key.set(event.target.value)}
        >
          {ruleLevels.map((option) => (
            <NativeSelectOption key={option} value={option}>
              {levelLabels[option]}
              {option === rule.level ? " (default)" : ""}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </SettingRow>
    );
  }
  return RuleRow;
}

/** The file itself: open it, and what's wrong with it. */
export function ProjectConfigStatus({ onOpen }: { onOpen?: () => void }) {
  const { exists, problems, canWrite, open, ready } = useSettings(
    ({ project, projectConfig }) => ({
      ready: projectConfig !== undefined,
      exists: projectConfig?.text !== undefined,
      problems: projectConfig?.problems,
      canWrite: !!project?.canWrite,
      open: projectConfig?.open,
    }),
  );
  const [error, setError] = useState("");
  if (!ready) return null;
  const errors = (problems ?? []).filter(
    (problem) => problem.severity === "error",
  );
  return (
    <div className="mb-3 flex flex-col gap-3 rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <IconFileSettings
          aria-hidden="true"
          className="text-muted-foreground size-4 shrink-0"
        />
        <p className="text-muted-foreground min-w-0 flex-1">
          Project settings are saved in <code>texfolia.toml</code>, shared with
          everyone in this project and with the <code>texfolia</code> command.
          Changes here apply right away.
          {!canWrite && " You have view access."}
        </p>
        {(exists || canWrite) && open && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setError("");
              open()
                .then(onOpen)
                .catch((cause: unknown) =>
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "texfolia.toml could not be opened.",
                  ),
                );
            }}
          >
            {exists ? "Open texfolia.toml" : "Create texfolia.toml"}
          </Button>
        )}
      </div>
      {errors.length > 0 && (
        <div role="alert" className="text-destructive flex gap-2">
          <IconAlertTriangle
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0"
          />
          <div className="min-w-0">
            <p className="font-medium">
              texfolia.toml has{" "}
              {errors.length === 1 ? "a mistake" : `${errors.length} mistakes`}.
              Fix the file to change settings here; until then, the defaults
              apply.
            </p>
            <ul className="mt-1 list-disc pl-4">
              {errors.slice(0, 3).map((problem) => (
                <li
                  key={`${problem.line}:${problem.column}:${problem.message}`}
                >
                  Line {problem.line}: {problem.message}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

const wrapCharsDescription =
  'Characters lines may wrap after, each in quotes, such as " " ",". Leaving out " " stops wrapping at spaces.';

const fmtDescriptions = {
  tabsize: "Indentation characters per level.",
  wraplen: "Format document wraps lines longer than this.",
  wrapmin:
    "Wrapped lines aim to be at least this long. Default: the line length minus 10, or the line length when it's under 50.",
};

/** Every setting texfolia.toml holds, in the order Settings lists them. */
export const projectEntries: SettingEntry[] = [
  {
    id: "compile.main",
    section: "Compile",
    title: "Main document",
    settingKey: keyLabel(["compile", "main"]),
    keywords: "root file compile entry",
    description: "The file Texfolia compiles.",
    Row: MainFileRow,
  },
  {
    id: "compile.engine",
    section: "Compile",
    title: "Engine",
    settingKey: keyLabel(["compile", "engine"]),
    keywords: "pdflatex xelatex lualatex compiler tex live",
    description: "The TeX Live engine that builds the PDF.",
    Row: EngineRow,
  },
  {
    id: "fmt.tabsize",
    section: "Formatting",
    title: "Indent width",
    settingKey: keyLabel(["fmt", "tabsize"]),
    keywords: "tab size indentation spaces format document",
    description: fmtDescriptions.tabsize,
    Row: () => (
      <FormattingNumber
        fmtKey="tabsize"
        title="Indent width"
        description={fmtDescriptions.tabsize}
      />
    ),
  },
  {
    id: "fmt.tabchar",
    section: "Formatting",
    title: "Indent with",
    settingKey: keyLabel(["fmt", "tabchar"]),
    keywords: "tabs spaces indentation",
    description: "Format document indents with spaces or tabs.",
    Row: TabCharRow,
  },
  {
    id: "fmt.wrap",
    section: "Formatting",
    title: "Wrap",
    settingKey: keyLabel(["fmt", "wrap"]),
    keywords: "line wrapping long lines",
    description: "Wrap lines longer than the line length.",
    Row: WrapRow,
  },
  {
    id: "fmt.wraplen",
    section: "Formatting",
    title: "Line length",
    settingKey: keyLabel(["fmt", "wraplen"]),
    keywords: "maximum line width columns wrap",
    description: fmtDescriptions.wraplen,
    Row: () => (
      <FormattingNumber
        fmtKey="wraplen"
        title="Line length"
        description={fmtDescriptions.wraplen}
      />
    ),
  },
  {
    id: "fmt.wrapmin",
    section: "Formatting",
    title: "Minimum wrapped length",
    settingKey: keyLabel(["fmt", "wrapmin"]),
    keywords: "wrap minimum line width",
    description: fmtDescriptions.wrapmin,
    Row: () => (
      <FormattingNumber
        fmtKey="wrapmin"
        title="Minimum wrapped length"
        description={fmtDescriptions.wrapmin}
      />
    ),
  },
  {
    id: "fmt.format-tables",
    section: "Formatting",
    title: "Align tables",
    settingKey: keyLabel(["fmt", "format-tables"]),
    keywords: "tabular columns alignment",
    description: "Align the columns of tables.",
    Row: FormatTablesRow,
  },
  {
    id: "fmt.lists",
    section: "Formatting",
    title: "List environments",
    settingKey: keyLabel(["fmt", "lists"]),
    keywords: "itemize enumerate",
    description:
      "Environments formatted like itemize, besides itemize, enumerate, description, inlineroman and inventory. Separate names with commas.",
    Row: () => (
      <ListRow
        fmtKey="lists"
        title="List environments"
        description="Environments formatted like itemize, besides itemize, enumerate, description, inlineroman and inventory. Separate names with commas."
      />
    ),
  },
  {
    id: "fmt.verbatims",
    section: "Formatting",
    title: "Verbatim environments",
    settingKey: keyLabel(["fmt", "verbatims"]),
    keywords: "code listings minted",
    description:
      "Environments left exactly as written, besides verbatim, Verbatim, lstlisting, minted and comment. Separate names with commas.",
    Row: () => (
      <ListRow
        fmtKey="verbatims"
        title="Verbatim environments"
        description="Environments left exactly as written, besides verbatim, Verbatim, lstlisting, minted and comment. Separate names with commas."
      />
    ),
  },
  {
    id: "fmt.no-indent-envs",
    section: "Formatting",
    title: "Unindented environments",
    settingKey: keyLabel(["fmt", "no-indent-envs"]),
    keywords: "indentation document proof",
    description:
      "Environments whose bodies aren't indented, besides document. Separate names with commas.",
    Row: () => (
      <ListRow
        fmtKey="no-indent-envs"
        title="Unindented environments"
        description="Environments whose bodies aren't indented, besides document. Separate names with commas."
      />
    ),
  },
  {
    id: "fmt.wrap-chars",
    section: "Formatting",
    title: "Wrap after",
    settingKey: keyLabel(["fmt", "wrap-chars"]),
    keywords: "wrap characters break",
    description: wrapCharsDescription,
    Row: () => (
      <ListRow
        fmtKey="wrap-chars"
        single
        title="Wrap after"
        description={wrapCharsDescription}
      />
    ),
  },
  {
    id: "spelling.language",
    section: "Spelling and grammar",
    title: "Language",
    settingKey: keyLabel(["spelling", "language"]),
    keywords: "spellcheck dictionary english harper",
    description: "The language spelling is checked in, or Off.",
    Row: SpellingLanguageRow,
  },
  {
    id: "spelling.grammar",
    section: "Spelling and grammar",
    title: "Grammar",
    settingKey: keyLabel(["spelling", "grammar"]),
    keywords: "harper grammar check",
    description: "Check grammar as well as spelling.",
    Row: GrammarRow,
  },
  ...rules.map((rule): SettingEntry => ({
    id: `lint.rules.${rule.code}`,
    section: "Linting",
    title: rule.code,
    settingKey: `[lint.rules] ${rule.code}`,
    keywords: `lint rule ${rule.category} ${rule.level}`,
    description: rule.description,
    Row: ruleRow(rule),
  })),
];

/**
 * What a list row's text says: names separated by commas, or for single
 * characters, each in double quotes. A string says why it can't be read.
 */
export function parseList(text: string, single?: boolean): string[] | string {
  if (!single)
    return text
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  const items: string[] = [];
  const rest = text.replaceAll(/"((?:[^"\\]|\\.)*)"/g, (_, body: string) => {
    try {
      items.push(JSON.parse(`"${body}"`) as string);
      return "";
    } catch {
      return "\0";
    }
  });
  return rest.trim() === ""
    ? items
    : 'Write each character in double quotes, such as " " ",".';
}
