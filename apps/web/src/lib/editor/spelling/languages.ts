import * as v from "valibot";

/**
 * A project's spelling and grammar language as a BCP 47 tag, or `off`. Harper
 * checks English only.
 */
export const spellingLanguages = ["en-US", "en-GB", "en-CA", "off"] as const;
export const spellingLanguageSchema = v.picklist(spellingLanguages);
export type SpellingLanguage = v.InferOutput<typeof spellingLanguageSchema>;
export type SpellingDialect = Exclude<SpellingLanguage, "off">;
export const defaultSpellingLanguage: SpellingLanguage = "en-US";

export const spellingLanguageLabels: Record<SpellingDialect, string> = {
  "en-US": "English (US)",
  "en-GB": "English (UK)",
  "en-CA": "English (Canada)",
};

/**
 * A saved project language. Languages Texfolia no longer checks, such as
 * the French, German and Spanish dictionaries it used to have, turn checking
 * off rather than checking the project as English.
 */
export const storedSpellingLanguage = (value: unknown): SpellingLanguage =>
  value == null
    ? defaultSpellingLanguage
    : v.is(spellingLanguageSchema, value)
      ? value
      : "off";

/** A project's spelling and grammar settings, shared by everyone in it. */
export type SpellingSettings = {
  language: SpellingLanguage;
  /** Whether Harper's grammar rules run as well as spelling. */
  grammar: boolean;
};
