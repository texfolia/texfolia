// Browser-side collaboration: the project's live documents, the Yjs document
// for an open file, and its IndexedDB cache.
export { CollaborationConnection } from "./connection";
export { CollaborativeFile, type TextPosition } from "./file";
export { CollaborativeDocuments } from "./documents";
export {
  clearCollaborationCaches,
  collaborationCachePrefix,
  documentCachingStopped,
  stopDocumentCaching,
} from "./cache";
