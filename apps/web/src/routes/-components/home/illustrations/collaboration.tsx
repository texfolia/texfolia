import { IconFileText, IconMessage } from "@tabler/icons-react";

import { DiagramFrame } from "./frame";

export default function Collaboration() {
  return (
    <DiagramFrame label="Example project · methods.tex" icon={<IconFileText />}>
      <div className="flex flex-col gap-3 px-3.5 py-4 sm:px-5">
        <div className="text-muted-foreground font-mono text-xs">
          {"\\section{Methods}"}
        </div>
        <div
          data-step="early"
          className="flex flex-wrap items-end gap-x-1 gap-y-0.5 font-mono text-xs leading-6"
        >
          <span>We sampled each site</span>
          <span className="bg-primary text-primary-foreground after:bg-foreground relative rounded-sm rounded-es-none px-1.5 font-sans text-xs font-medium after:absolute after:top-full after:left-0 after:h-2 after:w-px">
            Maya
          </span>
        </div>
        <div
          data-step="middle"
          className="flex flex-wrap items-end gap-x-1 gap-y-0.5 font-mono text-xs leading-6"
        >
          <span>at weekly intervals.</span>
          <span className="border-foreground/40 after:bg-foreground relative rounded-sm rounded-es-none border px-1.5 font-sans text-xs font-medium after:absolute after:top-full after:-left-px after:h-2 after:w-px">
            Jon
          </span>
        </div>
        <div
          data-step="late"
          className="bg-muted flex items-center gap-2 rounded-md px-2.5 py-2 text-xs"
        >
          <IconMessage className="size-4 shrink-0" />
          Include the calibration date?
        </div>
      </div>
    </DiagramFrame>
  );
}
