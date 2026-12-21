<script lang="ts">
  import LogoMark from "./icons/logo-mark.svelte";

  const footerColumns = [
    {
      heading: "Product",
      links: [
        { label: "Editor", href: "/#workspace" },
        { label: "Agent", href: "/#agent" },
        { label: "Collaboration", href: "/#collaboration" },
        { label: "Developers & MCP", href: "/#developers" },
        { label: "Cloud compiler", href: "/#compiler" },
        { label: "Pricing", href: "/pricing" },
      ],
    },
    {
      heading: "Developers",
      links: [
        { label: "Documentation", href: "https://docs.texfolia.com/" },
        {
          label: "Language server",
          href: "https://docs.texfolia.com/developers/lsp/",
        },
        {
          label: "CLI & formatter",
          href: "https://docs.texfolia.com/developers/packages/cli/",
        },
      ],
    },
    {
      heading: "Open source",
      links: [
        {
          label: "@texfolia/latex",
          href: "https://docs.texfolia.com/developers/packages/latex/",
        },
        {
          label: "@texfolia/lint",
          href: "https://docs.texfolia.com/developers/packages/lint/",
        },
        {
          label: "@texfolia/fmt",
          href: "https://docs.texfolia.com/developers/packages/fmt/",
        },
        {
          label: "@texfolia/synctex",
          href: "https://docs.texfolia.com/developers/packages/synctex/",
        },
        { label: "GitHub", href: "https://github.com/texfolia/texfolia" },
      ],
    },
    {
      heading: "Account & legal",
      links: [
        { label: "Sign in", href: "/login" },
        { label: "Projects", href: "/projects" },
        { label: "Privacy", href: "/privacy" },
        { label: "Terms", href: "/terms" },
      ],
    },
  ] as const;
</script>

<footer class="border-border bg-background text-foreground mt-auto border-t">
  <div class="mx-auto max-w-6xl px-5">
    <div
      class="grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.5fr_repeat(4,minmax(0,1fr))] lg:py-16"
    >
      <div class="flex flex-col justify-between gap-6">
        <div class="flex flex-col gap-3">
          <a
            href="/"
            class="text-foreground inline-flex items-center gap-2 text-[0.9375rem] font-semibold tracking-tight"
          >
            <LogoMark class="size-5" />
            <span>Texfolia</span>
          </a>
          <p
            class="text-muted-foreground max-w-58 text-[0.8125rem] leading-relaxed"
          >
            Collaborative LaTeX editing, review, and cloud TeX Live builds.
          </p>
        </div>
        <div
          class="text-muted-foreground inline-flex items-center gap-2 text-xs"
        >
          <span
            class="bg-success inline-block size-2 rounded-full"
            aria-hidden="true"
          ></span>
          <span>TeX Live cloud &amp; MIT packages</span>
        </div>
      </div>

      {#each footerColumns as column (column.heading)}
        <nav aria-label={column.heading}>
          <h2 class="text-foreground mb-3.5 text-xs font-semibold">
            {column.heading}
          </h2>
          <ul class="m-0 flex list-none flex-col gap-2 p-0 text-[0.8125rem]">
            {#each column.links as link (link.label)}
              <li>
                <a
                  href={link.href}
                  class="text-muted-foreground hover:text-foreground transition-colors"
                >
                  {link.label}
                </a>
              </li>
            {/each}
          </ul>
        </nav>
      {/each}
    </div>

    <div
      class="border-border text-muted-foreground flex flex-wrap items-center justify-between gap-4 border-t py-6 text-xs"
    >
      <span>© {new Date().getFullYear()} Texfolia</span>
      <div class="flex flex-wrap items-center gap-6">
        <a href="/privacy" class="hover:text-foreground transition-colors">
          Privacy
        </a>
        <a href="/terms" class="hover:text-foreground transition-colors">
          Terms
        </a>
        <a
          href="https://github.com/texfolia/texfolia"
          class="hover:text-foreground font-mono transition-colors"
        >
          github.com/texfolia
        </a>
      </div>
    </div>
  </div>
</footer>
