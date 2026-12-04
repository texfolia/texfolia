import { Markdown, type MarkdownProps } from "@tanstack/markdown/react";
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
} from "@texfolia/ui/components/code-block";
import { type ComponentProps, isValidElement } from "react";

import { useHighlightedCode } from "#/routes/project/$projectId/-hooks/use-highlighted-code";

function HighlightedCode({
  language,
  source,
  ...props
}: ComponentProps<"pre"> & {
  language: string;
  source: string;
}) {
  const lines = useHighlightedCode(source, language);
  return (
    <CodeBlock size="sm" className="my-3">
      <CodeBlockContent {...props} wrap>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function MarkdownFence({ children, ...props }: ComponentProps<"pre">) {
  if (
    isValidElement<ComponentProps<"code">>(children) &&
    children.type === "code" &&
    typeof children.props.children === "string"
  ) {
    const language =
      children.props.className?.match(/(?:^|\s)language-(\S+)/)?.[1] ?? "";
    return (
      <HighlightedCode
        {...props}
        language={language}
        source={children.props.children}
      />
    );
  }
  return <pre {...props}>{children}</pre>;
}

const components = { pre: MarkdownFence };

export function HighlightedMarkdown(props: Omit<MarkdownProps, "components">) {
  return <Markdown {...props} components={components} />;
}
