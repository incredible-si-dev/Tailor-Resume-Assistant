import type { FillResult, FormField } from "./types.js";

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

// ---------------------------------------------------------------- job extraction

function htmlToText(html: string) {
  const div = document.createElement("div");
  div.innerHTML = html;
  return (div.innerText || div.textContent || "").trim();
}

function jsonLdJob(): { title: string; company: string; description: string } | null {
  for (const script of Array.from(document.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      const parsed = JSON.parse(script.textContent || "null");
      const queue: unknown[] = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (queue.length) {
        const node = queue.shift() as Record<string, any> | null;
        if (!node || typeof node !== "object") continue;
        if (Array.isArray(node["@graph"])) queue.push(...node["@graph"]);
        const type = node["@type"];
        if (type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"))) {
          const org = node.hiringOrganization;
          return {
            title: String(node.title || ""),
            company: String(typeof org === "string" ? org : org?.name || ""),
            description: htmlToText(String(node.description || ""))
          };
        }
      }
    } catch { /* ignore malformed JSON-LD */ }
  }
  return null;
}

export function extractJob() {
  const ld = jsonLdJob();
  const title = ld?.title || document.querySelector("h1")?.textContent?.trim()
    || document.title.split(/[|\-–—]/)[0].trim();
  const selectors = [
    '[class*="job-description"]', '[id*="job-description"]', '[class*="jobDescription"]',
    '[data-testid*="description"]', '[class*="description"]', '[id*="description"]',
    '[class*="posting"]', "article", "main"
  ];
  let description = ld?.description || "";
  if (description.length < 300) {
    for (const selector of selectors) {
      const text = (document.querySelector<HTMLElement>(selector)?.innerText || "").trim();
      if (text.length > description.length) description = text;
      if (description.length > 800) break;
    }
  }
  if (description.length < 300) description = (document.body?.innerText || "").trim();
  const company = ld?.company
    || document.querySelector('meta[property="og:site_name"]')?.getAttribute("content")?.trim()
    || document.querySelector('[class*="company"], [data-testid*="company"]')?.textContent?.trim()
    || "";
  return { title, company, description: description.slice(0, 30000), url: location.href };
}

// ---------------------------------------------------------------- form scanning

const SKIP_TYPES = new Set(["hidden", "submit", "button", "reset", "image", "file", "password", "checkbox", "color", "range"]);
const MAX_FIELDS = 60;

function clean(text: string) {
  return text.replace(/\s+/g, " ").replace(/\s*\*+\s*$/, "").replace(/\(required\)/i, "").trim().slice(0, 200);
}

function visible(el: Element) {
  if (el.closest('[hidden], [aria-hidden="true"]')) return false;
  const style = getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

// ---- shadow DOM: web-component forms (e.g. SmartRecruiters <spl-input>/<spl-textarea>) keep their
// real <input>/<textarea> inside shadow roots, which document.querySelectorAll never reaches.

function shadowOf(el: Element): ShadowRoot | null {
  const dom = (globalThis as any).chrome?.dom;
  try {
    return (dom?.openOrClosedShadowRoot?.(el) as ShadowRoot | undefined) || el.shadowRoot || null;
  } catch {
    return el.shadowRoot || null;
  }
}

/** querySelectorAll that also searches every shadow root, in document order. */
function deepQueryAll<T extends Element>(selector: string, root: Document | ShadowRoot | Element = document): T[] {
  const out: T[] = [];
  for (const el of Array.from(root.querySelectorAll("*"))) {
    if (el.matches(selector)) out.push(el as T);
    const shadow = shadowOf(el);
    if (shadow) out.push(...deepQueryAll<T>(selector, shadow));
  }
  return out;
}

/** Parent element, stepping out of a shadow root to its host. */
function parentOf(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

/** Label text set on the web component that hosts this control (<spl-input label="LinkedIn">). */
function hostLabel(el: Element): string {
  let root = el.getRootNode();
  for (let depth = 0; root instanceof ShadowRoot && depth < 3; depth++) {
    const host = root.host;
    const text = host.getAttribute("label") || host.getAttribute("aria-label") || host.getAttribute("placeholder");
    if (text?.trim()) return text;
    root = host.getRootNode();
  }
  return "";
}

function rawLabel(el: Control): string {
  const parts: string[] = [];
  if (el.labels?.length) parts.push(Array.from(el.labels).map(l => l.innerText || l.textContent || "").join(" "));
  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const scope = el.getRootNode() as Document | ShadowRoot;
    parts.push(labelledBy.split(/\s+/).map(id =>
      (scope.getElementById?.(id) || document.getElementById(id))?.textContent || "").join(" "));
  }
  const aria = el.getAttribute("aria-label");
  if (aria) parts.push(aria);
  if (parts.join("").trim()) return parts.join(" ");
  const fromHost = hostLabel(el);
  if (fromHost) return fromHost;

  // Walk up a few ancestors looking for a label/legend/heading-like element that is not the control itself.
  let node: Element | null = parentOf(el);
  for (let depth = 0; node && depth < 5; depth++, node = parentOf(node)) {
    const candidate = Array.from(node.querySelectorAll<HTMLElement>(
      'label, legend, [class*="label" i], [class*="question" i], [class*="title" i]'
    )).find(c => !c.contains(el) && (c.innerText || "").trim() && !c.querySelector("input, select, textarea"));
    if (candidate) {
      const group = candidate.innerText || candidate.textContent || "";
      const hint = (el.getAttribute("placeholder") || "").trim();
      // Several inputs can sit under one label (Address -> street / city / state / postal): keep both.
      return hint && normalized(hint) !== normalized(clean(group)) ? `${clean(group)} – ${hint}` : group;
    }
  }
  return el.getAttribute("placeholder") || el.getAttribute("name") || el.id || "";
}

function labelFor(el: Control): string {
  return clean(rawLabel(el)) || el.getAttribute("placeholder") || el.getAttribute("name") || el.id || "";
}

function isRequired(el: Control): boolean {
  if (el.required || el.getAttribute("aria-required") === "true") return true;
  if (/\*|\brequired\b/i.test(rawLabel(el))) return true;
  let node: Element | null = el;
  for (let depth = 0; node && depth < 4; depth++, node = parentOf(node)) {
    if (/\brequired\b/i.test(typeof node.className === "string" ? node.className : "")) return true;
    if (node.getAttribute("aria-required") === "true") return true;
    if (node.tagName.includes("-") && node.hasAttribute("required") && node.getAttribute("required") !== "false") return true;
  }
  return false;
}

function radioLabel(radio: HTMLInputElement) {
  return clean(radio.labels?.[0]?.innerText || radio.getAttribute("aria-label")
    || radio.closest("label")?.textContent || radio.value || "");
}

function normalized(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function allControls(): Control[] {
  return deepQueryAll<Control>("input, textarea, select");
}

export function scanForm(): FormField[] {
  const els = allControls();
  const fields: FormField[] = [];
  const seenRadios = new Set<HTMLInputElement>();

  for (const el of els) {
    if (fields.length >= MAX_FIELDS) break;
    if (el.disabled) continue;

    if (el instanceof HTMLInputElement && (el.type === "radio" || el.type === "checkbox")) {
      if (seenRadios.has(el)) continue;
      if (el.closest('[hidden], [aria-hidden="true"]')) continue;
      let group: HTMLInputElement[];
      let container: Element | null = el.closest('fieldset, [role="radiogroup"], [role="group"], .form-group');
      if (el.type === "radio") {
        group = el.name
          ? els.filter((c): c is HTMLInputElement => c instanceof HTMLInputElement && c.type === "radio"
            && c.name === el.name && c.form === el.form)
          : [el];
      } else {
        // Some sites (e.g. JazzHR/applytojob) render Yes/No questions as checkboxes with separate names.
        // Treat 2+ checkboxes sharing one question container as a single-choice group; lone checkboxes
        // (consents, "I agree") stay manual.
        container = container || el.parentElement?.parentElement || null;
        group = container
          ? Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
          : [el];
        if (group.length < 2) { seenRadios.add(el); continue; }
      }
      group.forEach(r => seenRadios.add(r));
      if (group.some(r => r.checked)) continue;
      const id = `aja-radio-${crypto.randomUUID()}`;
      group.forEach(r => r.setAttribute("data-job-assistant-radio-group", id));
      const options = group.map(radioLabel).filter(Boolean);
      let legend = el.closest("fieldset")?.querySelector("legend")?.textContent
        || el.closest('[role="radiogroup"]')?.getAttribute("aria-label")
        || el.closest('[role="radiogroup"]')?.getAttribute("aria-labelledby")?.split(/\s+/)
          .map(i => document.getElementById(i)?.textContent || "").join(" ");
      if (!legend && container) {
        legend = Array.from(container.querySelectorAll<HTMLElement>("label, legend, .control-label"))
          .find(l => !l.querySelector("input") && !l.classList.contains("checkbox") && (l.textContent || "").trim())
          ?.textContent || "";
      }
      fields.push({
        id, label: clean(legend || "") || labelFor(el) || options.join(" / "), type: "radio",
        required: group.some(isRequired) || /\*|required/i.test(String(legend || "")), options, value: ""
      });
      continue;
    }

    if (el instanceof HTMLInputElement && SKIP_TYPES.has(el.type)) continue;
    if (!visible(el)) continue;
    if (el instanceof HTMLSelectElement ? el.selectedIndex > 0 && el.value : el.value) continue; // already filled

    const id = `aja-field-${crypto.randomUUID()}`;
    el.setAttribute("data-job-assistant-field-id", id);
    fields.push({
      id, label: labelFor(el),
      type: el instanceof HTMLSelectElement ? "select" : (el as HTMLInputElement).type || el.tagName.toLowerCase(),
      required: isRequired(el),
      options: el instanceof HTMLSelectElement
        ? Array.from(el.options).map(o => o.text.trim()).filter(Boolean) : [],
      value: ""
    });
  }
  return fields;
}

// ---------------------------------------------------------------- filling

const manualChoicePattern = /\b(consent|agree|certif(?:y|ication)|attest|acknowledge|signature|sms|marketing|privacy|sexual|pronoun)\b/i;
const supportedInputTypes = new Set(["text", "email", "tel", "url", "search", "number", "date", "month", "week", "time", "datetime-local", ""]);

function dispatchValueChange(el: Control, value: string) {
  const prototype = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  // composed: true lets the events cross shadow boundaries so a web component's host (and the
  // framework form bound to it) sees the change, like a real keystroke would.
  const opts = { bubbles: true, composed: true };
  el.dispatchEvent(new FocusEvent("focus", { composed: true }));
  el.dispatchEvent(new FocusEvent("focusin", opts));
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new InputEvent("input", { ...opts, inputType: "insertText", data: value }));
  el.dispatchEvent(new Event("change", opts));
  el.dispatchEvent(new FocusEvent("blur", { composed: true }));
  el.dispatchEvent(new FocusEvent("focusout", opts));
}

// Phone country/dial code pickers always get the US code "+1".
const dialCodeLabel = /\b(country|dial(?:ing)?|calling)\s*code\b|\b(phone|mobile|tel(?:ephone)?)\b.*\b(country|code|prefix)\b|\b(country|code|prefix)\b.*\b(phone|mobile|tel(?:ephone)?)\b/i;
const dialCodeTextLabel = /^\W*(?:(?:phone|mobile|tel(?:ephone)?)\s+)?(?:country|dial(?:ing)?|calling)\s*code\W*$/i;
const hasPlusOne = (s: string) => /\+\s?1(?![\d-])/.test(s);

function isDialCodeSelect(label: string, options: Array<{ text: string; value: string }>): boolean {
  if (/\barea\s*code\b/i.test(label)) return false;
  const withCodes = options.filter(o => /\+\s?\d/.test(`${o.text} ${o.value}`)).length;
  return withCodes >= 3 || dialCodeLabel.test(label);
}

/** Index of the "+1" option, preferring the United States entry. -1 if there is none. */
function usDialIndex(options: Array<{ text: string; value: string }>): number {
  const both = (o: { text: string; value: string }) => `${o.text} ${o.value}`;
  const candidates = options
    .map((o, i) => ({ o, i }))
    .filter(({ o }) => hasPlusOne(both(o)) || o.value.trim() === "1");
  if (!candidates.length) return -1;
  const us = candidates.find(({ o }) =>
    /\b(united states|usa|us)\b/i.test(both(o)) && !/minor|outlying|virgin/i.test(both(o)));
  const bare = candidates.find(({ o }) => /^\+\s?1$/.test(o.text.trim()));
  return (us || bare || candidates[0]).i;
}

/** Best option index for an answer: exact, then prefix, then containment, then yes/no. -1 if none. */
function matchOption(options: Array<{ text: string; value: string }>, answer: string): number {
  const a = normalized(answer);
  if (!a) return -1;
  const norm = options.map(o => ({ text: normalized(o.text), value: normalized(o.value) }));
  let i = norm.findIndex(o => o.text === a || o.value === a);
  if (i >= 0) return i;
  i = norm.findIndex(o => o.text && (o.text.startsWith(a) || a.startsWith(o.text)) && o.text.length >= 2);
  if (i >= 0) return i;
  i = norm.findIndex(o => o.text.length >= 3 && (o.text.includes(a) || a.includes(o.text)));
  if (i >= 0) return i;
  const yes = /^yes\b/.test(a), no = /^no\b/.test(a);
  if (yes || no) {
    i = norm.findIndex(o => (yes ? /^yes\b/ : /^no\b/).test(o.text));
    if (i >= 0) return i;
  }
  return -1;
}

function findControl(field: FormField): Control | null {
  const selector = `[data-job-assistant-field-id="${CSS.escape(field.id)}"]`;
  const byId = document.querySelector<Control>(selector) || deepQueryAll<Control>(selector)[0];
  if (byId) return byId;
  // The page may have re-rendered and dropped our marker: fall back to matching by label.
  const target = normalized(field.label);
  if (!target) return null;
  return allControls().find(el =>
    !(el instanceof HTMLInputElement && (SKIP_TYPES.has(el.type) || el.type === "radio"))
    && normalized(labelFor(el)) === target) || null;
}

export function fillFields(fields: FormField[]): { result: FillResult; notFound: string[] } {
  const result: FillResult = {
    filled: 0, needsConfirmation: 0, missingAnswer: 0, missing: 0,
    unavailable: 0, unsupported: 0, unmatchedOption: 0
  };
  const notFound: string[] = [];

  for (const f of fields) {
    const answer = (f.suggestedAnswer || "").trim();
    const isRadio = f.type === "radio";

    let radios: HTMLInputElement[] = [];
    let el: Control | null = null;
    if (isRadio) {
      radios = deepQueryAll<HTMLInputElement>(`[data-job-assistant-radio-group="${CSS.escape(f.id)}"]`);
      if (!radios.length) { notFound.push(f.id); continue; }
    } else {
      el = findControl(f);
      if (!el) { notFound.push(f.id); continue; }
    }

    if (!answer) { if (f.required) result.missingAnswer++; continue; }
    if (answer.toUpperCase() === "NEEDS_USER_CONFIRMATION") { result.needsConfirmation++; continue; }
    if (manualChoicePattern.test(`${f.label} ${f.options.join(" ")}`) && (isRadio || f.type === "select")) {
      result.needsConfirmation++; continue;
    }

    if (isRadio) {
      const idx = matchOption(radios.map(r => ({ text: radioLabel(r), value: r.value })), answer);
      if (idx < 0) { result.unmatchedOption++; continue; }
      const radio = radios[idx];
      if (radio.disabled) { result.unavailable++; continue; }
      radio.click(); // click() fires the page's own handlers (React/Vue) reliably
      if (!radio.checked) {
        const checked = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")?.set;
        checked?.call(radio, true);
        radio.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        radio.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
      }
      result.filled++;
      continue;
    }

    const control = el!;
    if (control.disabled || (!(control instanceof HTMLSelectElement) && control.readOnly)) { result.unavailable++; continue; }
    if (control instanceof HTMLInputElement && !supportedInputTypes.has(control.type)) { result.unsupported++; continue; }

    if (control instanceof HTMLSelectElement) {
      const opts = Array.from(control.options).map(o => ({ text: o.text, value: o.value }));
      let idx = isDialCodeSelect(f.label, opts) ? usDialIndex(opts) : -1;
      if (idx < 0) idx = matchOption(opts, answer);
      if (idx < 0) { result.unmatchedOption++; continue; }
      dispatchValueChange(control, control.options[idx].value);
    } else if (dialCodeTextLabel.test(f.label)) {
      dispatchValueChange(control, "+1");
    } else {
      dispatchValueChange(control, answer);
    }
    result.filled++;
  }
  return { result, notFound };
}
