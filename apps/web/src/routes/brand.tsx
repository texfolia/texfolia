import { createFileRoute, Link } from "@tanstack/react-router";

import {
  ContentPage,
  ContentSection,
  textLink,
} from "#/components/content-page";
import { pageHead } from "#/lib/head";

// The site palette's light-mode values, from packages/ui/src/styles/globals.css.
// Hex is the sRGB conversion of each oklch token.
const colors = [
  {
    name: "Ink",
    hex: "#0A0A0A",
    oklch: "oklch(0.145 0 0)",
    role: "Text, and the background in dark mode.",
  },
  {
    name: "Paper",
    hex: "#FFFFFF",
    oklch: "oklch(1 0 0)",
    role: "Background, and text in dark mode.",
  },
  {
    name: "Gray",
    hex: "#737373",
    oklch: "oklch(0.556 0 0)",
    role: "Secondary text.",
  },
  {
    name: "Hairline",
    hex: "#E5E5E5",
    oklch: "oklch(0.922 0 0)",
    role: "Borders and dividers.",
  },
  {
    name: "Indigo",
    hex: "#432DD7",
    oklch: "oklch(0.457 0.24 277.023)",
    role: "The accent, on light backgrounds.",
  },
  {
    name: "Indigo, dark mode",
    hex: "#7C86FF",
    oklch: "oklch(0.673 0.182 276.935)",
    role: "The accent, on dark backgrounds.",
  },
];

const rules = {
  do: [
    "Write the name in the same typeface, size, and weight as the text around it.",
    "Link to texfolia.com the first time you mention Texfolia online.",
    "Say how your project relates to Texfolia, such as “works with Texfolia” or “built on Texfolia’s source code”.",
  ],
  dont: [
    "Use the Texfolia name in the name of your own product, company, domain, or fork.",
    "Suggest that Texfolia sponsors, endorses, or is affiliated with your project when it doesn’t.",
    "Draw your own Texfolia logo or turn the site’s wordmark into an image.",
    "Change the colors above or add gradients when you represent Texfolia.",
  ],
};

function Brand() {
  return (
    <ContentPage
      title="Brand guidelines"
      lead="How to write the Texfolia name, the colors and type the brand uses, and the rules for referring to Texfolia in your own work."
    >
      <ContentSection id="name" title="Name">
        <p className="max-w-prose">
          Texfolia is one word with a capital T. Don’t write it as TexFolia,
          TeXfolia, or Tex Folia.
        </p>
      </ContentSection>

      <ContentSection id="logo" title="Logo">
        <p className="max-w-prose">
          Texfolia doesn’t have a logo yet. A designed logo, with files to
          download, will be posted on this page when it’s ready. Until then,
          write the name as plain text.
        </p>
      </ContentSection>

      <ContentSection
        id="colors"
        title="Colors"
        description="Mostly black and white, with one accent."
      >
        <p className="max-w-prose">
          Use Indigo rarely: for a single word, a link, or a thin line. Don’t
          use it to fill large areas. On dark backgrounds, use the dark-mode
          Indigo. Indigo on Paper has a contrast ratio of 8.1:1, and dark-mode
          Indigo on Ink has 6.3:1.
        </p>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 xl:grid-cols-3">
          {colors.map((color) => (
            <li key={color.name} className="flex flex-col gap-3">
              <div
                aria-hidden="true"
                className="h-16 rounded-lg border sm:h-24"
                style={{ backgroundColor: color.hex }}
              />
              <div className="flex flex-col gap-1 text-sm leading-6">
                <p className="font-medium">{color.name}</p>
                <p className="text-muted-foreground">{color.role}</p>
                <dl className="text-muted-foreground grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 font-mono text-xs leading-5">
                  <dt>Hex</dt>
                  <dd className="text-foreground select-all">{color.hex}</dd>
                  <dt>OKLCH</dt>
                  <dd className="text-foreground break-words select-all">
                    {color.oklch}
                  </dd>
                </dl>
              </div>
            </li>
          ))}
        </ul>
      </ContentSection>

      <ContentSection id="typography" title="Typography">
        <p className="max-w-prose">
          Texfolia uses{" "}
          <a href="https://rsms.me/inter/" className={textLink}>
            Inter
          </a>
          , by Rasmus Andersson, for headings and text. It’s free under the SIL
          Open Font License. Set headings in Medium (500) with slightly tight
          letter spacing, and text in Regular (400). Code uses the system’s
          monospace font.
        </p>
        <div className="flex flex-col gap-6 rounded-lg border p-6 sm:p-8">
          <p
            aria-hidden="true"
            className="text-[clamp(2rem,5vw,3rem)] leading-[1.05] font-medium tracking-[-0.03em] text-balance"
          >
            The LaTeX workspace for teams and agents
          </p>
          <p aria-hidden="true" className="text-muted-foreground max-w-prose">
            Write with coauthors in real time, hand routine fixes to an AI
            agent, and review every edit it makes.
          </p>
          <dl className="text-muted-foreground grid gap-x-8 gap-y-1 border-t pt-4 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
            <dt className="text-foreground font-medium">Heading</dt>
            <dd>Inter Medium, letter spacing −3%</dd>
            <dt className="text-foreground font-medium">Text</dt>
            <dd>Inter Regular, Gray for secondary text</dd>
          </dl>
        </div>
      </ContentSection>

      <ContentSection id="usage" title="Usage">
        <div className="grid gap-8 sm:grid-cols-2">
          <div className="flex flex-col gap-3">
            <h3 className="font-medium">Do</h3>
            <ul className="text-muted-foreground flex list-disc flex-col gap-2 ps-5 text-pretty">
              {rules.do.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col gap-3">
            <h3 className="font-medium">Don’t</h3>
            <ul className="text-muted-foreground flex list-disc flex-col gap-2 ps-5 text-pretty">
              {rules.dont.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </div>
        </div>
      </ContentSection>

      <ContentSection id="license" title="Name and license">
        <p className="max-w-prose">
          Texfolia’s source code is under the{" "}
          <a
            href="https://github.com/texfolia/texfolia/blob/main/LICENSE"
            className={textLink}
          >
            MIT License
          </a>
          . The license covers the code, not the Texfolia name or logos. Use the
          name to refer to Texfolia, not to name your own product, service, or
          fork. See{" "}
          <Link to="/open-source" className={textLink}>
            Open source
          </Link>{" "}
          for what the code includes.
        </p>
      </ContentSection>
    </ContentPage>
  );
}

export const Route = createFileRoute("/brand")({
  head: () =>
    pageHead({
      title: "Brand guidelines | Texfolia",
      description:
        "How to write the Texfolia name, the colors and typeface the brand uses, and the rules for referring to Texfolia.",
    }),
  component: Brand,
});
