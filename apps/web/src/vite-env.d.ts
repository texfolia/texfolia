/// <reference types="@solidjs/vite-plugin/virtual-modules" />
/// <reference types="@solidjs/vite-plugin/boundary-modules" />

declare module "*.mdx" {
  import type { Component } from "solid-js";

  export const headings: { id: string; title: string }[];
  const Content: Component;
  export default Content;
}
