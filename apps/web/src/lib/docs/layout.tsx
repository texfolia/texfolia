import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";

export function baseOptions(): BaseLayoutProps {
  return {
    nav: { title: "Texfolia Docs", url: "/docs" },
    githubUrl: "https://github.com/texfolia/texfolia",
    // The site follows the system color scheme, set in the root route.
    themeSwitch: { enabled: false },
  };
}

export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return { ...defaultMdxComponents, ...components };
}
