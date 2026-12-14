import type { RouteDefinition } from "@solidjs/router";
import { httpStatus } from "@solidjs/web";

import { paths } from "~/router";

export const route = {
  preload: () => httpStatus(404),
} satisfies RouteDefinition;

export default function NotFound() {
  return (
    <main class="mx-auto max-w-xl px-6 py-12">
      <h1 class="mb-4 text-2xl font-semibold">Page not found</h1>
      <a class="underline" href={paths()}>
        Back to Texfolia
      </a>
    </main>
  );
}
