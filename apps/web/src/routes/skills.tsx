import { IconArrowUpRight } from "@tabler/icons-react";
import { createFileRoute } from "@tanstack/react-router";

import {
  ContentPage,
  ContentSection,
  CopyableCode,
  textLink,
} from "#/components/content-page";
import { pageHead } from "#/lib/head";

const repository = "https://github.com/texfolia/skills";

// Mirrors the "Available skills" table in the texfolia/skills README. Add a
// row here when a skill is added there.
const skills = [
  {
    name: "latex-debugging",
    description:
      "Diagnoses compile errors, warnings, unresolved references, and package problems, and fixes the cause with the smallest change.",
  },
  {
    name: "latex-writing",
    description:
      "Drafts and edits prose in LaTeX source while keeping its meaning, citations, labels, and markup intact.",
  },
  {
    name: "latex-math",
    description:
      "Writes and fixes equations, alignment, symbols, and equation references, reusing the document’s own notation.",
  },
  {
    name: "latex-tables",
    description:
      "Builds readable tables with aligned columns, headers, units, captions, and long tables that fit the page.",
  },
  {
    name: "latex-figures",
    description:
      "Adds and arranges figures, captions, labels, subfigures, and image files, and fixes float placement.",
  },
  {
    name: "latex-bibliography",
    description:
      "Manages BibTeX and BibLaTeX entries and citation commands, and fixes bibliography build errors without inventing sources.",
  },
  {
    name: "latex-layout",
    description:
      "Improves pagination, spacing, page geometry, headers and footers, and content that overflows the page.",
  },
  {
    name: "latex-accessibility",
    description:
      "Improves document structure, image descriptions, reading order, and link text for accessible PDFs.",
  },
  {
    name: "latex-glossaries",
    description:
      "Maintains glossary and acronym entries, printed lists, indexes, and their build steps.",
  },
  {
    name: "beamer",
    description:
      "Structures and edits Beamer presentations: frames, overlays, themes, speaker notes, and slide layout.",
  },
  {
    name: "tikz",
    description:
      "Creates and maintains TikZ and PGF diagrams with reusable styles, clear layout, and labels.",
  },
];

function Skills() {
  return (
    <ContentPage
      title="Agent skills for LaTeX"
      lead="Skills teach coding agents how to work on LaTeX documents: fix a failing build, set an equation, lay out a table. Each one is a short Markdown file that your agent reads when a task calls for it."
    >
      <ContentSection
        id="install"
        title="Install"
        description={
          <>
            Needs Node.js. Works with agents that support the{" "}
            <a href="https://agentskills.io" className={textLink}>
              Agent Skills
            </a>{" "}
            format, such as Claude Code, Codex, Cursor, and Zed.
          </>
        }
      >
        <p className="max-w-prose">
          Run this in your project to add every skill. It asks which agents to
          set them up for.
        </p>
        <CopyableCode
          label="install command"
          code="npx skills add texfolia/skills"
        />
        <p className="max-w-prose">
          To add one skill, name it with <code>--skill</code>:
        </p>
        <CopyableCode
          label="single-skill install command"
          code="npx skills add texfolia/skills --skill tikz"
        />
        <p className="max-w-prose">
          To install by hand, copy a skill’s folder from the{" "}
          <a href={repository} className={textLink}>
            repository
          </a>{" "}
          into your agent’s skills folder, such as <code>.agents/skills/</code>{" "}
          or <code>.claude/skills/</code>. In a Texfolia project, the{" "}
          <a
            href="https://docs.texfolia.com/ai-assistant/#project-instructions-and-skills"
            className={textLink}
          >
            built-in assistant
          </a>{" "}
          reads skills from <code>.agents/skills/</code>.
        </p>
      </ContentSection>

      <ContentSection
        id="example"
        title="Example"
        description="Ask for the task. The agent picks the skill from its description."
      >
        <CopyableCode
          label="example prompt"
          code="main.tex stopped compiling after I added the results table. Find the cause and fix it."
        />
        <p className="max-w-prose">
          The agent loads <code>latex-debugging</code>: it rebuilds the document
          with your project’s build command, reads the first error in the log,
          and fixes that error instead of hiding the warnings that follow. If
          the table needs work too, it can load <code>latex-tables</code>. Some
          agents also let you call a skill by name, such as{" "}
          <code>/latex-math</code> in Zed.
        </p>
      </ContentSection>

      <ContentSection
        id="available"
        title="Available skills"
        description={
          <>
            All skills are MIT-licensed, in{" "}
            <a href={repository} className={textLink}>
              texfolia/skills
            </a>{" "}
            on GitHub.
          </>
        }
      >
        <ul className="divide-y border-y">
          {skills.map((skill) => (
            <li
              key={skill.name}
              className="grid gap-2 py-5 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-baseline sm:gap-6"
            >
              <h3 className="font-mono text-sm font-medium">{skill.name}</h3>
              <p className="text-muted-foreground text-sm leading-6 text-pretty">
                {skill.description}
              </p>
              <a
                href={`${repository}/blob/main/skills/${skill.name}/SKILL.md`}
                className="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1 rounded-sm text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
              >
                Source
                <span className="sr-only"> of {skill.name}</span>
                <IconArrowUpRight aria-hidden="true" className="size-4" />
              </a>
            </li>
          ))}
        </ul>
      </ContentSection>
    </ContentPage>
  );
}

export const Route = createFileRoute("/skills")({
  head: () =>
    pageHead({
      title: "Agent skills for LaTeX | Texfolia",
      description:
        "Open-source skills that teach coding agents to write, fix, and lay out LaTeX: equations, tables, figures, TikZ, Beamer, bibliographies, and more.",
    }),
  component: Skills,
});
