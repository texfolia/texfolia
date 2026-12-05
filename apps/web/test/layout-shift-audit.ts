// Layout-shift audit: loads every page on a slow connection with the cache
// disabled, at phone and desktop widths, then clicks through the main flows.
// Records every layout-shift entry (with the elements that moved) and a video
// of each run under .audit/layout-shift/<phase>/.
//
//   bun run test:layout-shift [phase] [only]   (needs `bun run infra:start`)
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  invitation,
  member,
  organization,
  projectNode,
  session,
  user,
} from "@texfolia/db/schema";
import { Miniflare } from "miniflare";
import { type BrowserContext, chromium, type Page } from "playwright";

import { createProject } from "../src/lib/projects/projects.server";
import { createShareLink } from "../src/lib/sharing/project-share-links.server";
import { withBuildsFixture } from "./builds/miniflare";
import {
  builtServerWorkerOptions,
  reserveLocalPort,
  signSessionCookieValue,
} from "./harness";
import { pdfFixture } from "./pdf-fixture";
import { testDatabase } from "./test-database";

const phase = process.argv[2] ?? "before";
const only = process.argv[3];
const { connectionString, db } = await testDatabase();
const out = new URL(`../../../.audit/layout-shift/${phase}/`, import.meta.url)
  .pathname;
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const directory = await mkdtemp(join(tmpdir(), "texfolia-cls-"));
const secret = "layout-shift-audit-secret-not-for-production";
const { port, origin } = await reserveLocalPort();

const mf = new Miniflare({
  ...withBuildsFixture(
    await builtServerWorkerOptions({
      name: "layout-shift-audit",
      connectionString,
      bindings: {
        BETTER_AUTH_SECRET: secret,
        BETTER_AUTH_URL: origin,
        STRIPE_SECRET_KEY: "sk_test_cls",
      },
    }),
    async (request) => {
      const path = new URL(request.url).pathname;
      if (path.endsWith("/build/files"))
        return new Response(pdfFixture(), {
          headers: { "Content-Type": "application/pdf" },
        });
      if (path.endsWith("/pdf")) return new Response(null, { status: 404 });
      if (path.endsWith("/changed")) return new Response(null, { status: 204 });
      const snapshot = {
        revision: 0,
        current: null,
        latestBuild: null,
        stale: false,
        artifacts: null,
      };
      if (path.endsWith("/events"))
        return new Response(`${JSON.stringify(snapshot)}\n`);
      return Response.json(snapshot);
    },
  ),
  port,
  resourcePersistencePath: directory,
});

// Seed one signed-in user with a project, an organization, an invitation
// and a share link, so every signed-in page has real content to load.
const ownerId = crypto.randomUUID();
const inviterId = crypto.randomUUID();
const organizationId = crypto.randomUUID();
const invitationId = crypto.randomUUID();
for (const [id, name] of [
  [ownerId, "Ada Writer"],
  [inviterId, "Emmy Inviter"],
] as const)
  await db.insert(user).values({
    id,
    name,
    email: `${id}@example.com`,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
const project = await createProject({
  db,
  ownerId,
  data: { id: crypto.randomUUID(), name: "Soil carbon survey" },
});
for (const name of ["Grassland notes", "Thesis draft", "Lab report 12"])
  await createProject({
    db,
    ownerId,
    data: { id: crypto.randomUUID(), name },
  });
const rootNode = (
  await db.query.projectNode.findMany({ where: { projectId: project.id } })
).find((node) => node.parentId === null)!;
await db.insert(projectNode).values({
  projectId: project.id,
  parentId: rootNode.id,
  name: "methods.tex",
  kind: "text",
  sizeBytes: 0n,
});
await db.insert(organization).values({
  id: organizationId,
  name: "Field Lab",
  slug: organizationId,
  createdAt: new Date(),
});
await db.insert(member).values({
  id: crypto.randomUUID(),
  organizationId,
  userId: inviterId,
  role: "owner",
  createdAt: new Date(),
});
// The signed-in user also administers an organization, so its settings and
// audit log load real rows.
const ownOrganizationId = crypto.randomUUID();
await db.insert(organization).values({
  id: ownOrganizationId,
  name: "Soil group",
  slug: ownOrganizationId,
  createdAt: new Date(),
});
await db.insert(member).values({
  id: crypto.randomUUID(),
  organizationId: ownOrganizationId,
  userId: ownerId,
  role: "owner",
  createdAt: new Date(),
});
await db.insert(invitation).values({
  id: invitationId,
  organizationId,
  inviterId,
  email: `${ownerId}@example.com`,
  role: "member",
  status: "pending",
  expiresAt: new Date(Date.now() + 86400_000),
  createdAt: new Date(),
});
const share = await createShareLink({
  db,
  userId: ownerId,
  data: { projectId: project.id, role: "viewer" },
});
const sessionToken = crypto.randomUUID();
await db.insert(session).values({
  id: crypto.randomUUID(),
  token: sessionToken,
  userId: ownerId,
  expiresAt: new Date(Date.now() + 3600_000),
  createdAt: new Date(),
  updatedAt: new Date(),
});

type Shift = {
  at: number;
  value: number;
  afterInput: boolean;
  label: string;
  sources: { node: string; from: number[]; to: number[] }[];
};

// Runs before any page script: collects every layout shift with a short
// description of the elements that moved.
const recorder = () => {
  const describe = (node: Node | null): string => {
    const element =
      node instanceof Element ? node : (node?.parentElement ?? null);
    if (!element) return "(none)";
    const parts: string[] = [];
    let current: Element | null = element;
    for (let depth = 0; current && depth < 3; depth++) {
      const slot = current.getAttribute("data-slot");
      const id = current.id ? `#${current.id}` : "";
      const classes = [...current.classList].slice(0, 3).join(".");
      parts.unshift(
        `${current.tagName.toLowerCase()}${id}${slot ? `[${slot}]` : ""}${classes ? `.${classes}` : ""}`,
      );
      current = current.parentElement;
    }
    const text = (element.textContent ?? "").trim().slice(0, 40);
    return `${parts.join(" > ")}${text ? ` "${text}"` : ""}`;
  };
  const rect = (r: DOMRectReadOnly) =>
    [r.x, r.y, r.width, r.height].map(Math.round);
  const w = window as unknown as {
    __shifts: unknown[];
    __label: string;
  };
  w.__shifts = [];
  w.__label = "load";
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as unknown as {
      startTime: number;
      value: number;
      hadRecentInput: boolean;
      sources: {
        node: Node | null;
        previousRect: DOMRectReadOnly;
        currentRect: DOMRectReadOnly;
      }[];
    }[])
      w.__shifts.push({
        at: Math.round(entry.startTime),
        value: Number(entry.value.toFixed(4)),
        afterInput: entry.hadRecentInput,
        label: w.__label,
        sources: (entry.sources ?? []).map((source) => ({
          node: describe(source.node),
          from: rect(source.previousRect),
          to: rect(source.currentRect),
        })),
      });
  }).observe({ type: "layout-shift", buffered: true });
};

const browser = await chromium.launch({ headless: true });
const viewports = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1440, height: 900 },
} as const;
const report: {
  name: string;
  viewport: string;
  cls: number;
  shifts: Shift[];
  errors: string[];
}[] = [];

async function newContext(
  viewport: keyof typeof viewports,
  signedIn: boolean,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: viewports[viewport],
    recordVideo: { dir: join(out, ".raw"), size: viewports[viewport] },
  });
  if (signedIn)
    await context.addCookies([
      {
        name: "better-auth.session_token",
        value: signSessionCookieValue(secret, sessionToken),
        url: origin,
      },
    ]);
  await context.route("https://challenges.cloudflare.com/**", (route) =>
    route.abort(),
  );
  await context.addInitScript(recorder);
  return context;
}

async function slow(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  // About Chrome's "Slow 4G": 400 ms round trips, 1.6 Mb/s down.
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 400,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
}

async function settle(page: Page, ms = 2500) {
  await page
    .waitForLoadState("networkidle", { timeout: 45_000 })
    .catch(() => {});
  await page.waitForTimeout(ms);
}

async function label(page: Page, name: string) {
  await page.evaluate((value) => {
    (window as unknown as { __label: string }).__label = value;
  }, name);
}

type Run = {
  name: string;
  path: string;
  signedIn: boolean;
  flow?: (page: Page) => Promise<void>;
};

const runs: Run[] = [
  {
    name: "home",
    path: "/",
    signedIn: false,
    flow: async (page) => {
      await page.mouse.wheel(0, 2400);
      await page.waitForTimeout(1500);
      await label(page, "go to pricing");
      await page
        .getByRole("link", { name: "Pricing", exact: true })
        .first()
        .click();
      await settle(page);
    },
  },
  { name: "pricing", path: "/pricing", signedIn: false },
  { name: "privacy", path: "/privacy", signedIn: false },
  { name: "terms", path: "/terms", signedIn: false },
  { name: "brand", path: "/brand", signedIn: false },
  { name: "skills", path: "/skills", signedIn: false },
  { name: "open-source", path: "/open-source", signedIn: false },
  {
    name: "templates",
    path: "/templates",
    signedIn: false,
    flow: async (page) => {
      await label(page, "open template");
      await page.locator('a[href^="/templates/"]').first().click();
      await settle(page);
    },
  },
  { name: "template-detail", path: "/templates/article", signedIn: false },
  { name: "login", path: "/login", signedIn: false },
  { name: "share", path: `/share/${share.token}`, signedIn: false },
  {
    name: "projects",
    path: "/projects",
    signedIn: true,
    flow: async (page) => {
      await label(page, "new project dialog");
      await page
        .getByRole("button", { name: /new project/i })
        .first()
        .click()
        .catch(() => {});
      await page.waitForTimeout(1500);
      await page.keyboard.press("Escape");
      await label(page, "open project");
      await page
        .getByRole("main")
        .getByRole("link", { name: "Soil carbon survey" })
        .first()
        .click();
      await settle(page, 4000);
    },
  },
  {
    name: "editor",
    path: `/project/${project.id}`,
    signedIn: true,
    flow: async (page) => {
      await label(page, "open file");
      await page
        .getByRole("treeitem", { name: /methods\.tex/ })
        .first()
        .click()
        .catch(() => {});
      await page.waitForTimeout(2000);
      await label(page, "type");
      await page.keyboard.type("Hello world. ");
      await page.waitForTimeout(1500);
      await label(page, "settings dialog");
      await page.keyboard.press("Control+Comma");
      await page.waitForTimeout(2000);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
    },
  },
  {
    name: "settings",
    path: "/settings/account",
    signedIn: true,
    flow: async (page) => {
      for (const link of [
        "Preferences",
        "Connections",
        "AI",
        "Organizations",
        "Billing",
        "Usage",
      ]) {
        await label(page, `nav ${link}`);
        await page
          .getByRole("link", { name: link, exact: true })
          .first()
          .click()
          .catch(() => {});
        await settle(page, 1500);
      }
    },
  },
  {
    name: "settings-preferences",
    path: "/settings/preferences",
    signedIn: true,
  },
  {
    name: "settings-connections",
    path: "/settings/connections",
    signedIn: true,
  },
  { name: "settings-ai", path: "/settings/ai", signedIn: true },
  {
    name: "settings-organizations",
    path: "/settings/organizations",
    signedIn: true,
  },
  { name: "settings-billing", path: "/settings/billing", signedIn: true },
  { name: "settings-usage", path: "/settings/usage", signedIn: true },
  {
    name: "accept-invitation",
    path: `/accept-invitation/${invitationId}`,
    signedIn: true,
  },
];

for (const run of runs) {
  if (only && !run.name.includes(only)) continue;
  for (const viewport of Object.keys(viewports) as (keyof typeof viewports)[]) {
    const context = await newContext(viewport, run.signedIn);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await slow(page);
    let shifts: Shift[] = [];
    try {
      await page.goto(`${origin}${run.path}`, { timeout: 90_000 });
      await settle(page);
      if (run.flow) await run.flow(page);
      shifts = await page.evaluate(
        () => (window as unknown as { __shifts: Shift[] }).__shifts,
      );
    } catch (error) {
      errors.push(String(error));
    }
    const video = page.video();
    await context.close();
    const file = `${run.name}-${viewport}.webm`;
    if (video) await rename(await video.path(), join(out, file));
    const cls = shifts
      .filter((shift) => !shift.afterInput)
      .reduce((total, shift) => total + shift.value, 0);
    report.push({
      name: run.name,
      viewport,
      cls: Number(cls.toFixed(4)),
      shifts,
      errors,
    });
    console.log(
      `${run.name.padEnd(24)} ${viewport.padEnd(8)} shifts ${String(shifts.length).padStart(3)}  cls ${cls.toFixed(4)}${errors.length ? `  errors ${errors.length}` : ""}`,
    );
  }
}

await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
await rm(join(out, ".raw"), { recursive: true, force: true });
await browser.close();
await mf.dispose();
await rm(directory, { recursive: true, force: true });
console.log(`Report: ${join(out, "report.json")}`);
