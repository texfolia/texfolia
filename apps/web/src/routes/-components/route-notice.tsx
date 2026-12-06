import { Link } from "@tanstack/react-router";
import { Button, buttonVariants } from "@texfolia/ui/components/button";

import { Footer } from "#/components/footer";
import { Header } from "#/components/header";

export type RouteNoticeProps = {
  title: string;
  description: string;
  retry?: () => void;
};

export function RouteNotice({ title, description, retry }: RouteNoticeProps) {
  return (
    <div className="flex min-h-svh flex-col">
      <Header />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-6 py-20"
      >
        <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
          {title}
        </h1>
        <p className="text-muted-foreground mt-6 max-w-lg leading-7">
          {description}
        </p>
        <div className="mt-8 flex gap-3">
          {retry && <Button onClick={retry}>Try again</Button>}
          <Link
            to="/projects"
            className={buttonVariants({ variant: "outline" })}
          >
            Back to projects
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
