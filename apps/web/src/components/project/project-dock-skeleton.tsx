import {
  Skeleton,
  SkeletonLines,
  SkeletonRows,
} from "~/components/ui/skeleton";

export function ProjectDockSkeleton() {
  return (
    <div
      class="grid h-full min-h-0 flex-1 grid-rows-[76fr_1px_24fr] overflow-hidden md:grid-cols-[76fr_1px_24fr] md:grid-rows-1"
      aria-label="Workspace dock"
      aria-busy="true"
    >
      <div class="min-h-0 overflow-hidden">
        <div class="flex h-10 items-center bg-(--chrome) px-3 sm:h-8">
          <Skeleton class="h-4 w-24" />
        </div>
        <div class="flex h-[41px] items-center justify-end px-2 sm:h-[38px]">
          <Skeleton class="h-7 w-32" />
        </div>
        <SkeletonLines />
      </div>
      <div class="bg-border" />
      <div class="min-h-0 overflow-hidden">
        <div class="flex h-9 items-center bg-(--chrome) px-3 sm:h-8">
          <Skeleton class="h-4 w-20" />
        </div>
        <SkeletonRows compact icon rows={2} />
      </div>
    </div>
  );
}
