import { describe, expect, test } from "bun:test";

import katex from "katex";

import { prepareMathSource, renderMathWithKatex } from "./renderer";

describe("prepareMathSource", () => {
  test("maps multline, flalign, and eqnarray to KaTeX-supported environments", () => {
    expect(
      prepareMathSource({
        environment: "multline",
        tex: "\\begin{multline}a + b \\\\ + c\\end{multline}",
      }),
    ).toBe("\\begin{gathered}a + b \\\\ + c\\end{gathered}");

    expect(
      prepareMathSource({
        environment: "flalign*",
        tex: "\\begin{flalign*}a &= b\\end{flalign*}",
      }),
    ).toBe("\\begin{align*}a &= b\\end{align*}");

    expect(
      prepareMathSource({
        environment: "eqnarray",
        tex: "\\begin{eqnarray}a &=& b\\end{eqnarray}",
      }),
    ).toBe("\\begin{align}a &=& b\\end{align}");
  });

  test("leaves natively supported environments unchanged", () => {
    const tex = "\\begin{equation*}E = mc^2\\end{equation*}";

    expect(prepareMathSource({ environment: "equation*", tex })).toBe(tex);
  });
});

describe("renderMathWithKatex", () => {
  test("renders inline and display math to KaTeX HTML", () => {
    const inline = renderMathWithKatex(katex, {
      tex: "E = mc^2",
      displayMode: false,
    });

    expect(inline.ok).toBe(true);

    if (inline.ok) expect(inline.html).toContain("katex");

    const display = renderMathWithKatex(katex, {
      tex: "\\begin{align*}a &= b \\\\ c &= d\\end{align*}",
      displayMode: true,
      environment: "align*",
    });

    expect(display.ok).toBe(true);

    if (display.ok) expect(display.html).toContain("katex-display");
  });

  test("handles \\label inside equation environments without error", () => {
    const result = renderMathWithKatex(katex, {
      tex: "\\begin{equation}\\label{eq:energy}E = mc^2\\end{equation}",
      displayMode: true,
      environment: "equation",
    });

    expect(result.ok).toBe(true);
  });

  test("applies user macros from preamble", () => {
    const result = renderMathWithKatex(
      katex,
      { tex: "\\norm{x} \\in \\R", displayMode: false },
      {
        "\\R": "\\mathbb{R}",
        "\\norm": "\\left\\|#1\\right\\|",
      },
    );

    expect(result.ok).toBe(true);
  });

  test("returns a readable error for invalid LaTeX instead of throwing", () => {
    const result = renderMathWithKatex(katex, {
      tex: "\\frac{1}{2",
      displayMode: false,
    });

    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.error.length).toBeGreaterThan(0);
      expect(result.error).not.toMatch(/^KaTeX parse error:/i);
    }
  });

  test("rejects oversized math input to protect responsiveness", () => {
    const result = renderMathWithKatex(katex, {
      tex: `${"x+".repeat(15_000)}x`,
      displayMode: false,
    });

    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.error).toContain("too large");
    }
  });
});
