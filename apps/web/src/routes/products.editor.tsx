import { createFileRoute, Link } from "@tanstack/react-router";

import { EditorScene } from "#/components/home/editor-scene";
import { docsUrl } from "#/components/marketing-links";
import { WorkflowPage } from "#/components/workflow-page";
import { pageHead } from "#/lib/head";
import { linkButton } from "#/lib/link-button";

import notoSerifCss from "@fontsource-variable/noto-serif/wght.css?url";

const description =
  "Write LaTeX in your browser, edit with coauthors in real time, and ask the built-in agent to look up citations, review drafts, or fix a failed build.";

const steps = [
  {
    title: "Open your LaTeX project",
    description:
      "Start from a template, upload your files, or import a Git repository. Edit the source and compile it to PDF in the same workspace.",
  },
  {
    title: "Edit with your coauthors",
    description:
      "See each other’s cursors as you type and leave comments on specific passages. Check equations, figures, and references in the PDF preview.",
  },
  {
    title: "Give the agent a task",
    description:
      "On Pro or in a Team project, ask the agent to find citations, review a manuscript, or fix a LaTeX error and check the next build. Inspect its edits as diffs.",
  },
];

function EditorPage() {
  return (
    <WorkflowPage
      label="Editor"
      title="Write LaTeX together in your browser"
      description={description}
      actions={
        <>
          <Link to="/login" className={linkButton()}>
            Start writing for free
          </Link>
          <a
            href={`${docsUrl}editor-workspace/`}
            className={linkButton({ variant: "outline" })}
          >
            Read the editor guide
          </a>
        </>
      }
      workflow="Inside the workspace"
      steps={steps}
    >
      <EditorScene />
    </WorkflowPage>
  );
}

export const Route = createFileRoute("/products/editor")({
  head: () => ({
    ...pageHead({ title: "LaTeX Editor | Texfolia", description }),
    links: [{ rel: "stylesheet", href: notoSerifCss }],
  }),
  component: EditorPage,
});
