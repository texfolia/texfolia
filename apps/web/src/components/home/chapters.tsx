import { IconArrowRight } from "@tabler/icons-react";
import type { ComponentType } from "react";

import {
  AgentScene,
  CollaborationScene,
  OrganizationScene,
} from "./chapter-scenes";

const chapters: {
  id: string;
  title: [string, string];
  description: string;
  link?: { href: string; label: string };
  Scene: ComponentType;
  details: { title: string; description: string }[];
}[] = [
  {
    id: "write",
    title: ["Write together,", "in the same file"],
    description:
      "Coauthors edit the live project at the same time, talk through changes in comments on the source, and each pick the editor that suits them.",
    Scene: CollaborationScene,
    details: [
      {
        title: "Live cursors",
        description: "See who is editing and where.",
      },
      {
        title: "Comments on the source",
        description: "Discuss a line without leaving the file.",
      },
      {
        title: "Source or visual",
        description: "Raw LaTeX or a visual editor, on the same document.",
      },
    ],
  },
  {
    id: "agents",
    title: ["Agents that", "show their work"],
    description:
      "Ask the built-in agent to trace a compile error from the build log to the source, edit the file, and compile again to check the fix. Agents you already use can connect through MCP.",
    link: {
      href: "https://docs.texfolia.com/mcp/",
      label: "Read the MCP guide",
    },
    Scene: AgentScene,
    details: [
      {
        title: "Every edit is a diff",
        description: "Read exactly what changed in each file.",
      },
      {
        title: "Revert from the chat",
        description: "Undo an agent’s file edit in one step.",
      },
      {
        title: "Bring your own agent",
        description: "Any MCP client can read, edit, and compile.",
      },
    ],
  },
  {
    id: "teams",
    title: ["Built for", "organizations"],
    description:
      "Projects belong to your organization, the source lives in your own Git repository, and every compile runs on TeX Live.",
    Scene: OrganizationScene,
    details: [
      {
        title: "Access by team",
        description: "A default for everyone, more for a team or reviewer.",
      },
      {
        title: "GitHub and GitLab.com",
        description: "Commit, push, and pull without leaving the editor.",
      },
      {
        title: "Full TeX Live",
        description: "pdfLaTeX, XeLaTeX, or LuaLaTeX, with SyncTeX.",
      },
    ],
  },
];

export function Chapters() {
  return (
    <>
      {chapters.map(({ id, title, description, link, Scene, details }) => (
        <section
          key={id}
          aria-labelledby={id}
          className="border-t py-20 sm:py-28 lg:py-32"
        >
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-12 px-5 sm:gap-16 sm:px-8">
            <div className="grid gap-x-16 gap-y-5 lg:grid-cols-2">
              <h2
                id={id}
                className="scroll-mt-[calc(var(--site-header-height)+1rem)] text-[clamp(2rem,4vw,3rem)] leading-[1.05] font-medium tracking-[-0.028em]"
              >
                {title[0]}
                <br />
                <span className="text-muted-foreground">{title[1]}</span>
              </h2>
              <div className="flex max-w-[30rem] flex-col items-start gap-4 lg:pt-2">
                <p className="text-base leading-7 text-pretty sm:text-lg sm:leading-7">
                  {description}
                </p>
                {link && (
                  <a
                    href={link.href}
                    className="hover:text-foreground text-muted-foreground inline-flex items-center gap-1.5 rounded-sm text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
                  >
                    {link.label}
                    <IconArrowRight aria-hidden="true" className="size-4" />
                  </a>
                )}
              </div>
            </div>
            <Scene />
            <dl className="grid gap-y-6 sm:grid-cols-3 sm:divide-x">
              {details.map((detail) => (
                <div
                  key={detail.title}
                  className="flex flex-col gap-1 sm:px-6 sm:first:pl-0"
                >
                  <dt className="text-sm font-medium">{detail.title}</dt>
                  <dd className="text-muted-foreground text-sm leading-6">
                    {detail.description}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      ))}
    </>
  );
}
