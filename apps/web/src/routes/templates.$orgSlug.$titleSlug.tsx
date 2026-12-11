import {
  createFileRoute,
  Link,
  notFound,
  useNavigate,
} from "@tanstack/react-router";
import { useState } from "react";

import { Page } from "#/components/page";
import { Button } from "#/components/ui/button";
import { Field, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { getSession } from "#/lib/auth/auth.functions";
import { pageHead } from "#/lib/head";
import {
  createProjectFromHostedTemplate,
  getPublishedTemplate,
} from "#/lib/templates/hosted.functions";

function HostedTemplatePage() {
  const { template, signedIn } = Route.useLoaderData();
  const { orgSlug, titleSlug } = Route.useParams();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  return (
    <Page>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-5xl scroll-mt-(--site-header-height) px-6 py-16 sm:px-8 sm:py-24"
      >
        <Link
          to="/templates"
          className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline"
        >
          ← All templates
        </Link>
        <div className="mt-8 grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
          <div className="min-w-0">
            <p className="text-muted-foreground text-sm">
              {template.organizationName}
            </p>
            <h1 className="font-heading mt-3 text-5xl font-semibold tracking-tight break-words sm:text-6xl">
              {template.title}
            </h1>
            {template.description && (
              <p className="text-muted-foreground mt-6 text-lg leading-relaxed break-words whitespace-pre-wrap">
                {template.description}
              </p>
            )}
            <div className="mt-8">
              {signedIn ? (
                <form
                  className="flex max-w-sm flex-col gap-3"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    if (pending) return;
                    const name = new FormData(event.currentTarget).get("name");
                    if (typeof name !== "string") return;
                    setPending(true);
                    setError("");
                    try {
                      const created = await createProjectFromHostedTemplate({
                        data: { orgSlug, titleSlug, name },
                      });
                      await navigate({
                        to: "/project/$projectId",
                        params: { projectId: created.id },
                      });
                    } catch (cause) {
                      setError(
                        cause instanceof Error
                          ? cause.message
                          : "The project could not be created.",
                      );
                    } finally {
                      setPending(false);
                    }
                  }}
                >
                  <Field>
                    <FieldLabel htmlFor="hosted-project-name">
                      Project name
                    </FieldLabel>
                    <Input
                      id="hosted-project-name"
                      name="name"
                      defaultValue={template.title}
                      required
                    />
                  </Field>
                  {error && (
                    <p className="text-destructive text-sm" role="alert">
                      {error}
                    </p>
                  )}
                  <Button
                    className="self-start"
                    type="submit"
                    size="lg"
                    disabled={pending}
                  >
                    {pending ? "Creating project…" : "Use this template"}
                  </Button>
                </form>
              ) : (
                <Button
                  size="lg"
                  render={
                    <Link
                      to="/login"
                      search={{
                        redirectTo: `/templates/${encodeURIComponent(orgSlug)}/${encodeURIComponent(titleSlug)}`,
                      }}
                    />
                  }
                >
                  Sign in to use this template
                </Button>
              )}
            </div>
          </div>
          <section
            className="min-w-0 border-t pt-6"
            aria-labelledby="template-files"
          >
            <h2 id="template-files" className="text-lg font-semibold">
              Template files
            </h2>
            <p className="text-muted-foreground mt-2 text-sm">
              {template.license}
            </p>
            <ul className="mt-5 flex flex-col gap-2 font-mono text-sm">
              {template.paths.map((path) => (
                <li key={path} className="break-all">
                  {path}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </Page>
  );
}

export const Route = createFileRoute("/templates/$orgSlug/$titleSlug")({
  headers: () => ({ "Cache-Control": "private, no-store" }),
  loader: async ({ params }) => {
    const [{ safeParse }, { templateAddressSchema }] = await Promise.all([
      import("valibot"),
      import("#/lib/templates/hosted"),
    ]);
    const address = safeParse(templateAddressSchema, params);
    if (!address.success) throw notFound();
    const template = await getPublishedTemplate({ data: address.output });
    if (!template) throw notFound();
    return { template, signedIn: Boolean(await getSession()) };
  },
  head: ({ loaderData }) =>
    pageHead(
      loaderData
        ? {
            title: `${loaderData.template.title} | Texfolia Templates`,
            description:
              loaderData.template.description ||
              `A LaTeX template from ${loaderData.template.organizationName}.`,
          }
        : { title: "Template not found | Texfolia", robots: "noindex" },
    ),
  component: HostedTemplatePage,
});
