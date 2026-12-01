// Tolerant JSON parsing for model/ChatGPT output (code fences, prose around the JSON, etc.).
export function parseJsonLoose(text: string): unknown {
  const raw = (text || "").trim();
  try { return JSON.parse(raw); } catch { /* fall through */ }
  const unfenced = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try { return JSON.parse(unfenced); } catch { /* fall through */ }
  const starts = [unfenced.indexOf("["), unfenced.indexOf("{")].filter(i => i >= 0).sort((a, b) => a - b);
  for (const start of starts) {
    const open = unfenced[start];
    const close = open === "[" ? "]" : "}";
    const end = unfenced.lastIndexOf(close);
    if (end > start) {
      try { return JSON.parse(unfenced.slice(start, end + 1)); } catch { /* try next */ }
    }
  }
  throw new Error("Could not read the response as JSON. Paste only the JSON that ChatGPT returned.");
}

// Accepts [..], {"answers":[..]}, or an object wrapping any array of answer objects.
export function extractAnswerList(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (typeof data === "object" && data !== null) {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.answers)) return obj.answers;
    const firstArray = Object.values(obj).find(Array.isArray);
    if (firstArray) return firstArray as unknown[];
  }
  return [];
}
