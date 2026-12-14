import { formatEdits } from "@texfolia/fmt";

import type { FormatRequest, FormatResponse } from "./format";
import { texFmtOptions } from "./format-options";

async function respond({
  id,
  source,
  settings,
}: FormatRequest): Promise<FormatResponse> {
  try {
    // The formatter returns only what changes, so the editor applies it
    // without diffing the whole document.
    const { edits } = await formatEdits(source, texFmtOptions(settings));
    return { id, changes: edits };
  } catch (error) {
    return {
      id,
      error: error instanceof Error ? error.message : "Could not format LaTeX.",
    };
  }
}

// Every editor tab shares this worker; its documents are formatted in turn.
let queue = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<FormatRequest>) => {
  queue = queue.then(async () => self.postMessage(await respond(data)));
};
