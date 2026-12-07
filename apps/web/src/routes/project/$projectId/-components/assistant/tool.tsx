import { IconTool } from "@tabler/icons-react";
import type { ToolCallPart, ToolResultPart } from "@tanstack/ai";
import {
  CodeBlock,
  CodeBlockContent,
} from "@texfolia/ui/components/code-block";
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@texfolia/ui/components/trace";

function ToolValue({ value, depth = 0 }: { value: unknown; depth?: number }) {
  if (depth > 6) return <p className="text-muted-foreground">Nested result</p>;
  if (typeof value === "string") {
    if (value.includes("\n"))
      return (
        <CodeBlock size="sm">
          <CodeBlockContent wrap className="max-h-64">
            {value}
          </CodeBlockContent>
        </CodeBlock>
      );
    return <span className="wrap-anywhere">{value}</span>;
  }
  if (Array.isArray(value))
    return (
      <ul className="flex flex-col gap-1">
        {value.map((item, index) => (
          <li key={index}>
            <ToolValue value={item} depth={depth + 1} />
          </li>
        ))}
      </ul>
    );
  if (value && typeof value === "object")
    return (
      <dl className="flex flex-col gap-2">
        {Object.entries(value).map(([key, item]) => (
          <div key={key}>
            <dt className="text-muted-foreground mb-0.5 font-medium">
              {key.replaceAll("_", " ")}
            </dt>
            <dd>
              <ToolValue value={item} depth={depth + 1} />
            </dd>
          </div>
        ))}
      </dl>
    );
  return (
    <span>{value === null || value === undefined ? "—" : String(value)}</span>
  );
}
function structured(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export function Tool({
  part,
  result,
  running,
  title,
}: {
  part: ToolCallPart;
  result?: ToolResultPart;
  running: boolean;
  title: string;
}) {
  const failed = result?.state === "error" || part.state === "error";
  const complete = result?.state === "complete" || part.state === "complete";
  const active = running && !complete && !failed;
  const line = (
    <TraceLine status={active ? "running" : failed ? "error" : undefined}>
      <TraceIcon>
        <IconTool />
      </TraceIcon>
      <TraceTitle>
        {title} ·{" "}
        {active
          ? "Running"
          : failed
            ? "Failed"
            : complete
              ? "Complete"
              : "Stopped"}
      </TraceTitle>
    </TraceLine>
  );
  if (active) return line;
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="flex flex-col gap-3 text-xs">
        <div>
          <p className="mb-2 font-medium">Input</p>
          <ToolValue value={part.input ?? structured(part.arguments)} />
        </div>
        {(result || part.output !== undefined) && (
          <div>
            <p className="mb-2 font-medium">Result</p>
            <ToolValue
              value={structured(
                result?.error ?? result?.content ?? part.output,
              )}
            />
          </div>
        )}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}
