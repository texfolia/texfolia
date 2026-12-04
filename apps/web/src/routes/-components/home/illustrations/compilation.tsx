import {
  IconArrowRight,
  IconFileTypePdf,
  IconSettings,
} from "@tabler/icons-react";
import { Badge } from "@texfolia/ui/components/badge";

import { DiagramFrame } from "./frame";

export default function Compilation() {
  return (
    <DiagramFrame label="Compile settings" icon={<IconSettings />}>
      <div className="flex flex-col gap-3 px-3.5 py-4 sm:px-5">
        <div className="flex items-center gap-2 text-xs">
          Engine
          <div className="grid">
            <Badge
              variant="outline"
              data-step="before"
              className="[grid-area:1/1]"
            >
              pdfLaTeX
            </Badge>
            <Badge
              variant="secondary"
              data-step="middle"
              className="[grid-area:1/1]"
            >
              XeLaTeX
            </Badge>
          </div>
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div className="flex flex-col gap-1 text-xs">
            <span className="font-mono">methods.tex</span>
            <span data-step="late" className="text-muted-foreground">
              SyncTeX jump
            </span>
          </div>
          <IconArrowRight data-step="middle" className="size-4" />
          <div
            data-step="middle"
            className="bg-muted flex flex-col gap-1 rounded-md border px-2 py-2 text-xs"
          >
            <span className="flex items-center gap-1.5">
              <IconFileTypePdf className="size-4 shrink-0" /> PDF
            </span>
            <span
              data-step="late"
              className="bg-foreground/10 rounded-sm px-1 py-0.5 font-medium"
            >
              Methods
            </span>
          </div>
        </div>
      </div>
    </DiagramFrame>
  );
}
