import { IconArrowRight } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";

import phoneAvif from "#/assets/hero/landscape-mobile-640.avif?url&inline";
import { linkButton } from "#/lib/link-button";

import { heroFallback, heroSources } from "./hero-art";

function HeroLandscape() {
  return (
    <picture
      aria-hidden="true"
      className="home-landscape pointer-events-none absolute inset-x-0 bottom-0"
    >
      <source media="(width < 32rem)" type="image/avif" srcSet={phoneAvif} />
      {heroSources.map(({ media, type, srcSet }) => (
        <source
          key={`${media}-${type}`}
          media={media}
          type={type}
          srcSet={srcSet}
          sizes="100vw"
        />
      ))}
      <img
        className="home-landscape-image"
        alt=""
        src={heroFallback}
        width={2560}
        height={1440}
        fetchPriority="high"
      />
    </picture>
  );
}

export function Hero() {
  return (
    <section
      aria-labelledby="hero-heading"
      className="home-hero bg-background relative isolate -mt-(--site-header-height) grid justify-items-center overflow-hidden px-5 text-center sm:px-8"
    >
      <HeroLandscape />
      <div
        className="home-hero-scrim pointer-events-none absolute inset-0"
        aria-hidden="true"
      />
      <div className="relative flex flex-col items-center gap-5 sm:gap-6">
        <h1
          id="hero-heading"
          className="font-serif text-[clamp(2.75rem,7.8vw,5.5rem)] leading-[1.03] font-normal tracking-[-0.04em]"
        >
          Write LaTeX
          <br />
          together.
        </h1>
        <p className="max-w-[36rem] text-base leading-7 text-balance sm:text-lg">
          The collaborative LaTeX workspace with an AI agent and Git.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
          <Link to="/login" className={linkButton()}>
            Start writing{" "}
            <IconArrowRight aria-hidden="true" data-icon="inline-end" />
          </Link>
          <Link
            to="/pricing"
            className="rounded-sm px-1 py-2 text-sm font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
          >
            View pricing
          </Link>
        </div>
      </div>
    </section>
  );
}
