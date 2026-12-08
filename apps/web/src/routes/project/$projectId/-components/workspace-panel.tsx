import { IconTerminal2, IconX } from "@tabler/icons-react";
import { Button } from "@texfolia/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@texfolia/ui/components/empty";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@texfolia/ui/components/tabs";

import {
  panelHeightBounds,
  type PanelView,
} from "#/lib/workspace/workspace-layout";
import { useProblemCount } from "#/routes/project/$projectId/-hooks/use-workspace-problems";

import { ResizeHandle } from "./resize-handle";
import { WorkspaceLogs } from "./workspace-logs";
import { WorkspaceProblems } from "./workspace-problems";

// IDE-style bottom panel. It opens only when the user asks for it.
export function WorkspacePanel({
  view,
  height,
  openedAt,
  onView,
  onResize,
  onClose,
}: {
  view: PanelView;
  height: number;
  // performance.now() when the editor opened; Logs lists compiles since then.
  openedAt: number;
  onView: (view: PanelView) => void;
  onResize: (height: number) => void;
  onClose: () => void;
}) {
  const problemCount = useProblemCount();
  return (
    <>
      <ResizeHandle
        label="Resize panel"
        grows="up"
        size={height}
        bounds={panelHeightBounds}
        controls="workspace-panel"
        onResize={onResize}
        className="z-10"
      />
      <Tabs
        value={view}
        onValueChange={(value) => onView(value as PanelView)}
        style={{ height }}
        className="bg-background shrink-0 gap-0 max-md:max-h-[60%]"
        id="workspace-panel"
      >
        <div className="flex h-8 shrink-0 items-center gap-2 border-b px-2">
          <TabsList variant="line" aria-label="Panel views" className="h-7!">
            <TabsTrigger value="problems" className="px-2 text-xs">
              Problems ({problemCount})
            </TabsTrigger>
            <TabsTrigger value="logs" className="px-2 text-xs">
              Logs
            </TabsTrigger>
            <TabsTrigger value="terminal" className="px-2 text-xs">
              Terminal
            </TabsTrigger>
          </TabsList>
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto"
            aria-label="Close panel"
            title="Close panel"
            onClick={onClose}
          >
            <IconX />
          </Button>
        </div>
        <TabsContent value="problems" className="min-h-0 overflow-hidden">
          <WorkspaceProblems />
        </TabsContent>
        <TabsContent value="logs" className="min-h-0 overflow-hidden">
          <WorkspaceLogs openedAt={openedAt} />
        </TabsContent>
        <TabsContent value="terminal" className="min-h-0 overflow-hidden">
          <section aria-label="Terminal" className="h-full overflow-auto">
            <Empty className="h-full border-0 p-4">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <IconTerminal2 />
                </EmptyMedia>
                <EmptyTitle>No terminal yet</EmptyTitle>
                <EmptyDescription className="max-w-sm">
                  Texfolia doesn’t offer a shell yet. Compile output and timing
                  are in Logs.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onView("logs")}
                >
                  Open Logs
                </Button>
              </EmptyContent>
            </Empty>
          </section>
        </TabsContent>
      </Tabs>
    </>
  );
}
