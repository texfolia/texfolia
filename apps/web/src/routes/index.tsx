import { ArrowRight, ArrowUpRight } from "@lucide/solid";
import { useHead } from "@solidjs/web";

import { SiteLayout } from "#/components/site/site-layout";

export default function Home() {
  useHead([
    {
      tag: "title",
      props: { children: "Texfolia | A shared workspace for LaTeX" },
    },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Write LaTeX with coauthors, review the PDF alongside your source, and build from the command line with Texfolia’s language tools and cloud compiler.",
      },
    },
  ]);

  return (
    <SiteLayout>
      <main id="main" class="site-width">
        <header id="editor" class="site-intro">
          <h1>
            A shared workspace
            <br /> for LaTeX.
          </h1>
          <div>
            <p>
              Edit papers with coauthors in your browser. Lint and compile LaTeX
              from your terminal.
            </p>
            <a class="site-button mt-5 md:mt-6" href="/projects">
              Open editor
              <ArrowRight class="size-4" strokeWidth={1.8} aria-hidden="true" />
            </a>
          </div>
        </header>

        <img
          class="border-border mb-14 aspect-3/2 w-full rounded-lg border object-cover sm:mb-20 sm:aspect-2/1"
          src="/editor-placeholder.svg"
          alt=""
          width="1440"
          height="720"
        />

        <section id="language-tools" class="site-feature">
          <div>
            <h2>Language tools</h2>
            <p>
              Catch a missing brace as you type. Run the same linter and
              formatter in Texfolia, VS Code, Zed, and CI.
            </p>
            <div class="flex flex-wrap gap-x-6 gap-y-3">
              <a
                href="https://docs.texfolia.com/developers/lsp/"
                class="site-text-link"
              >
                Language server <ArrowUpRight aria-hidden="true" />
              </a>
              <a
                href="https://docs.texfolia.com/developers/packages/cli/"
                class="site-text-link"
              >
                CLI reference <ArrowUpRight aria-hidden="true" />
              </a>
            </div>
          </div>
          <div class="site-example" translate="no">
            <code>
              <span
                class="text-muted-foreground select-none"
                aria-hidden="true"
              >
                ${" "}
              </span>
              texfolia lint main.tex
            </code>
            <samp>
              main.tex:3:16:{" "}
              <span class="text-destructive">error[unmatched-brace]</span>:
              Unclosed brace “{"{"}”
            </samp>
          </div>
        </section>
        <section id="compile-api" class="site-feature">
          <div>
            <h2>Compile API</h2>
            <p>
              Send your files over HTTP and get a PDF or the compiler log in the
              response. Choose pdfLaTeX, XeLaTeX, or LuaLaTeX.
            </p>
            <a
              href="https://docs.texfolia.com/developers/compile-api/"
              class="site-text-link"
            >
              API reference <ArrowUpRight aria-hidden="true" />
            </a>
          </div>
          <div class="site-example" translate="no">
            <code>
              <span class="text-info">POST</span> /api/v1/compile
            </code>
            <dl class="grid gap-1">
              <div class="flex gap-6">
                <dt>200</dt>
                <dd>application/pdf</dd>
              </div>
              <div class="flex gap-6">
                <dt>422</dt>
                <dd>text/plain</dd>
              </div>
            </dl>
          </div>
        </section>
      </main>
    </SiteLayout>
  );
}
