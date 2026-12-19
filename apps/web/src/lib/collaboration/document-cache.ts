import { IndexeddbPersistence } from "y-indexeddb";
import type { Doc } from "yjs";

import { collaborationCachePrefix, type DocumentId } from "./cache";

export class DocumentCache extends IndexeddbPersistence {
  constructor({ userId, projectId, nodeId }: DocumentId, doc: Doc) {
    super(`${collaborationCachePrefix(userId)}${projectId}.${nodeId}`, doc);
  }

  async initialized() {
    return (await this.get("initialized")) === 1;
  }

  markInitialized() {
    return this.set("initialized", 1);
  }
}
