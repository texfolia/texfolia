import { Link } from "@tanstack/react-router";

import { Button } from "#components/ui/button.tsx";
import { RequestError } from "#lib/request-error.ts";

import { PlainHeader } from "./plain-header.tsx";
import { Footer } from "./site-footer.tsx";

export function ErrorPage({ error }: { error: unknown }) {
  return error instanceof RequestError ? (
    <StatusPage status={error.status} message={error.message} />
  ) : (
    <StatusPage status={500} message="Something went wrong" />
  );
}

export function NotFoundPage() {
  return <StatusPage status={404} message="Not found" />;
}

function StatusPage({ status, message }: { status: number; message: string }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <PlainHeader />
      <main
        id="main"
        className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-16 text-center"
      >
        <title>{`${status} | Texfolia`}</title>
        <p className="text-muted-foreground font-mono text-sm">{status}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{message}</h1>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
          <Button render={<Link to="/" />} size="sm">
            Back home
          </Button>
          <Button
            render={<a href="https://docs.texfolia.com/" />}
            variant="outline"
            size="sm"
          >
            Documentation
          </Button>
        </div>
      </main>
      <Footer />
    </div>
  );
}
