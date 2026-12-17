import { useHead } from "@solidjs/web";

import {
  AgentSection,
  ClosingCta,
  CollaborationSection,
  CompilerSection,
  DeveloperSection,
} from "~/components/site/landing-sections";
import { Container } from "~/components/site/section";
import { SiteLayout } from "~/components/site/site-layout";
import { WorkspaceShowcase } from "~/components/site/workspace-showcase";
import { Button } from "~/components/ui/button";

import marketing from "~/styles/marketing.module.css";

export default function Home() {
  useHead([
    {
      tag: "title",
      props: {
        children: "Texfolia — Write, review, and compile LaTeX together",
      },
    },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Write, review, and compile LaTeX papers in one collaborative workspace with real-time editing, inline reviews, AI assistance, Git sync, and cloud TeX Live builds.",
      },
    },
  ]);

  return (
    <SiteLayout>
      <main id="main">
        <div class={marketing.hero}>
          <div class={marketing.heroAtmosphere} aria-hidden="true" />

          <Container class="relative z-10">
            <header class="max-w-4xl">
              <h1 class={marketing.heroTitle}>
                Write, review, and compile LaTeX together.
              </h1>
              <p class={marketing.heroSubtitle}>
                Bring coauthors, inline reviews, AI edits, and cloud TeX Live
                builds into one fast workspace—backed by Git and an open-source
                LaTeX toolchain.
              </p>
              <div class="mt-9 flex flex-wrap items-center gap-3">
                <Button
                  size="lg"
                  class="h-11 px-6"
                  render={(props) => (
                    <a {...props} href="/projects">
                      {props.children}
                    </a>
                  )}
                >
                  Start writing
                </Button>
                <Button
                  size="lg"
                  variant="ghost"
                  class="text-muted-foreground hover:text-foreground h-11 px-5"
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

            <div class="mt-14 sm:mt-18">
              <WorkspaceShowcase />
            </div>
          </Container>
        </div>

        <AgentSection />
        <CollaborationSection />
        <DeveloperSection />
        <CompilerSection />
        <ClosingCta />
      </main>
    </SiteLayout>
  );
}
