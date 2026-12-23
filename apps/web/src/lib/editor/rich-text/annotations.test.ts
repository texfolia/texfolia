import { describe, expect, test } from "bun:test";

import type { Editor } from "@tiptap/core";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import * as Y from "yjs";

import type { SourceAnnotation } from "#lib/editor/source-annotations.ts";

import {
  setSourceAnnotations,
  SourceAnnotations,
  sourceAnnotationsPluginKey,
} from "./annotations";
import { SourceBinding } from "./binding";
import { latexFormat } from "./formats";
import { latexSchema } from "./latex/schema";

describe("SourceAnnotations", () => {
  test("maps source-offset comment and suggestion annotations through SourceBinding without changing source", () => {
    const source = "\\section{Intro}\nHello \\textbf{world} today.\n";
    const doc = new Y.Doc();
    const text = doc.getText("source");
    text.insert(0, source);

    const box: { binding?: SourceBinding } = {};
    const extension = SourceAnnotations.configure({
      getBinding: () => box.binding,
      getSourceText: () => text.toString(),
    });
    const plugins = extension.config.addProseMirrorPlugins!.call({
      name: extension.name,
      options: extension.options,
      storage: {},
      editor: {} as Editor,
      type: null,
      parent: undefined,
    });

    const parsed = latexFormat.parse(source, latexSchema);
    let state = EditorState.create({ doc: parsed, plugins });
    const fakeEditor = {
      get state() {
        return state;
      },
      get schema() {
        return state.schema;
      },
      isDestroyed: false,
      view: {
        composing: false,
        dispatch(tr: Transaction) {
          state = state.apply(tr);
        },
      },
      on() {},
      off() {},
    };
    const binding = new SourceBinding(
      fakeEditor as unknown as Editor,
      { doc, text },
      latexFormat,
      800,
      source,
      0,
    );
    box.binding = binding;

    const worldFrom = source.indexOf("world");
    const todayFrom = source.indexOf("today");
    const items: SourceAnnotation[] = [
      {
        id: "c-1",
        kind: "comment",
        from: worldFrom,
        to: worldFrom + "world".length,
        selected: false,
      },
      {
        id: "s-1",
        kind: "suggestion",
        from: todayFrom,
        to: todayFrom + "today".length,
        selected: true,
        replacement: "tomorrow",
      },
    ];

    state = state.apply(setSourceAnnotations(state.tr, () => items));
    const decorations = sourceAnnotationsPluginKey.getState(state);

    expect(decorations).toBeDefined();

    const found = decorations!.find();

    // Two inline marks (comment + suggestion) plus one selected suggestion replacement widget.
    expect(found.length).toBe(3);
    expect(text.toString()).toBe(source);

    binding.destroy();
  });
});
