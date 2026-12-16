import { useHead } from "@solidjs/web";

import {
  AgentSection,
  ClosingCta,
  CollaborationSection,
  CompilerSection,
  DeveloperSection,
  ThesisStrip,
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
      props: { children: "Texfolia | A new era of scientific writing" },
    },
    {
      tag: "meta",
      props: {
        name: "description",
        content:
          "Texfolia brings researchers, coauthors, and autonomous agents into one living LaTeX workspace.",
      },
    },
  ]);

  return (
    <SiteLayout>
      <main id="main">
        <div class={marketing.hero}>
          <div class={marketing.heroAtmosphere} aria-hidden="true" />
          <div class={marketing.heroGridBackdrop} aria-hidden="true" />

          <Container class="relative z-10">
            <header class="max-w-4xl">
              <p class={marketing.heroEyebrow}>
                <span class={marketing.heroEyebrowDot} aria-hidden="true" />
                <span>Agentic LaTeX workspace</span>
              </p>
              <h1 class={marketing.heroTitle}>
                A new era of scientific writing.
              </h1>
              <p class={marketing.heroSubtitle}>
                Texfolia brings researchers, coauthors, and autonomous agents
                into one living workspace. Think clearly, write together, and
                move from rough proof to published paper without friction.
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
                  Open Texfolia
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
                  Pricing
                </Button>
              </div>
            </header>

            <div class="mt-16 sm:mt-20">
              <WorkspaceShowcase />
            </div>

            <ThesisStrip />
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
