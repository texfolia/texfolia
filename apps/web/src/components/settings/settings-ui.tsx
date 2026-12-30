import { FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import { cn } from "cn";
import type { ReactNode } from "react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "#components/ui/card.tsx";
import { Field } from "#components/ui/field.tsx";

/**
 * What a page is for, or what went wrong on it. They share one place, as large
 * as the longer of them, so an error does not push the page down.
 */
function PageDescription({
  error,
  className,
  children,
}: {
  error?: ReactNode;
  className: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("grid *:col-start-1 *:row-start-1", className)}>
      <p className={error ? "invisible" : "text-muted-foreground"}>
        {children}
      </p>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** A page of forms and lists, under its title. */
export function SettingsPage({
  title,
  description,
  breadcrumb,
  error,
  actions,
  children,
}: {
  title: string;
  description: ReactNode;
  breadcrumb?: ReactNode;
  error?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          {breadcrumb}
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          <PageDescription error={error} className="text-[0.8125rem]">
            {description}
          </PageDescription>
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        )}
      </header>
      {children}
    </div>
  );
}

/** A titled part of a settings page. `flush` lets rows reach its edges. */
export function SettingsSection({
  title,
  description,
  flush,
  children,
}: {
  title: string;
  description?: string;
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className={cn(flush && "px-0 pb-2")}>{children}</CardContent>
    </Card>
  );
}

/** A row of a flush section: what it is about, and what to do with it. */
export function SettingsItem({
  title,
  detail,
  children,
}: {
  title: ReactNode;
  detail: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-muted-foreground text-xs">{detail}</span>
      </div>
      {children}
    </div>
  );
}

/** A page of preferences that save as they change, one to a row. */
export function PreferencesPage({
  title,
  error,
  children,
}: {
  title: string;
  error?: string | false;
  children: ReactNode;
}) {
  return (
    <div className="@container mx-auto w-full max-w-[52rem] text-sm">
      <div className="mb-6 flex flex-wrap items-baseline gap-x-4 pe-8">
        <h1 className="text-2xl font-medium tracking-tight">{title}</h1>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

export function PreferenceRows({ children }: { children: ReactNode }) {
  return <div className="grid divide-y border-t">{children}</div>;
}

export function PreferenceRow({
  label,
  description,
  children,
}: {
  label: string;
  /** Only for what the label does not say. */
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="py-3">
      <Field className="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6">
        <FieldLabel className="font-medium @lg:col-start-1 @lg:row-start-1">
          {label}
        </FieldLabel>
        {description && (
          <FieldDescription className="text-muted-foreground @lg:col-start-1 @lg:row-start-2">
            {description}
          </FieldDescription>
        )}
        <div
          className={cn(
            "relative mt-2 flex min-h-8 min-w-0 items-center @lg:col-start-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end",
            description && "@lg:row-span-2",
          )}
        >
          {children}
        </div>
      </Field>
    </div>
  );
}

/** A few links to choose what a page shows. Mark one with `data-current`. */
export function ScopeLinks({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <nav
      aria-label={label}
      className="bg-muted inline-flex items-center gap-0.5 rounded-lg p-0.5"
    >
      {children}
    </nav>
  );
}

export const scopeLinkClass =
  "text-muted-foreground hover:text-foreground data-current:bg-background data-current:text-foreground rounded-md px-2.5 py-1 text-xs font-medium transition-colors data-current:shadow-sm";
