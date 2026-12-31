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

/** Fixes a problem with one of the actions that it offers. */
async function fix(page: Page, underline: string, text: string, name: RegExp) {
  await expect(async () => {
    const tooltip = await problem(page, underline, text);
    // The redrawn underlines take the tooltip with them.
    await tooltip.getByRole("button", { name }).click({ timeout: 1000 });
  }).toPass();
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

  await fix(page, ".cm-spelling", "sentnce", /^sentence$/);
  await expect(editor).toContainText("This sentence cites \\cite{wrng}");
  await expect(page.locator(".cm-grammar").first()).toBeVisible();

  // The personal dictionary covers a word everywhere, for good.
  await fix(page, ".cm-spelling", "Texfolio", /Add to dictionary/);
  await expect(page.locator(".cm-spelling")).toHaveCount(0);
  await expect(page.locator(".cm-grammar").first()).toBeVisible();

  const project = page.url();
  await page.goto("/settings/preferences?section=spelling", {
    waitUntil: "networkidle",
  });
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

test("Markdown, JSON and TOML are highlighted too", async ({ page }) => {
  await createProject(page, "Languages");
  for (const [name, text, colored] of [
    ["notes.md", "# Heading", "# Heading"],
    ["data.json", '{"key": true}', "true"],
    ["settings.toml", 'key = "value"', '"value"'],
  ] as const) {
    const editor = await newFile(page, name);
    await editor.fill(text);
    await expect(
      editor.locator(".cm-line span").getByText(colored, { exact: true }),
    ).toBeVisible();
  }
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

test("figures, tables and citations are edited in forms", async ({ page }) => {
  const body = String.raw`See \cite{knuth}.

\begin{figure}
  \centering % keep
  \includegraphics[width=0.8\linewidth]{plot}
  \caption{Growth of 5\%}
\end{figure}

\begin{tabular}{lr}
  \hline
  Year & Sales \\
  \hline
  2025 & \emph{12} \\
\end{tabular}`;
  const editor = await createProject(page, "Forms", article(body));
  await newFile(page, "refs.bib");
  await page
    .getByLabel("Source for refs.bib")
    .fill("@book{knuth, title={A}}\n@book{lamport, title={B}}");
  await page.getByRole("tab", { name: /main\.tex/ }).click();
  await page.getByRole("radio", { name: "Visual" }).click();
  const visual = page.getByLabel("Visual editor");

  await visual.getByText("[knuth]").dblclick();
  const citation = page.getByRole("dialog", { name: "Edit citation" });
  await citation.getByRole("checkbox", { name: "lamport" }).click();
  await citation.getByLabel("Text after").fill("p. 5 & 6");
  await citation.getByRole("button", { name: "Apply" }).click();
  await expect(visual.getByText("[knuth, lamport]")).toBeVisible();

  await visual.getByText("Growth of").dblclick();
  const figure = page.getByRole("dialog", { name: "Edit figure" });
  await expect(figure.getByLabel("Caption")).toHaveValue("Growth of 5%");
  await figure.getByLabel("Caption").fill("Growth of 6%");
  await figure.getByLabel("Width").fill("half");
  await figure.getByRole("button", { name: "Apply" }).click();
  await expect(figure.getByRole("alert")).toContainText("such as 80%");
  await figure.getByLabel("Width").fill("50%");
  await figure.getByRole("button", { name: "Apply" }).click();
  await expect(figure).toBeHidden();

  await visual.locator('.rt-block[data-kind="table"]').dblclick();
  const table = page.getByRole("dialog", { name: "Edit table" });
  await table.getByRole("button", { name: "Add row" }).click();
  await table.getByLabel("Row 3, column 1").fill("2026");
  await table.getByLabel("Row 3, column 2").fill("A & B");
  await table.getByRole("button", { name: "Apply" }).click();
  await expect(table).toBeHidden();

  await page.getByRole("radio", { name: "Source" }).click();
  await expect
    .poll(() => editor.locator(".cm-line").allInnerTexts())
    .toEqual(
      article(
        body
          .replace("{knuth}", String.raw`[p. 5 \& 6]{knuth,lamport}`)
          .replace(String.raw`5\%}`, String.raw`6\%}`)
          .replace("0.8", "0.5")
          .replace("12} \\\\\n", "12} \\\\\n  2026 & A \\& B \\\\\n"),
      )
        .split("\n")
        .map((line) => line || "\n"),
    );
});
