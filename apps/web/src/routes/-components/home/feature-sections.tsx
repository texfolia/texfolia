import {
  type ComponentType,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
} from "react";

function deferIllustration(load: () => Promise<{ default: ComponentType }>) {
  return lazy(() => load().catch(() => ({ default: () => null })));
}

const features = [
  {
    id: "collaboration",
    title: "Write together.",
    description:
      "Edit the same LaTeX project in real time and leave comments on the source. Send coworkers and reviewers to the same project with edit, comment, or view access.",
    Illustration: deferIllustration(
      () => import("./illustrations/collaboration"),
    ),
  },
  {
    id: "organizations",
    title: "Built for organizations.",
    description:
      "Keep projects in your organization. Set access for everyone, grant a team its own permissions, or invite people individually. On Team, one bill covers the organization’s seats.",
    Illustration: deferIllustration(
      () => import("./illustrations/organization"),
    ),
  },
  {
    id: "git",
    title: "Your source, in your repo.",
    description:
      "Link a GitHub or GitLab.com repository to commit, push, and pull from the editor. Your Git host keeps the history. Download the project as a ZIP whenever you need a copy.",
    Illustration: deferIllustration(() => import("./illustrations/git")),
  },
  {
    id: "assistant",
    title: "An agent that shows its work.",
    description:
      "Ask the AI agent to revise a passage or fix a compile error. Review its file edits as diffs and revert supported changes from the chat. AI usage is billed separately on paid plans.",
    Illustration: deferIllustration(() => import("./illustrations/assistant")),
  },
  {
    id: "editors",
    title: "Source or visual.",
    description:
      "Edit raw LaTeX in CodeMirror or work with formatted text in the Tiptap visual editor. Both are views of the same document, so you can switch as you write.",
    Illustration: deferIllustration(() => import("./illustrations/editors")),
  },
  {
    id: "compilation",
    title: "Real TeX.",
    description:
      "Compile with TeX Live. Choose pdfLaTeX, XeLaTeX, or LuaLaTeX per project, and use SyncTeX to jump between your source and the matching spot in the PDF.",
    Illustration: deferIllustration(
      () => import("./illustrations/compilation"),
    ),
  },
];

function FeatureFigure({
  Illustration,
}: Pick<(typeof features)[number], "Illustration">) {
  const ref = useRef<HTMLDivElement>(null);
  const [visibility, setVisibility] = useState({ seen: false, visible: false });

  useEffect(() => {
    const figure = ref.current;
    if (!figure) return;
    if (!("IntersectionObserver" in window)) {
      setVisibility({ seen: true, visible: true });
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        const visible = entry.intersectionRatio >= 0.15;
        setVisibility((previous) => ({
          seen: previous.seen || visible,
          visible,
        }));
      },
      { threshold: 0.15 },
    );
    observer.observe(figure);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-playing={visibility.visible}
      className="home-figure grid h-55 w-full min-w-0 place-items-center overflow-hidden sm:h-64"
    >
      {visibility.seen && (
        <Suspense>
          <Illustration />
        </Suspense>
      )}
    </div>
  );
}

export function FeatureSections() {
  return (
    <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
      {features.map(({ id, title, description, Illustration }, index) => (
        <section
          key={id}
          aria-labelledby={id}
          className="grid min-w-0 items-center gap-7 border-t py-14 sm:gap-10 sm:py-18 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:gap-12 lg:gap-24 lg:py-22"
        >
          <div className="flex max-w-md flex-col gap-3.5 md:gap-5">
            <h2
              id={id}
              className="font-serif text-3xl font-normal tracking-tight text-balance sm:text-4xl lg:text-5xl"
            >
              {title}
            </h2>
            <p className="text-muted-foreground text-base leading-7 text-pretty">
              {description}
            </p>
          </div>
          <div className={index % 2 === 1 ? "md:order-first" : undefined}>
            <FeatureFigure Illustration={Illustration} />
          </div>
        </section>
      ))}
    </div>
  );
}
