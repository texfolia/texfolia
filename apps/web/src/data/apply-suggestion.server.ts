import {
  loadSuggestionForAcceptance,
  type SuggestionAcceptance,
} from "~/data/suggestions.server";

import { applySuggestionReplacement } from "../lib/suggestions/apply";

export async function acceptSuggestion(input: SuggestionAcceptance) {
  const { currentText, thread, suggestedText, saveSource, markAccepted } =
    await loadSuggestionForAcceptance(input);
  const applied = applySuggestionReplacement(
    currentText,
    thread,
    suggestedText,
  );
  if (!applied.ok) {
    throw new Error(
      applied.reason === "ambiguous"
        ? "Could not apply suggestion because the original passage is now ambiguous. Resolve or reject it manually."
        : "Could not apply suggestion because the original passage changed. Resolve or reject it manually.",
    );
  }

  await saveSource(applied.updatedText);
  return markAccepted();
}
