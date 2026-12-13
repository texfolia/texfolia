export default function Home() {
  return (
    <main class="mx-auto flex min-h-dvh max-w-3xl flex-col items-start justify-center gap-5 px-6 py-12">
      <h1 class="text-5xl font-semibold tracking-tight">Texfolia</h1>
      <p class="text-muted-foreground text-lg">
        Write, collaborate, and compile LaTeX projects.
      </p>
      <a class="primary" href="/projects">
        Open projects
      </a>
      <nav class="flex flex-wrap gap-4 text-sm" aria-label="Resources">
        <a class="underline" href="/pricing">
          Pricing
        </a>
        <a class="underline" href="/templates">
          Templates
        </a>
        <a class="underline" href="/privacy">
          Privacy
        </a>
        <a class="underline" href="/terms">
          Terms
        </a>
      </nav>
    </main>
  );
}
