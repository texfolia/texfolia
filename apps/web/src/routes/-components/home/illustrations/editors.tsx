import { IconFileText } from "@tabler/icons-react";
import { Badge } from "@texfolia/ui/components/badge";

import { DiagramFrame } from "./frame";

export default function Editors() {
  return (
    <DiagramFrame label="methods.tex" icon={<IconFileText />}>
      <div className="grid px-3.5 py-4 sm:px-5">
        <div data-step="old" className="flex flex-col gap-3 [grid-area:1/1]">
          <Badge variant="secondary">LaTeX source</Badge>
          <div className="flex flex-col gap-2 font-mono text-xs leading-5">
            <span>{"\\section{Methods}"}</span>
            <span>{"We sampled each site \\emph{weekly}."}</span>
          </div>
        </div>
        <div data-step="new" className="flex flex-col gap-3 [grid-area:1/1]">
          <Badge variant="secondary">Visual editor</Badge>
          <div className="flex flex-col gap-1">
            <strong className="text-lg font-semibold">Methods</strong>
            <p className="text-sm">
              We sampled each site <em>weekly.</em>
            </p>
          </div>
        </div>
      </div>
    </DiagramFrame>
  );
}
