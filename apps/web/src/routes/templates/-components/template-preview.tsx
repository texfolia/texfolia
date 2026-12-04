import type { StarterSummary } from "@texfolia/templates";
import { cn } from "cn";

/** A starter's first page on white, letterboxed to a portrait frame. */
export function TemplatePreview({
  starter,
  className,
  eager = false,
}: {
  starter: StarterSummary;
  className?: string;
  eager?: boolean;
}) {
  return (
    <span
      className={cn(
        "flex aspect-[17/22] items-center justify-center overflow-hidden rounded-lg border bg-white",
        className,
      )}
    >
      <img
        src={starter.preview}
        alt=""
        loading={eager ? "eager" : "lazy"}
        className="max-h-full w-full object-contain"
      />
    </span>
  );
}
