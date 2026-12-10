import { createFileRoute } from "@tanstack/react-router";

import { CopyableCode } from "#/components/content-page";
import { docsUrl } from "#/components/marketing-links";
import { WorkflowPage } from "#/components/workflow-page";
import { pageHead } from "#/lib/head";
import { linkButton } from "#/lib/link-button";

const description =
  "Format and lint LaTeX in your editor, in the terminal, or in CI. The open-source Texfolia CLI, language server, and libraries run locally.";

const steps = [
  {
    title: "Set the rules in your repository",
    description:
      "Use texfolia.toml to share formatting settings and lint rules with your team. The CLI and language server read the same configuration.",
  },
  {
    title: "Catch problems while you write",
    description:
      "Run the language server in your editor for live diagnostics, quick fixes, and formatting. Use the same formatter and linter from the terminal.",
  },
  {
    title: "Check every change in CI",
    description:
      "Run the formatter in check mode and the linter on pull requests. CI can flag files that need attention before they merge.",
  },
];

function ToolchainPage() {
  return (
    <WorkflowPage
      label="Toolchain"
      title="Bring LaTeX formatting and linting to your editor"
      description={description}
      actions={
        <>
          <a
            href={`${docsUrl}developers/packages/cli/`}
            className={linkButton()}
          >
            Read the CLI guide
          </a>
          <a
            href={`${docsUrl}developers/lsp/`}
            className={linkButton({ variant: "outline" })}
          >
            Set up your editor
          </a>
        </>
      }
      workflow="One configuration for your project"
      steps={steps}
    >
      <section
        aria-labelledby="toolchain-install-heading"
        className="flex max-w-2xl min-w-0 flex-col gap-3 border-t pt-5"
      >
        <h2
          id="toolchain-install-heading"
          className="text-xl font-medium tracking-tight"
        >
          Install the CLI alpha
        </h2>
        <CopyableCode
          code="npm install --save-dev texfolia@alpha"
          label="Toolchain install command"
          wrap
        />
      </section>
    </WorkflowPage>
  );
}

export const Route = createFileRoute("/products/toolchain")({
  head: () => pageHead({ title: "LaTeX Toolchain | Texfolia", description }),
  component: ToolchainPage,
});
