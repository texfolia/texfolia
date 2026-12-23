import type { Page } from "@playwright/test";

import {
  article,
  createProject,
  expect,
  newFile,
  saved,
  test,
} from "./support.ts";

test.beforeEach(({ account: _account }) => {});

/** Hovers a problem's underline and returns what it offers. */
async function problem(page: Page, underline: string, text: string) {
  const mark = page.locator(underline, { hasText: text }).first();
  await expect(mark).toBeVisible({ timeout: 30_000 });
  const tooltip = page.locator(".cm-tooltip-lint");
  // A check that finishes meanwhile draws the underlines again.
  await expect(async () => {
    await page.mouse.move(0, 0);
    await mark.hover();
    await expect(tooltip).toBeVisible({ timeout: 1000 });
  }).toPass();
  return tooltip;
}

test("spelling and grammar are checked in the browser and can be fixed", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  const editor = await createProject(
    page,
    "Spelling",
    article(
      "This sentnce cites \\cite{wrng} and $xyzq$.\n\nTexfolio is is \\emph{an} name.",
    ),
  );

  const spelling = await problem(page, ".cm-spelling", "sentnce");
  await spelling.getByRole("button", { name: "sentence", exact: true }).click();
  await expect(editor).toContainText("This sentence cites \\cite{wrng}");
  await expect(page.locator(".cm-grammar").first()).toBeVisible();

  // The personal dictionary covers a word everywhere, for good.
  const word = await problem(page, ".cm-spelling", "Texfolio");
  await word.getByRole("button", { name: "Add to dictionary" }).click();
  await expect(page.locator(".cm-spelling")).toHaveCount(0);
  await expect(page.locator(".cm-grammar").first()).toBeVisible();

  const project = page.url();
  await page.goto("/settings/preferences?section=spelling");
  await page.getByRole("button", { name: "Remove Texfolio" }).click();
  await expect(page.getByText("Texfolio")).toHaveCount(0);
  await saved(page, () =>
    page.getByRole("switch", { name: "Check grammar" }).click(),
  );
  await page.goto(project);
  await expect(
    page.locator(".cm-spelling", { hasText: "Texfolio" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".cm-grammar")).toHaveCount(0);

  // Nothing written leaves the browser to be checked.
  const origin = new URL(page.url()).origin;
  expect(
    requests.filter((url) => !url.startsWith(origin) && /^https?:/.test(url)),
  ).toEqual([]);
});

test("the project's settings decide its language and lint rules", async ({
  page,
}) => {
  await createProject(
    page,
    "Project settings",
    article("The colour is nice... and the sentnce is wrong."),
  );
  await expect(page.locator(".cm-spelling", { hasText: "colour" })).toBeVisible(
    { timeout: 30_000 },
  );
  await expect(
    page.locator(".cm-lintRange-warning", { hasText: "..." }),
  ).toBeVisible();

  const config = await newFile(page, "texfolia.toml");
  await config.fill(
    '[spelling]\nlanguage = "en-GB"\n\n[lint.rules]\nellipsis = "off"\n',
  );
  await page.getByRole("treeitem", { name: "main.tex" }).dblclick();

  await expect(
    page.locator(".cm-spelling", { hasText: "sentnce" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".cm-spelling", { hasText: "colour" })).toHaveCount(
    0,
  );
  await expect(
    page.locator(".cm-lintRange-warning", { hasText: "..." }),
  ).toHaveCount(0);
});

test("a lint problem's fix can be applied from the editor", async ({
  page,
}) => {
  const editor = await createProject(
    page,
    "Quick fixes",
    article("Wait... for \\begin{center}it\\end{center}."),
  );
  const lint = await problem(page, ".cm-lintRange-warning", "...");
  await lint.getByRole("button", { name: /dots/ }).click();
  await expect(editor).toContainText("Wait\\dots");
  await editor.press("ControlOrMeta+z");
  await expect(editor).toContainText("Wait...");
});

test("the visual editor changes only the source it edits", async ({ page }) => {
  const body = String.raw`\section{Intro}\label{sec:intro} % keep
Hello \textbf{bold} and $x^2$ \unknown[a]{b}.

\begin{itemize}
  \item First
  \item Second
\end{itemize}

\begin{tikzpicture}
  \draw (0,0) -- (1,1);
\end{tikzpicture}`;
  const editor = await createProject(page, "Visual", article(body));
  await page.getByRole("radio", { name: "Visual" }).click();
  const visual = page.getByLabel("Visual editor");
  await expect(visual.getByRole("heading", { name: "Intro" })).toBeVisible();
  await expect(visual.locator("strong")).toHaveText("bold");
  await visual.getByText("Second").click();
  await visual.press("End");
  await visual.pressSequentially(" 50%");
  await page.getByRole("radio", { name: "Source" }).click();
  await expect
    .poll(() => editor.locator(".cm-line").allInnerTexts())
    .toEqual(
      article(body.replace("Second", "Second 50\\%"))
        .split("\n")
        .map((line) => line || "\n"),
    );
});
