import { ArrowRight, ArrowUpRight } from "@lucide/solid";
import { useHead } from "@solidjs/web";

import { EditorDemo } from "~/components/site/editor-demo";
import { SiteLayout } from "~/components/site/site-layout";
import { Button } from "~/components/ui/button";

import marketing from "~/styles/marketing.module.css";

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
      <main id="main" class={marketing.width}>
        <header id="editor" class={marketing.intro}>
          <div>
            <h1>Write LaTeX with your team.</h1>
            <p>
              Edit the same paper in real time. Ask the AI agent for a revision,
              then review the source and PDF side by side.
            </p>
          </div>
          <div class="flex flex-wrap items-center justify-center gap-3">
            <Button
              size="lg"
              class="h-11 gap-2 px-5"
              render={(props) => (
                <a {...props} href="/projects">
                  {props.children}
                </a>
              )}
            >
              Start writing
              <ArrowRight class="size-4" strokeWidth={1.8} aria-hidden="true" />
            </Button>
            <Button
              size="lg"
              variant="outline"
              class="h-11 px-5"
              render={(props) => (
                <a {...props} href="/pricing">
                  {props.children}
                </a>
              )}
            >
              View pricing
            </Button>
          </div>
        </header>

        <EditorDemo />

        <section id="language-tools" class={marketing.feature}>
          <div>
            <h2>Catch errors as you write.</h2>
            <p>
              Find the missing brace before you compile. Texfolia’s LaTeX linter
              and formatter also run in Zed, VS Code, and CI.
            </p>
            <div class="flex flex-wrap gap-x-6 gap-y-3">
              <a
                href="https://docs.texfolia.com/developers/lsp/"
                class={marketing.textLink}
              >
                Language server <ArrowUpRight aria-hidden="true" />
              </a>
              <a
                href="https://docs.texfolia.com/developers/packages/cli/"
                class={marketing.textLink}
              >
                CLI reference <ArrowUpRight aria-hidden="true" />
              </a>
            </div>
          </div>
          <div class={marketing.example} translate="no">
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
        <section id="compile-api" class={marketing.feature}>
          <div>
            <h2>Build a PDF on every push.</h2>
            <p>
              Send your project to the compile API from your build script. Get a
              PDF when it succeeds and the compiler log when it fails.
            </p>
            <a
              href="https://docs.texfolia.com/developers/compile-api/"
              class={marketing.textLink}
            >
              API reference <ArrowUpRight aria-hidden="true" />
            </a>
          </div>
          <div class={marketing.example} translate="no">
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
