import {
  type ProjectSearchOptions,
  type ProjectSearchResult,
  searchProject,
} from "./search";

export type SearchWorkerRequest =
  | {
      type: "sync";
      paths: string[];
      updates: Array<[path: string, text: string]>;
    }
  | {
      type: "search";
      id: number;
      query: string;
      options: ProjectSearchOptions;
    };

export type SearchWorkerResponse = {
  id: number;
  result: ProjectSearchResult;
};

const files = new Map<string, string>();

self.onmessage = ({ data }: MessageEvent<SearchWorkerRequest>) => {
  if (data.type === "sync") {
    const keep = new Set(data.paths);
    for (const path of files.keys()) {
      if (!keep.has(path)) files.delete(path);
    }
    for (const [path, text] of data.updates) {
      files.set(path, text);
    }
    return;
  }
  const result = searchProject(files, data.query, data.options);
  const response: SearchWorkerResponse = { id: data.id, result };
  self.postMessage(response);
};
