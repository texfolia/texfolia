import type { RouteDefinition } from "@solidjs/router";
import { httpStatus } from "@solidjs/web";

import { Container } from "~/components/site/section";
import { SiteLayout } from "~/components/site/site-layout";
import { Button } from "~/components/ui/button";
import { paths } from "~/router";

import marketing from "~/styles/marketing.module.css";

export const route = {
  preload: () => httpStatus(404),
} satisfies RouteDefinition;

export default function NotFound() {
  return (
    <SiteLayout>
      <main id="main" class="py-24 sm:py-32">
        <Container narrow>
          <p class="text-muted-foreground font-mono text-xs">404</p>
          <h1 class={[marketing.heroTitle, "mt-3"]}>Page not found</h1>
          <p class={[marketing.heroSubtitle, "mt-4"]}>
            The page you requested does not exist or has moved.
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <Button
              size="lg"
              class="h-10 px-4.5"
              render={(props) => (
                <a {...props} href={paths()}>
                  {props.children}
                </a>
              )}
            >
              Back to Texfolia
            </Button>
            <Button
              size="lg"
              variant="ghost"
              class="text-muted-foreground hover:text-foreground h-10 px-4.5"
              render={(props) => (
                <a {...props} href="https://docs.texfolia.com/">
                  {props.children}
                </a>
              )}
            >
              Documentation
            </Button>
          </div>
        </Container>
      </main>
    </SiteLayout>
  );
}
