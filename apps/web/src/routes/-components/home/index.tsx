import { Link } from "@tanstack/react-router";

import { Page } from "#/components/page";
import { linkButton } from "#/lib/link-button";

import { FeatureSections } from "./feature-sections";
import { Hero } from "./hero";
import { PlansAndQuestions } from "./plans-and-questions";

export function Home() {
  return (
    <Page overHero>
      <main
        id="main-content"
        tabIndex={-1}
        className="scroll-mt-(--site-header-height)"
      >
        <Hero />
        <FeatureSections />
        <PlansAndQuestions />
        <section
          aria-labelledby="start-heading"
          className="bg-muted/45 flex flex-col items-center gap-5 border-t px-5 py-24 text-center sm:py-32"
        >
          <h2
            id="start-heading"
            className="font-serif text-4xl font-normal tracking-tight text-balance sm:text-5xl"
          >
            Start your next paper together.
          </h2>
          <p className="text-muted-foreground max-w-md text-pretty">
            Bring the files you already have and invite your coauthors when
            you’re ready.
          </p>
          <Link to="/login" className={linkButton()}>
            Start writing
          </Link>
        </section>
      </main>
    </Page>
  );
}
