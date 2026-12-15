/**
 * A project's spelling and grammar language as a BCP 47 tag, or `off`. Harper
 * checks English only.
 */
export const spellingLanguages = ["en-US", "en-GB", "en-CA", "off"] as const;
export type SpellingLanguage = (typeof spellingLanguages)[number];
export type SpellingDialect = Exclude<SpellingLanguage, "off">;

export const spellingLanguageLabels: Record<SpellingDialect, string> = {
  "en-US": "English (US)",
  "en-GB": "English (UK)",
  "en-CA": "English (Canada)",
};

/** A project's spelling and grammar settings, shared by everyone in it. */
export type SpellingSettings = {
  language: SpellingLanguage;
  /** Whether Harper's grammar rules run as well as spelling. */
  grammar: boolean;
};
