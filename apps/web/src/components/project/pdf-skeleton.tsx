import { Skeleton } from "~/components/ui/skeleton";

export function PdfSkeleton(props: {
  size?: { width: number; height: number };
}) {
  return (
    <span
      aria-busy="true"
      style={{
        "max-width": `${props.size?.width ?? 765}px`,
        "aspect-ratio": props.size
          ? `${props.size.width}/${props.size.height}`
          : "612/792",
      }}
      class="bg-background mx-auto block w-full overflow-hidden px-[10%] pt-[12%] shadow-sm"
    >
      <Skeleton class="mx-auto mb-[8%] h-4 w-2/3" />
      <Skeleton class="mb-2 h-3 w-full" />
      <Skeleton class="mb-2 h-3 w-full" />
      <Skeleton class="h-3 w-2/3" />
    </span>
  );
}
