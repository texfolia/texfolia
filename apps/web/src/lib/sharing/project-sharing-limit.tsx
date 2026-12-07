import { Link } from "@tanstack/react-router";

export function ProjectSharingLimit({ retryHref }: { retryHref?: string }) {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto flex min-h-[calc(100svh-var(--site-header-height,0px))] max-w-xl flex-col justify-center gap-4 px-6"
    >
      <h1 className="text-2xl">This project is full</h1>
      <p className="text-muted-foreground">
        Ask the project owner to free up a collaborator spot or upgrade their
        plan.
      </p>
      {retryHref && (
        <a href={retryHref} className="underline">
          Try the link again
        </a>
      )}
      <Link to="/pricing" className="underline">
        Compare plans
      </Link>
    </main>
  );
}
