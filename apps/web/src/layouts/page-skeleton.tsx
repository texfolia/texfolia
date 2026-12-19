import { useLocation } from "@solidjs/router";
import { For, Show } from "solid-js";

import { ProjectDockSkeleton } from "~/components/project/project-dock-skeleton";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarProvider,
  SidebarSeparator,
} from "~/components/ui/sidebar";
import { Skeleton, SkeletonLines } from "~/components/ui/skeleton";
import { savedProjectsView } from "~/lib/projects/view";

function MenuSkeleton(props: { count: number; badge?: boolean }) {
  return (
    <SidebarMenu>
      <For each={Array.from({ length: props.count }, (_, i) => i)}>
        {() => (
          <SidebarMenuItem>
            <SidebarMenuSkeleton showIcon badge={props.badge} />
          </SidebarMenuItem>
        )}
      </For>
    </SidebarMenu>
  );
}

export function PageSkeleton() {
  const location = useLocation();
  const projects = () => location.pathname === "/projects";
  const cards = () =>
    projects() &&
    !location.search.includes("view=trash") &&
    savedProjectsView() === "grid";
  const editor = () => location.pathname.startsWith("/project/");
  return (
    <Show
      when={/^\/(projects|project|settings)(\/|$)/.test(location.pathname)}
      fallback={<SkeletonLines />}
    >
      <SidebarProvider label="Workspace">
        <Sidebar expanded={!editor()} aria-busy="true">
          <SidebarHeader>
            <SidebarMenuSkeleton showIcon />
            <Show when={!projects() && !editor()}>
              <Skeleton class="mt-3 h-7 w-full rounded-full" />
            </Show>
          </SidebarHeader>
          <SidebarSeparator />
          <SidebarContent>
            <Show
              when={editor()}
              fallback={
                <>
                  <Show when={projects()}>
                    <MenuSkeleton count={2} />
                  </Show>
                  <div>
                    <div class="flex h-8 items-center px-2">
                      <Skeleton class="h-3 w-14" />
                    </div>
                    <MenuSkeleton
                      count={projects() ? 3 : 2}
                      badge={projects()}
                    />
                  </div>
                  <Show when={!projects()}>
                    <For each={[4, 3, 2]}>
                      {(count) => (
                        <div>
                          <div class="flex h-8 items-center px-2">
                            <Skeleton class="h-3 w-16" />
                          </div>
                          <MenuSkeleton count={count} />
                        </div>
                      )}
                    </For>
                  </Show>
                </>
              }
            >
              <MenuSkeleton count={4} />
              <SidebarSeparator />
              <MenuSkeleton count={4} />
            </Show>
          </SidebarContent>
          <SidebarSeparator />
          <SidebarFooter>
            <Show when={editor() || projects()}>
              <MenuSkeleton count={1} />
            </Show>
            <SidebarMenuSkeleton account />
          </SidebarFooter>
        </Sidebar>
        <SidebarInset>
          <Show when={editor()}>
            <div class="flex h-11 shrink-0 items-center justify-between px-2 sm:h-[34px]">
              <Skeleton class="h-5 w-36" />
              <Skeleton class="h-6 w-24" />
            </div>
            <ProjectDockSkeleton />
            <div class="flex h-[49px] shrink-0 items-center px-2 sm:h-6">
              <Skeleton class="h-3 w-40" />
            </div>
          </Show>
          <Show when={projects()}>
            <div class="mx-auto w-full max-w-[76rem] px-4 md:px-8">
              <div class="flex items-center justify-between gap-3 pt-5 pb-3 md:pt-8 md:pb-4">
                <Skeleton class="h-10 w-32 md:h-7" />
                <Skeleton class="hidden h-8 w-72 md:ms-auto md:block" />
                <Skeleton class="h-8 w-28" />
              </div>
              <Skeleton class="mb-4 h-8 w-full md:hidden" />
              <div class="border-border mb-5 flex flex-wrap justify-between gap-2 border-b py-2.5">
                <Skeleton class="h-8 w-48" />
                <div class="flex gap-2">
                  <Skeleton class="h-8 w-28" />
                  <Skeleton class="h-8 w-16" />
                </div>
              </div>
              <Show
                when={cards()}
                fallback={
                  <div>
                    <Skeleton class="h-9 w-full" />
                    <div class="flex h-12 items-end pb-2">
                      <Skeleton class="h-4 w-24" />
                    </div>
                    <For each={[1, 2, 3, 4]}>
                      {() => (
                        <div class="border-border flex items-center gap-3 border-b px-2 py-2.5">
                          <Skeleton class="size-8" />
                          <Skeleton class="h-4 w-1/3" />
                          <Skeleton class="ms-auto h-4 w-16" />
                          <Skeleton class="size-6" />
                        </div>
                      )}
                    </For>
                  </div>
                }
              >
                <div class="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(min(15rem,100%),1fr))] sm:gap-x-5 sm:gap-y-7">
                  <For each={[1, 2, 3, 4, 5, 6]}>
                    {() => (
                      <div>
                        <Skeleton class="aspect-4/3 w-full rounded-lg" />
                        <div class="mt-3 flex h-7 items-center justify-between sm:h-6">
                          <Skeleton class="h-4 w-2/3" />
                          <Skeleton class="size-5" />
                        </div>
                        <div class="mt-1.5 flex h-6 items-center justify-between">
                          <Skeleton class="h-4 w-1/3" />
                          <Skeleton class="size-6 rounded-full" />
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </Show>
          <Show when={!projects() && !editor()}>
            <div class="mx-auto w-full max-w-[52rem] px-5 pt-[72px] md:px-10 md:pt-16">
              <Skeleton class="h-8 w-44" />
              <Skeleton class="mt-1.5 mb-9 h-5 w-2/3" />
              <Show when={location.pathname === "/settings/appearance"}>
                <Skeleton class="mb-3 h-5 w-24" />
              </Show>
              <For
                each={
                  location.pathname === "/settings/appearance"
                    ? ["scheme", "theme", "theme"]
                    : ["number", "select", "switch", "switch", "select"]
                }
              >
                {(kind) => (
                  <div class="border-divider grid gap-y-[11px] border-t py-3.5 md:grid-cols-[1fr_16rem] md:items-center md:gap-x-6">
                    <div class="grid min-h-10 content-center gap-2">
                      <Skeleton class="h-4 w-28" />
                      <Skeleton class="h-3 w-3/4" />
                    </div>
                    <div class="flex min-h-10 items-center md:justify-end">
                      <Show
                        when={kind === "scheme"}
                        fallback={
                          <Skeleton
                            class={
                              kind === "switch"
                                ? "h-5 w-8 rounded-full"
                                : kind === "number"
                                  ? "h-8 w-36"
                                  : kind === "theme"
                                    ? "h-8 w-full sm:h-7"
                                    : "h-8 w-48 sm:h-7"
                            }
                          />
                        }
                      >
                        <div class="grid w-full grid-cols-3 gap-3">
                          <For each={[1, 2, 3]}>
                            {() => (
                              <div class="rounded-lg border border-transparent">
                                <Skeleton class="aspect-4/3 w-full rounded-lg" />
                              </div>
                            )}
                          </For>
                        </div>
                      </Show>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </SidebarInset>
      </SidebarProvider>
    </Show>
  );
}
