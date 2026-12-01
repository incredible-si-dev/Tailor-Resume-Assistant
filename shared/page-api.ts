import { extractJob, scanForm, fillFields } from "./content.js";
import type { FormField } from "./types.js";

// Exposed in the content script's isolated world so the popup can call it in every frame
// (chrome.scripting.executeScript with allFrames) and merge the results.
export function installPageApi() {
  (globalThis as any).__aja = {
    extractJob: () => extractJob(),
    scanForm: () => scanForm(),
    fillFields: (fields: FormField[]) => fillFields(fields)
  };
}
