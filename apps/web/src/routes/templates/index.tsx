import { useHead } from "@solidjs/web";

export default function Templates() {
  useHead({ tag: "title", props: { children: "LaTeX templates | Texfolia" } });
  return (
    <main class="mx-auto max-w-5xl px-6 py-12">
      <a class="text-sm underline" href="/">
        Texfolia
      </a>
      <h1 class="mt-3 text-4xl font-semibold tracking-tight">Templates</h1>
      <p class="text-muted-foreground mt-3">
        Publish and share LaTeX templates from your organization settings.
      </p>
    </main>
  );
}
