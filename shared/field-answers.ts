import type { FormField } from "./types.js";

type FieldAnswer = {
  fieldId?: unknown;
  label?: unknown;
  answer?: unknown;
  confidence?: unknown;
};

function normalized(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

/** Full https URL, which `type="url"` inputs and most ATS validators require. */
export function fullUrl(value: string): string {
  const v = (value || "").trim();
  if (!v) return "";
  if (/^https?:\/\//i.test(v)) return v;
  return `https://${/^www\./i.test(v) ? "" : "www."}${v.replace(/^\/+/, "")}`;
}

const linkedinLabel = /linked\s*-?\s*in/i;

export type KnownFacts = { linkedin?: string };

/**
 * Fields Kevin always fills, required or optional, regardless of what the AI answered.
 * Only plain text/url inputs; selects and radios ("How did you hear about us? LinkedIn") stay with the AI.
 */
function knownAnswer(field: FormField, facts: KnownFacts): string {
  if (field.type === "select" || field.type === "radio" || field.type === "textarea") return "";
  if (facts.linkedin && linkedinLabel.test(field.label) && !/\b(hear|source|referr|find)\b/i.test(field.label)) {
    return fullUrl(facts.linkedin);
  }
  return "";
}

export function attachFieldAnswers(fields: FormField[], answers: unknown[], facts: KnownFacts = {}): FormField[] {
  const candidates = answers.filter((value): value is FieldAnswer =>
    typeof value === "object" && value !== null
  );
  return fields.map(field => {
    const known = knownAnswer(field, facts);
    if (known) return { ...field, suggestedAnswer: known, confidence: "high" };
    let answer = candidates.find(candidate => candidate.fieldId === field.id);
    if (!answer) {
      const labelMatches = candidates.filter(candidate =>
        typeof candidate.label === "string"
        && normalized(candidate.label) === normalized(field.label)
      );
      if (labelMatches.length === 1) answer = labelMatches[0];
    }
    if (typeof answer?.answer !== "string") return field;
    return {
      ...field,
      suggestedAnswer: answer.answer,
      confidence: typeof answer.confidence === "string" ? answer.confidence : undefined
    };
  });
}
