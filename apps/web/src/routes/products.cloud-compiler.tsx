import { createFileRoute } from "@tanstack/react-router";

import { CopyableCode } from "#/components/content-page";
import { cloudCompilationGuide, docsUrl } from "#/components/marketing-links";
import { WorkflowPage } from "#/components/workflow-page";
import { pageHead } from "#/lib/head";
import { linkButton } from "#/lib/link-button";

const description =
  "Build an existing LaTeX project on Texfolia’s hosted TeX Live compiler from your terminal, editor, or CI. Use one API key across your build tasks.";

const steps = [
  {
    title: "Keep your project where it is",
    description:
      "Run the CLI from the directory you already work in. The build uses your main document and its project files, including figures and bibliographies.",
  },
  {
    title: "Use one compile key",
    description:
      "Store the key in your environment or CI secrets. Run the CLI from a terminal, editor task, or CI job, or call the API from your own build tool.",
  },
  {
    title: "Get a PDF or the build log",
    description:
      "A successful build writes the PDF to your chosen path. A failed build prints the compiler log and exits with a failing status.",
  },
];

function CloudCompilerPage() {
  return (
    <WorkflowPage
      label="Cloud Compiler API"
      title="Build LaTeX from your editor or CI"
      description={description}
      actions={
        <>
          <a href={cloudCompilationGuide} className={linkButton()}>
            Read the setup guide
          </a>
          <a
            href={`${docsUrl}developers/compile-api/`}
            className={linkButton({ variant: "outline" })}
          >
            View the API reference
          </a>
        </>
      }
      workflow="From source to PDF"
      steps={steps}
    >
      <section
        aria-labelledby="compile-command-heading"
        className="flex max-w-2xl min-w-0 flex-col gap-3 border-t pt-5"
      >
        <h2
          id="compile-command-heading"
          className="text-xl font-medium tracking-tight"
        >
          The build command
        </h2>
        <CopyableCode
          code="texfolia compile main.tex --output out/main.pdf"
          label="LaTeX build command"
          wrap
        />
      </section>
    </WorkflowPage>
  );
}

export const Route = createFileRoute("/products/cloud-compiler")({
  head: () =>
    pageHead({ title: "LaTeX Cloud Compiler API | Texfolia", description }),
  component: CloudCompilerPage,
});
