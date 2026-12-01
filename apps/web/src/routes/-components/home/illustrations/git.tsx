import {
  IconCheck,
  IconCloudUpload,
  IconFileDiff,
  IconGitBranch,
  IconGitCommit,
} from "@tabler/icons-react";

import { DiagramFrame } from "./frame";

export default function Git() {
  return (
    <DiagramFrame label="field-notes / main" icon={<IconGitBranch />}>
      <ol className="flex flex-col px-3.5 py-3 sm:px-5 [&_svg]:size-4 [&_svg]:shrink-0">
        <li className="flex items-center gap-2.5 border-b py-2.5 text-xs">
          <IconFileDiff /> <span className="font-mono">methods.tex</span>
          <span className="text-muted-foreground ml-auto">Edited</span>
        </li>
        <li
          data-step="early"
          className="flex items-center gap-2.5 border-b py-2.5 text-xs"
        >
          <IconGitCommit /> Clarify sampling intervals
          <span className="text-muted-foreground ml-auto">Commit</span>
        </li>
        <li
          data-step="middle"
          className="flex items-center gap-2.5 py-2.5 text-xs"
        >
          <IconCloudUpload /> Pushed to origin
          <IconCheck data-step="late" className="ml-auto" />
        </li>
      </ol>
    </DiagramFrame>
  );
}
