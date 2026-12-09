import {
  IconArrowBackUp,
  IconCheck,
  IconChevronDown,
  IconCloudUpload,
  IconFileText,
  IconGitBranch,
  IconGitCommit,
  IconLink,
  IconMessage,
  IconPlugConnected,
  IconSparkles,
  IconUsersGroup,
} from "@tabler/icons-react";
import type { ReactNode } from "react";

import {
  Avatar,
  Cmd,
  Code,
  Cursor,
  FauxButton,
  Muted,
  Panel,
  PanelHeader,
  Stage,
  Tabs,
} from "./scene-kit";

const stageClass = "h-[24rem] sm:h-[29rem]";

export function CollaborationScene() {
  return (
    <Stage
      className={stageClass}
      label="Example project: two coauthors edit introduction.tex at the same time while discussing a citation in a comment thread."
    >
      <Panel className="absolute inset-y-0 left-0 w-full md:w-[78%]">
        <div className="flex h-11 shrink-0 items-center gap-3 border-b px-4 text-xs">
          <span className="font-medium">Soil carbon survey</span>
          <span className="bg-muted ml-auto flex rounded-xl p-0.5">
            <span className="bg-background rounded-[10px] px-2.5 py-1 font-medium shadow-sm">
              Source
            </span>
            <span className="text-muted-foreground px-2.5 py-1">Visual</span>
          </span>
        </div>
        <Tabs names={["introduction.tex", "methods.tex", "refs.bib"]} />
        <Code
          lines={[
            {
              n: 1,
              content: (
                <>
                  <Cmd>\section</Cmd>
                  {"{Introduction}"}
                </>
              ),
            },
            { n: 2, content: "" },
            {
              n: 3,
              content: "Grasslands hold about a third of the carbon stored",
            },
            {
              n: 4,
              content: (
                <>
                  in terrestrial soils.
                  <Cursor name="Maya" solid />
                </>
              ),
            },
            { n: 5, content: "" },
            {
              n: 6,
              mark: "comment",
              content: "Grazing pressure has been linked to both gains and",
            },
            {
              n: 7,
              mark: "comment",
              content: (
                <>
                  losses <Cmd>\cite</Cmd>
                  {"{okafor2019}"}, so we ask
                </>
              ),
            },
            {
              n: 8,
              content: (
                <>
                  which management keeps it there.
                  <Cursor name="Jon" />
                </>
              ),
            },
            { n: 9, content: "" },
            {
              n: 10,
              content: (
                <>
                  <Cmd>\subsection</Cmd>
                  {"{Study sites}"}
                </>
              ),
            },
            { n: 11, content: "We sampled four sites across two valleys," },
            {
              n: 12,
              content: (
                <>
                  shown in Figure~<Cmd>\ref</Cmd>
                  {"{fig:map}"}.
                </>
              ),
            },
          ]}
        />
      </Panel>
      <Panel
        raised
        className="absolute top-16 right-0 w-[19rem] max-md:hidden lg:w-[21rem]"
      >
        <PanelHeader icon={<IconMessage />} title="Comments" aside="Line 6" />
        <div className="flex flex-col gap-4 p-4 text-xs leading-5">
          <Comment initials="MA" name="Maya" when="9 min">
            Can we cite the 2019 field survey for this?
          </Comment>
          <Comment initials="JO" name="Jon" when="2 min">
            Added <span className="font-mono text-[11px]">okafor2019</span>.
            Does the wording still work?
          </Comment>
          <div className="text-muted-foreground ring-foreground/12 rounded-xl px-3 py-2 ring-1">
            Reply…
          </div>
        </div>
      </Panel>
    </Stage>
  );
}

function Comment({
  initials,
  name,
  when,
  children,
}: {
  initials: string;
  name: string;
  when: string;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-2.5">
      <Avatar initials={initials} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span>
          <span className="font-medium">{name}</span>{" "}
          <span className="text-muted-foreground">{when}</span>
        </span>
        <p>{children}</p>
      </div>
    </div>
  );
}

export function AgentScene() {
  return (
    <Stage
      className={stageClass}
      label="Example project: the built-in agent rewrites a sentence in discussion.tex and shows the diff with a revert control, while an outside agent works on the same project through MCP tool calls."
    >
      <Panel className="absolute inset-y-0 left-0 w-full md:w-[74%]">
        <PanelHeader
          icon={<IconSparkles />}
          title="Agent"
          aside="discussion.tex"
        />
        <div className="flex flex-col gap-4 p-5 text-xs leading-5 sm:text-[13px] sm:leading-6">
          <p className="bg-muted max-w-[26rem] self-end rounded-2xl px-3.5 py-2">
            The second paragraph of the discussion is hard to follow. Tighten it
            without changing the claims.
          </p>
          <p className="max-w-[34rem]">
            I split the long sentence in two and moved the grazing result to the
            front. The citations and numbers are unchanged.
          </p>
          <div className="ring-foreground/10 flex max-w-[40rem] flex-col overflow-hidden rounded-xl ring-1">
            <div className="flex items-center gap-2 border-b px-3.5 py-2.5 text-xs [&_svg]:size-3.5">
              <IconFileText className="text-muted-foreground" />
              <span className="font-mono">discussion.tex</span>
              <span className="text-muted-foreground">+2 −1</span>
              <span className="text-muted-foreground ml-auto flex items-center gap-1">
                <IconArrowBackUp /> Revert
              </span>
            </div>
            <div className="flex flex-col py-2 font-mono text-[11px] leading-6 sm:text-xs">
              <span className="text-muted-foreground px-3.5 line-through decoration-current/50">
                − Carbon gains, which were largest where grazing was rotated and
                rest periods were long, suggest…
              </span>
              <span className="bg-foreground/[0.04] px-3.5">
                + Rotational grazing with long rest periods gave the largest
                gains.
              </span>
              <span className="bg-foreground/[0.04] px-3.5">
                + This suggests that rest, not stocking rate alone, drives…
              </span>
            </div>
          </div>
          <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <IconCheck className="size-3.5" /> Compiled, no new warnings
          </span>
        </div>
      </Panel>
      <Panel
        raised
        className="absolute top-14 right-0 w-[19rem] max-md:hidden lg:w-[21rem]"
      >
        <PanelHeader
          icon={<IconPlugConnected />}
          title="Your agent, over MCP"
          aside="Connected"
        />
        <ol className="flex flex-col px-4 py-2 text-xs">
          {[
            ["list_files", "12 files"],
            ["read_file", "results.tex"],
            ["edit_file", "results.tex"],
            ["compile", "main.tex"],
            ["read_compile_logs", "Succeeded"],
          ].map(([tool, detail], index, calls) => (
            <li
              key={tool}
              className={
                index < calls.length - 1
                  ? "flex items-center gap-2 border-b py-2.5"
                  : "flex items-center gap-2 py-2.5"
              }
            >
              <span className="font-mono text-[11px]">{tool}</span>
              <span className="text-muted-foreground ml-auto">{detail}</span>
              <IconCheck className="size-3.5 shrink-0" />
            </li>
          ))}
        </ol>
      </Panel>
    </Stage>
  );
}

export function OrganizationScene() {
  return (
    <Stage
      className={stageClass}
      label="Example project: a share dialog gives the whole organization view access and the soil team edit access, beside a Git panel committing and pushing to GitHub."
    >
      <Panel className="absolute inset-y-0 left-0 w-full md:w-[62%]">
        <PanelHeader
          icon={<IconUsersGroup />}
          title="Share “Soil carbon survey”"
          aside={
            <>
              <IconLink /> Copy link
            </>
          }
        />
        <div className="flex flex-col p-5 text-xs sm:text-[13px]">
          <div className="text-muted-foreground ring-foreground/12 mb-4 rounded-xl px-3.5 py-2.5 ring-1">
            Add people or teams…
          </div>
          {[
            ["FL", "Everyone at Field Lab", "Organization", "Can view"],
            ["SG", "Soil group", "Team, 6 members", "Can edit"],
            ["PS", "Priya Shah", "Reviewer", "Can comment"],
            ["MA", "Maya Alvarez", "Owner", "Owner"],
          ].map(([initials, name, role, access]) => (
            <div
              key={name}
              className="flex items-center gap-3 border-b py-3 last:border-b-0"
            >
              <Avatar initials={initials!} />
              <span className="flex min-w-0 flex-col">
                <span className="font-medium">{name}</span>
                <span className="text-muted-foreground text-xs">{role}</span>
              </span>
              <span className="text-muted-foreground ml-auto flex items-center gap-1 text-xs">
                {access}
                {access !== "Owner" && <IconChevronDown className="size-3.5" />}
              </span>
            </div>
          ))}
        </div>
      </Panel>
      <Panel
        raised
        className="absolute top-12 right-0 w-[19rem] max-md:hidden lg:w-[23rem]"
      >
        <PanelHeader
          icon={<IconGitBranch />}
          title="main"
          aside="field-lab/soil-carbon"
        />
        <div className="flex flex-col gap-3 p-4 text-xs">
          <span className="text-muted-foreground">2 changed files</span>
          <div className="flex flex-col">
            {["results.tex", "discussion.tex"].map((file) => (
              <span
                key={file}
                className="flex items-center gap-2 border-b py-2 font-mono text-[11px]"
              >
                {file}
                <span className="text-muted-foreground ml-auto font-sans">
                  Modified
                </span>
              </span>
            ))}
          </div>
          <div className="ring-foreground/12 rounded-xl px-3 py-2 ring-1">
            Tighten the discussion
          </div>
          <div className="flex items-center gap-2">
            <FauxButton primary>
              <IconCloudUpload /> Commit and push
            </FauxButton>
            <Muted>to GitHub</Muted>
          </div>
          <div className="text-muted-foreground mt-1 flex flex-col gap-2 border-t pt-3 [&_svg]:size-3.5">
            <span className="flex items-center gap-2">
              <IconGitCommit /> Add 2024 samples
              <span className="ml-auto">Jon</span>
            </span>
            <span className="flex items-center gap-2">
              <IconGitCommit /> Fix table 2
              <span className="ml-auto">Agent</span>
            </span>
          </div>
        </div>
      </Panel>
    </Stage>
  );
}
