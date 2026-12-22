<script lang="ts">
  import { Check } from "@lucide/svelte";

  import * as Accordion from "#lib/components/ui/accordion/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Card from "#lib/components/ui/card/index.ts";
  import * as Frame from "#lib/components/ui/frame/index.ts";

  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  const plans = [
    {
      name: "Free",
      price: "$0",
      unit: "",
      badge: null,
      featured: false,
      cta: "Get started",
      href: "/projects",
      features: [
        "Unlimited LaTeX projects",
        "Real-time collaboration",
        "pdfLaTeX, XeLaTeX, LuaLaTeX",
      ],
    },
    {
      name: "Pro",
      price: "$15",
      unit: "/mo",
      badge: "Popular",
      featured: true,
      cta: "Upgrade to Pro",
      href: "/settings/billing?plan=pro",
      features: [
        "Priority compile queue & 5-min timeout",
        "Git sync",
        "Managed AI assistant credits",
      ],
    },
    {
      name: "Team",
      price: "$20",
      unit: "/user/mo",
      badge: null,
      featured: false,
      cta: "Create team",
      href: "/settings/billing?plan=team",
      features: [
        "Shared organizations & teams",
        "Centralized billing & seat management",
        "Role-based project permissions",
      ],
    },
  ] as const;

  const faqs = $derived([
    {
      value: "engines",
      title: "Which LaTeX engines are included?",
      content:
        "Every plan includes pdfLaTeX, XeLaTeX, and LuaLaTeX with a full managed TeX Live installation.",
    },
    {
      value: "overage",
      title: "What happens if I exceed included compile time?",
      content: `Extra compile time is billed at ${data.compileOverageRate}/hr from your prepaid credit balance, and you can set a monthly usage limit in settings.`,
    },
    {
      value: "mcp",
      title: "Can I connect my own AI agent?",
      content:
        "Yes. Connect Claude, Cursor, or Codex via our MCP server and control exactly which projects they can access.",
    },
  ]);
</script>

<svelte:head>
  <title>Pricing | Texfolia</title>
</svelte:head>

<div class="py-18 lg:py-24">
  <div class="mx-auto w-full max-w-6xl px-5">
    <header class="mb-10 flex max-w-2xl flex-col gap-2">
      <h1 class="text-3xl font-semibold tracking-tight">
        Simple, predictable pricing
      </h1>
      <p class="text-muted-foreground text-[0.9375rem]">
        Start free and upgrade when your research group grows.
      </p>
    </header>

    <div class="grid grid-cols-1 gap-5 md:grid-cols-3">
      {#each plans as plan (plan.name)}
        <Card.Root class={plan.featured ? "border-primary" : ""}>
          <Card.Header>
            <Card.Title>{plan.name}</Card.Title>
            {#if plan.badge}
              <Card.Action>
                <Badge variant="default">{plan.badge}</Badge>
              </Card.Action>
            {/if}
          </Card.Header>

          <Card.Content>
            <div class="text-3xl font-semibold tracking-tight tabular-nums">
              {plan.price}{#if plan.unit}<span
                  class="text-muted-foreground text-[0.8125rem] font-normal"
                >
                  {plan.unit}
                </span>{/if}
            </div>
            <ul
              class="text-muted-foreground mt-4 flex list-none flex-col gap-2 p-0 text-[0.8125rem]"
            >
              {#each plan.features as feat (feat)}
                <li class="flex items-start gap-2">
                  <Check
                    class="text-foreground mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{feat}</span>
                </li>
              {/each}
            </ul>
          </Card.Content>

          <Card.Footer>
            <Button
              href={plan.href}
              variant={plan.featured ? "default" : "outline"}
              size="sm"
              class="w-full"
            >
              {plan.cta}
            </Button>
          </Card.Footer>
        </Card.Root>
      {/each}
    </div>

    <div class="mt-14 max-w-2xl">
      <Frame.Root>
        <Frame.Header>
          <Frame.Title>Frequently asked questions</Frame.Title>
        </Frame.Header>
        <Frame.Panel>
          <Accordion.Root>
            {#each faqs as faq (faq.value)}
              <Accordion.Item value={faq.value}>
                <Accordion.Header>
                  <Accordion.Trigger>{faq.title}</Accordion.Trigger>
                </Accordion.Header>
                <Accordion.Panel>{faq.content}</Accordion.Panel>
              </Accordion.Item>
            {/each}
          </Accordion.Root>
        </Frame.Panel>
      </Frame.Root>
    </div>
  </div>
</div>
