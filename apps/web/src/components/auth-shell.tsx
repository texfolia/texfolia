import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Header } from "./header";

/** The centered page around the sign-in and sign-up forms. */
export function AuthShell({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="bg-background text-foreground flex min-h-svh flex-col [--site-header-height:5.5rem] sm:[--site-header-height:4.5rem]">
      <Header authPage />
      <main
        id="main-content"
        className="flex flex-1 flex-col items-center justify-center px-4 py-12 sm:px-6 [&_#auth-form]:scroll-mt-[calc(var(--site-header-height)+1rem)]"
      >
        <div className="flex w-full max-w-sm flex-col gap-6">
          <div className="flex flex-col gap-2 text-center">
            <h1 className="font-heading text-xl font-medium tracking-tight">
              {title}
            </h1>
            {description && (
              <p className="text-muted-foreground text-sm break-words">
                {description}
              </p>
            )}
          </div>
          {children}
          {footer && (
            <p className="text-muted-foreground [&_a]:text-foreground text-center text-sm [&_a]:underline [&_a]:underline-offset-4">
              {footer}
            </p>
          )}
        </div>
        <nav
          aria-label="Legal information"
          className="text-muted-foreground [&_a]:hover:text-foreground mt-8 max-w-xs text-center text-xs leading-relaxed [&_a]:underline [&_a]:underline-offset-4 [&_a]:focus-visible:outline-2 [&_a]:focus-visible:outline-offset-4"
        >
          <p>
            Read our <Link to="/privacy">Privacy Policy</Link> and{" "}
            <Link to="/terms">Terms of Service</Link>.
          </p>
        </nav>
      </main>
    </div>
  );
}

/** Messages announced above a form: an error and a status. */
export function AuthMessages({
  error,
  status,
}: {
  error: string | null;
  status?: string;
}) {
  return (
    <>
      <div
        id="auth-error"
        role="alert"
        aria-atomic="true"
        className="text-destructive text-center text-sm empty:sr-only"
      >
        {error}
      </div>
      <p
        role="status"
        aria-atomic="true"
        className="text-muted-foreground text-center text-sm empty:sr-only"
      >
        {status}
      </p>
    </>
  );
}
