import { IconArrowRight } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";

import { linkButton } from "#/lib/link-button";

import { EditorScene } from "./editor-scene";

export function Hero() {
  return (
    <section
      aria-labelledby="hero-heading"
      className="mx-auto flex w-full max-w-7xl flex-col gap-14 px-5 pt-16 pb-6 sm:gap-20 sm:px-8 sm:pt-28 lg:pt-36"
    >
      <div className="flex flex-col items-start gap-6 sm:gap-7">
        <h1
          id="hero-heading"
          className="max-w-[13em] text-[clamp(2.5rem,6vw,4.5rem)] leading-[1.02] font-medium tracking-[-0.032em] text-balance"
        >
          The LaTeX workspace for teams and agents
        </h1>
        <p className="text-muted-foreground max-w-[36rem] text-lg leading-7 text-pretty">
          Write with coauthors in real time. Ask the built-in agent to fix LaTeX
          errors, check builds, and revise passages. Review its edits as diffs.
        </p>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-1">
          <Link to="/login" className={linkButton()}>
            Start for free
          </Link>
          <Link
            to="/pricing"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 rounded-sm text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
          >
            View pricing
            <IconArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </div>
      <EditorScene />
    </section>
  );
}
