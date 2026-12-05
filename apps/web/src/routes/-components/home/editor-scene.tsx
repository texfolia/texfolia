import {
  IconArrowBackUp,
  IconCheck,
  IconFileText,
  IconGitBranch,
  IconSparkles,
} from "@tabler/icons-react";
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import {
  Avatar,
  Cmd,
  Code,
  Cursor,
  FauxButton,
  Muted,
  Panel,
  Stage,
  Tabs,
} from "./scene-kit";

// The scene's one moment: the agent's fix lands, then the compile finishes.
// Opacity only, so nothing around it moves. With reduced motion the finished
// state shows as soon as the page hydrates.
const ease = [0.23, 1, 0.32, 1] as const;

function useMoment(delay: number, duration: number) {
  return useReducedMotion() ? { duration: 0 } : { delay, duration, ease };
}

function Before({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const transition = useMoment(1.2, 0.2);
  return (
    <motion.span
      className={className}
      initial={{ opacity: 1 }}
      animate={{ opacity: 0 }}
      transition={transition}
    >
      {children}
    </motion.span>
  );
}

function After({
  block,
  className,
  children,
}: {
  /** Renders a div, for block content such as the PDF table. */
  block?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const Element = block ? motion.div : motion.span;
  return (
    <Element
      className={className}
      initial={{ opacity: 0, filter: "blur(2px)" }}
      animate={{ opacity: 1, filter: "blur(0px)" }}
      transition={useMoment(1.3, 0.36)}
    >
      {children}
    </Element>
  );
}

const lines: Parameters<typeof Code>[0]["lines"] = [
  {
    n: 12,
    content: (
      <>
        <Cmd>\section</Cmd>
        {"{Results}"}
      </>
    ),
  },
  { n: 13, content: "" },
  { n: 14, content: "Soil organic carbon rose at all four grazed sites" },
  {
    n: 15,
    content: (
      <>
        between 2019 and 2024 (Table~<Cmd>\ref</Cmd>
        {"{tab:carbon}"}).
        <Cursor name="Maya" solid />
      </>
    ),
  },
  { n: 16, content: "" },
  {
    n: 17,
    mark: "agent",
    content: (
      <span className="grid">
        <Before className="[grid-area:1/1]">
          <Cmd>\begin</Cmd>
          {"{tabel}"}
          <Muted>[htbp]</Muted>
        </Before>
        <After className="[grid-area:1/1]">
          <Cmd>\begin</Cmd>
          {"{table}"}
          <Muted>[htbp]</Muted>
        </After>
      </span>
    ),
  },
  {
    n: 18,
    content: (
      <>
        {"  "}
        <Cmd>\centering</Cmd>
      </>
    ),
  },
  {
    n: 19,
    content: (
      <>
        {"  "}
        <Cmd>\begin</Cmd>
        {"{tabular}{lrr}"}
      </>
    ),
  },
  {
    n: 20,
    content: (
      <>
        {"    "}
        <Cmd>\toprule</Cmd>
      </>
    ),
  },
  {
    n: 21,
    content: (
      <>
        {"    Site  & 2019 & 2024 "}
        <Cmd>\\</Cmd>
      </>
    ),
  },
  {
    n: 22,
    content: (
      <>
        {"    "}
        <Cmd>\midrule</Cmd>
      </>
    ),
  },
  {
    n: 23,
    content: (
      <>
        {"    North & 41.2 & 44.8 "}
        <Cmd>\\</Cmd>
      </>
    ),
  },
  {
    n: 24,
    content: (
      <>
        {"    Ridge & 37.9 & 40.3 "}
        <Cmd>\\</Cmd>
        <Cursor name="Jon" />
      </>
    ),
  },
  {
    n: 25,
    content: (
      <>
        {"    Fen   & 52.6 & 55.1 "}
        <Cmd>\\</Cmd>
      </>
    ),
  },
  {
    n: 26,
    content: (
      <>
        {"    "}
        <Cmd>\bottomrule</Cmd>
      </>
    ),
  },
  {
    n: 27,
    content: (
      <>
        {"  "}
        <Cmd>\end</Cmd>
        {"{tabular}"}
      </>
    ),
  },
  {
    n: 28,
    content: (
      <>
        {"  "}
        <Cmd>\caption</Cmd>
        {"{Soil carbon (Mg C ha$^{-1}$).}"}
      </>
    ),
  },
  {
    n: 29,
    content: (
      <>
        <Cmd>\end</Cmd>
        {"{table}"}
      </>
    ),
  },
];

function TopBar() {
  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b px-4 text-xs">
      <span className="font-medium">Soil carbon survey</span>
      <span className="text-muted-foreground max-sm:hidden">
        Example project
      </span>
      <span className="ml-auto flex -space-x-1.5 [&>span]:ring-2 [&>span]:ring-(--background)">
        <Avatar initials="M" />
        <Avatar initials="J" />
        <Avatar initials="P" />
      </span>
      <span className="max-sm:hidden">
        <FauxButton>Share</FauxButton>
      </span>
      <FauxButton primary>Compile</FauxButton>
    </div>
  );
}

function AgentPanel() {
  return (
    <div className="bg-sidebar flex flex-col gap-3.5 border-r p-4 text-xs leading-5 max-lg:hidden">
      <div className="text-muted-foreground flex items-center gap-1.5 font-medium">
        <IconSparkles className="size-3.5" /> Agent
      </div>
      <p className="bg-background ring-foreground/8 self-end rounded-2xl px-3 py-2 whitespace-nowrap ring-1">
        Table 2 won’t compile. Can you fix it?
      </p>
      {/* Two lines in Inter, three in some fallback fonts: hold three so the
          diff card below stays put when Inter arrives. */}
      <p className="min-h-[3lh]">
        The environment name is misspelled in{" "}
        <span className="font-mono text-[11px]">results.tex</span>. I fixed it
        and compiled again.
      </p>
      <div className="bg-background ring-foreground/10 flex flex-col overflow-hidden rounded-xl ring-1">
        <div className="flex items-center gap-2 border-b px-3 py-2">
          <IconFileText className="text-muted-foreground size-3.5 shrink-0" />
          <span className="font-mono text-[11px]">results.tex</span>
          <span className="text-muted-foreground ml-auto flex items-center gap-1">
            <IconArrowBackUp className="size-3.5" /> Revert
          </span>
        </div>
        <div className="flex flex-col py-1.5 font-mono text-[11px] leading-5">
          <span className="text-muted-foreground px-3 line-through decoration-current/50">
            − \begin{"{tabel}"}
          </span>
          <span className="bg-foreground/[0.04] px-3">+ \begin{"{table}"}</span>
        </div>
      </div>
      <div className="grid">
        <Before className="text-muted-foreground [grid-area:1/1]">
          Compiling…
        </Before>
        <After className="flex items-center gap-1.5 [grid-area:1/1]">
          <IconCheck className="size-3.5" /> Compiled, 6 pages
        </After>
      </div>
    </div>
  );
}

function PdfPane() {
  return (
    <div className="flex justify-center border-l bg-(--pdf-surround) px-5 pt-5 max-md:hidden">
      <div className="flex w-full max-w-80 flex-col gap-3 bg-(--pdf-original-background) px-7 pt-8 pb-10 font-serif text-[10.5px] leading-[1.55] text-(--pdf-original-foreground) shadow-sm">
        <p className="text-[12.5px] font-semibold">2&ensp;Results</p>
        <p>
          <span className="bg-(--pdf-mark)">
            Soil organic carbon rose at all four grazed sites between 2019 and
            2024 (Table 2).
          </span>{" "}
          Gains were largest on the fen site, where the water table stayed high
          through each summer.
        </p>
        <After block className="mt-1 flex flex-col items-center gap-1.5">
          <span>Table 2: Soil carbon (Mg C ha⁻¹).</span>
          <table className="w-4/5 border-y border-current tabular-nums">
            <thead>
              <tr className="border-b border-current/60">
                <th className="py-0.5 text-left font-normal">Site</th>
                <th className="text-right font-normal">2019</th>
                <th className="text-right font-normal">2024</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["North", "41.2", "44.8"],
                ["Ridge", "37.9", "40.3"],
                ["Fen", "52.6", "55.1"],
              ].map(([site, before, after]) => (
                <tr key={site}>
                  <td className="py-px">{site}</td>
                  <td className="text-right">{before}</td>
                  <td className="text-right">{after}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </After>
        <p>
          Grazed and ungrazed plots differed most in the upper 10 cm, which we
          discuss in Section 3.
        </p>
      </div>
    </div>
  );
}

export function EditorScene() {
  return (
    <Stage
      className="h-[30rem] sm:h-[38rem] lg:h-[42rem]"
      label="Example Texfolia project: an AI agent fixes a misspelled table environment in results.tex while two coauthors edit, and the compiled PDF shows the table."
    >
      <Panel className="h-full">
        <TopBar />
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-[minmax(0,1fr)_19rem] lg:grid-cols-[17rem_minmax(0,1fr)_21rem]">
          <AgentPanel />
          <div className="flex min-h-0 min-w-0 flex-col overflow-hidden">
            <Tabs names={["results.tex", "main.tex", "refs.bib"]} />
            <Code lines={lines} />
          </div>
          <PdfPane />
        </div>
        <div className="text-muted-foreground flex h-8 shrink-0 items-center gap-4 border-t px-4 text-[11px]">
          <span className="flex items-center gap-1.5">
            <IconGitBranch className="size-3.5" /> main
          </span>
          <span className="max-sm:hidden">Synced with GitHub</span>
          <span className="ml-auto">pdfLaTeX</span>
          <span className="max-sm:hidden">Ln 15, Col 49</span>
        </div>
      </Panel>
    </Stage>
  );
}
