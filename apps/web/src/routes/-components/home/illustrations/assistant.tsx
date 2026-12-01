import { IconArrowBackUp, IconListDetails } from "@tabler/icons-react";

import { DiagramFrame } from "./frame";

export default function Assistant() {
  return (
    <DiagramFrame label="Agent activity" icon={<IconListDetails />}>
      <div className="flex flex-col gap-3 px-3.5 py-4 sm:px-5">
        <div className="bg-muted self-end rounded-md px-2.5 py-2 text-xs">
          Clarify how often we sampled.
        </div>
        <div className="grid">
          <div className="flex flex-col gap-1 rounded-md border px-2.5 py-2 [grid-area:1/1]">
            <span className="text-muted-foreground font-mono text-xs">
              methods.tex
            </span>
            <span
              data-step="during"
              className="text-muted-foreground font-mono text-xs line-through"
            >
              − We sampled regularly.
            </span>
            <span data-step="during" className="font-mono text-xs">
              + We sampled every week.
            </span>
          </div>
          <div
            data-step="after"
            className="bg-card flex items-center gap-2 rounded-md border px-2.5 text-xs [grid-area:1/1]"
          >
            <IconArrowBackUp className="size-4 shrink-0" /> Reverted edit to
            methods.tex
          </div>
        </div>
      </div>
    </DiagramFrame>
  );
}
