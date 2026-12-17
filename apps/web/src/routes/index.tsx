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
        children: "Texfolia — Where researchers and agents write together.",
      },
    },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Write research papers with coauthors and AI agents. Review suggested edits together, compile LaTeX to PDF and sync with GitHub or GitLab.",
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
                Where researchers and agents write together.
              </h1>
              <p class={marketing.heroSubtitle}>
                Draft your paper with coauthors in real time. Ask an agent to
                revise a section or check citations, then review each change
                together.
              </p>
              <div class="mt-7 flex flex-wrap items-center gap-2">
                <Button
                  size="lg"
                  class="h-10 px-5 text-sm font-medium"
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
                  variant="secondary"
                  class="h-10 px-5 text-sm font-medium"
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
