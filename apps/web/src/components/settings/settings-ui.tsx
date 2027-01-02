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
  description?: ReactNode;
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
          {(description || error) && (
            <PageDescription error={error} className="text-[0.8125rem]">
              {description}
            </PageDescription>
          )}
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

/** A titled part of a settings page without a card, as rows between rules. */
export function SettingsRows({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-3 text-base font-medium">{title}</h2>
      <div className="divide-y border-y">{children}</div>
    </section>
  );
}

/** What a row is about, and on the right what it is or what to do with it. */
export function SettingsRow({
  title,
  detail,
  children,
}: {
  title: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-15 flex-wrap items-center justify-between gap-x-6 gap-y-3 py-3 text-sm">
      <div className="flex min-w-0 flex-1 basis-36 flex-col gap-0.5">
        <span className="font-medium">{title}</span>
        {detail && <span className="text-muted-foreground">{detail}</span>}
      </div>
      {children && (
        <div className="flex shrink-0 items-center gap-3">{children}</div>
      )}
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
