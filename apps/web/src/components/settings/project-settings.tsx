import { useLiveQuery } from "@tanstack/react-db";
import {
  type CompileEngine,
  compileEngines,
  compileEngineSchema,
} from "@texfolia/contracts";
import { useId, useSyncExternalStore } from "react";
import * as v from "valibot";

import { Checkbox } from "#/components/ui/checkbox";
import { Field, FieldLabel } from "#/components/ui/field";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "#/components/ui/item";
import {
  NativeSelect,
  NativeSelectOption,
} from "#/components/ui/native-select";
import {
  spellingLanguageLabels,
  spellingLanguages,
  spellingLanguageSchema,
} from "#/lib/editor/spelling/languages";
import {
  isMainFileCandidate,
  projectMainFile,
  projectPaths,
} from "#/lib/projects";
import { useProjectFiles } from "#/providers/project-files-provider";
import { useSettings } from "#/providers/settings-provider";

import { LatexFormatSettingsFields } from "./latex-format-settings";

export function ProjectSettings() {
  return (
    <div className="min-h-64 py-1">
      <MainFileFields />
      <EngineFields />
      <FormattingFields />
      <SpellingFields />
    </div>
  );
}

function MainFileFields() {
  const { project, setMainFile } = useSettings(({ project, setMainFile }) => ({
    project,
    setMainFile,
  }));
  const files = useProjectFiles();
  const chosen = useSyncExternalStore(
    files.subscribe,
    () => files.getStatus().mainFile,
  );
  const { data: nodes } = useLiveQuery(files.nodes);
  const id = useId();
  const paths = projectPaths(nodes);
  const candidates = [...paths.values()].filter(isMainFileCandidate).sort();
  const fallback = projectMainFile(paths, null)?.path;
  return (
    <Item variant="outline" className="mb-4 items-start">
      <ItemContent>
        <ItemTitle>Main document</ItemTitle>
        <ItemDescription>
          The file that is compiled. Shared by everyone in this project.
        </ItemDescription>
        <fieldset disabled={!project?.canWrite} className="mt-5">
          <Field>
            <FieldLabel htmlFor={`${id}-main`}>Main document</FieldLabel>
            <NativeSelect
              id={`${id}-main`}
              value={chosen ?? ""}
              onChange={(event) => {
                void setMainFile(event.target.value || null);
              }}
            >
              <NativeSelectOption value="">
                {fallback ? `Automatic (${fallback})` : "Automatic"}
              </NativeSelectOption>
              {chosen !== null && !candidates.includes(chosen) && (
                <NativeSelectOption value={chosen} disabled>
                  {chosen} (missing)
                </NativeSelectOption>
              )}
              {candidates.map((path) => (
                <NativeSelectOption key={path} value={path}>
                  {path}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        </fieldset>
      </ItemContent>
    </Item>
  );
}

const engineLabels: Record<CompileEngine, { name: string; detail: string }> = {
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
};

function EngineFields() {
  const { project, engine, setEngine } = useSettings(
    ({ project, engine, setEngine }) => ({
      project,
      engine,
      setEngine,
    }),
  );
  const id = useId();
  if (!engine) return null;
  return (
    <Item variant="outline" className="mb-4 items-start">
      <ItemContent>
        <ItemTitle>Compiler</ItemTitle>
        <ItemDescription>
          The TeX Live engine that builds the PDF. Shared by everyone in this
          project. The first build after a change starts from scratch.
        </ItemDescription>
        <fieldset disabled={!project?.canWrite} className="mt-5">
          <Field>
            <FieldLabel htmlFor={`${id}-engine`}>Engine</FieldLabel>
            <NativeSelect
              id={`${id}-engine`}
              value={engine}
              aria-describedby={`${id}-engine-detail`}
              onChange={(event) => {
                const parsed = v.safeParse(
                  compileEngineSchema,
                  event.target.value,
                );
                if (parsed.success) void setEngine(parsed.output);
              }}
            >
              {compileEngines.map((option) => (
                <NativeSelectOption key={option} value={option}>
                  {engineLabels[option].name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <p
              id={`${id}-engine-detail`}
              className="text-muted-foreground text-sm"
            >
              {engineLabels[engine].detail}
            </p>
          </Field>
        </fieldset>
      </ItemContent>
    </Item>
  );
}

function FormattingFields() {
  const { project, formatting, setFormatting } = useSettings(
    ({ project, formatting, setFormatting }) => ({
      project,
      formatting,
      setFormatting,
    }),
  );
  return (
    <Item variant="outline" className="items-start">
      <ItemContent>
        <ItemTitle>LaTeX formatting</ItemTitle>
        <ItemDescription>
          Applied when you run Format document. These settings are shared by
          everyone in this project.
        </ItemDescription>
        {!project?.canWrite && (
          <p className="text-muted-foreground text-sm">
            You have view access. A project editor can change these settings.
          </p>
        )}
        <fieldset disabled={!project?.canWrite} className="mt-5">
          {formatting && (
            <LatexFormatSettingsFields
              settings={formatting}
              onChange={(next) => void setFormatting(next)}
            />
          )}
        </fieldset>
      </ItemContent>
    </Item>
  );
}

function SpellingFields() {
  const { project, spelling, setSpelling } = useSettings(
    ({ project, spelling, setSpelling }) => ({
      project,
      spelling,
      setSpelling,
    }),
  );
  const id = useId();
  if (!spelling) return null;
  return (
    <Item variant="outline" className="mt-4 items-start">
      <ItemContent>
        <ItemTitle>Spelling and grammar</ItemTitle>
        <ItemDescription>
          Checks prose in LaTeX files with Harper, skipping commands, math,
          comments and label, reference and citation keys. Shared by everyone in
          this project.
        </ItemDescription>
        <fieldset disabled={!project?.canWrite} className="mt-5 space-y-4">
          <Field>
            <FieldLabel htmlFor={`${id}-language`}>Language</FieldLabel>
            <NativeSelect
              id={`${id}-language`}
              value={spelling.language}
              onChange={(event) => {
                const parsed = v.safeParse(
                  spellingLanguageSchema,
                  event.target.value,
                );
                if (parsed.success)
                  void setSpelling({ ...spelling, language: parsed.output });
              }}
            >
              {spellingLanguages.map((language) => (
                <NativeSelectOption key={language} value={language}>
                  {language === "off"
                    ? "Off"
                    : spellingLanguageLabels[language]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field orientation="horizontal">
            <Checkbox
              id={`${id}-grammar`}
              checked={spelling.grammar}
              disabled={spelling.language === "off"}
              onCheckedChange={(grammar) =>
                void setSpelling({ ...spelling, grammar })
              }
            />
            <FieldLabel htmlFor={`${id}-grammar`}>Grammar checking</FieldLabel>
          </Field>
        </fieldset>
      </ItemContent>
    </Item>
  );
}
