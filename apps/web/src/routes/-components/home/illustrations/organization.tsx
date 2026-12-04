import { IconBuildingCommunity, IconUsers } from "@tabler/icons-react";
import { Badge } from "@texfolia/ui/components/badge";

import { DiagramFrame } from "./frame";

export default function Organization() {
  return (
    <DiagramFrame label="Example organization" icon={<IconBuildingCommunity />}>
      <div className="flex flex-col gap-3 px-3.5 py-4 sm:px-5">
        <div className="text-muted-foreground flex items-center justify-between gap-2 text-xs">
          Sampling study
          <Badge variant="outline">Project access</Badge>
        </div>
        <div className="flex items-center justify-between gap-2 border-b pb-3">
          <span className="flex items-center gap-2 text-xs">
            <IconUsers className="size-4" /> Field research
          </span>
          <div className="grid justify-items-end">
            <Badge
              className="[grid-area:1/1]"
              variant="outline"
              data-step="old"
            >
              Can view
            </Badge>
            <Badge
              className="[grid-area:1/1]"
              variant="secondary"
              data-step="new"
            >
              Can edit
            </Badge>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span>Everyone in the org</span>
          <Badge variant="outline">Can view</Badge>
        </div>
      </div>
    </DiagramFrame>
  );
}
