import { makeDocx } from "../shared/docx.js";
import { mergeProfile } from "../shared/profile.js";
import { attachFieldAnswers } from "../shared/field-answers.js";
import { sendTab } from "../shared/tabs.js";
import { saveDocs } from "../shared/save.js";
import { parseJsonLoose, extractAnswerList } from "../shared/json.js";
import type { FillResult, FormField, JobRecord, Profile } from "../shared/types.js";

const $ = (id: string) => document.getElementById(id)!;
let job: JobRecord = {
  id: crypto.randomUUID(), company: "", title: "", url: "", description: "",
  capturedAt: new Date().toISOString()
};
let fields: FormField[] = [];

function status(message: string) {
  $("status").textContent = message;
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw Error("No active tab");
  return tab;
}

async function init() {
  const saved = await chrome.storage.local.get(["profile", "lastJob", "pendingFields"]);
  const defaults = await fetch(chrome.runtime.getURL("shared/profile.json")).then(response => response.json()) as Profile;
  const profile = mergeProfile(defaults, saved.profile as Partial<Profile> | undefined);
  if (!saved.profile || saved.profile.schemaVersion !== profile.schemaVersion) {
    await chrome.storage.local.set({ profile });
  }
  if (saved.lastJob) {
    job = saved.lastJob;
    ($("company") as HTMLInputElement).value = job.company;
    ($("title") as HTMLInputElement).value = job.title;
    ($("description") as HTMLTextAreaElement).value = job.description;
  }
  fields = Array.isArray(saved.pendingFields) ? saved.pendingFields : [];
  renderFields();
}

$("capture").addEventListener("click", async () => {
  try {
    const captured = await sendTab({ type: "EXTRACT_JOB" });
    job = { ...job, ...captured };
    ($("company") as HTMLInputElement).value = job.company;
    ($("title") as HTMLInputElement).value = job.title;
    ($("description") as HTMLTextAreaElement).value = job.description;
    await chrome.storage.local.set({ lastJob: job });
    status("Job captured. Review it.");
  } catch (error) {
    status(String(error));
  }
});

$("prompt").addEventListener("click", async () => {
  try {
    const tab = await activeTab();
    job.company = ($("company") as HTMLInputElement).value;
    job.title = ($("title") as HTMLInputElement).value;
    job.description = ($("description") as HTMLTextAreaElement).value;
    job.url = tab.url || job.url;
    await chrome.storage.local.set({ lastJob: job });
    const result = await chrome.runtime.sendMessage({ type: "MAKE_PROMPT", job });
    if (!result.ok) throw Error(result.error);
    await navigator.clipboard.writeText(result.prompt);
    await chrome.tabs.create({ url: "https://chatgpt.com/" });
    status("Prompt copied. Paste it into ChatGPT, then paste the returned JSON here.");
  } catch (error) {
    status(String(error));
  }
});

$("documents").addEventListener("click", async () => {
  try {
    const data = parseJsonLoose(($("response") as HTMLTextAreaElement).value) as any;
    if (!data.resumeMarkdown || !data.coverLetterMarkdown) {
      throw Error("Response JSON must include resumeMarkdown and coverLetterMarkdown.");
    }
    job.company = ($("company") as HTMLInputElement).value;
    job.title = ($("title") as HTMLInputElement).value;
    job.description = ($("description") as HTMLTextAreaElement).value;
    const resume = await makeDocx("Resume", data.resumeMarkdown, "resume");
    const cover = await makeDocx("Cover Letter", data.coverLetterMarkdown, "cover");
    const folder = await saveDocs(job.company, job.title, await toData(resume), await toData(cover));
    await chrome.storage.local.set({ lastJob: job, latestDrafts: data });
    status(`Saved ${folder}/Resume.docx and Cover_Letter.docx in your Edge download folder. Review before applying.`);
  } catch (error) {
    status(String(error));
  }
});

$("scan").addEventListener("click", async () => {
  try {
    const tab = await activeTab();
    fields = await sendTab({ type: "SCAN_FORM" });
    await chrome.storage.local.set({ pendingFields: fields, pendingFormUrl: tab.url || "" });
    renderFields();
    status(fields.length
      ? `Scanned ${fields.length} required fields. Create a ChatGPT answer prompt next.`
      : "No required fields found on the active page.");
  } catch (error) {
    status(String(error));
  }
});

$("answerPrompt").addEventListener("click", async () => {
  try {
    if (!fields.length) throw Error("Scan required fields on the application page first.");
    const tab = await activeTab();
    job.company = ($("company") as HTMLInputElement).value;
    job.title = ($("title") as HTMLInputElement).value;
    job.description = ($("description") as HTMLTextAreaElement).value;
    job.url = tab.url || job.url;
    await chrome.storage.local.set({
      lastJob: job,
      pendingFields: fields,
      pendingFormUrl: tab.url || ""
    });
    const result = await chrome.runtime.sendMessage({
      type: "MAKE_ANSWER_PROMPT", job, fields
    });
    if (!result.ok) throw Error(result.error);
    await navigator.clipboard.writeText(result.prompt);
    await chrome.tabs.create({ url: "https://chatgpt.com/" });
    status("Answer prompt copied. Ask ChatGPT for JSON, then return to the job form and paste it here.");
  } catch (error) {
    status(String(error));
  }
});

$("fill").addEventListener("click", async () => {
  try {
    if (!fields.length) throw Error("Scan required fields on the application page first.");
    const answers = extractAnswerList(parseJsonLoose(($("answers") as HTMLTextAreaElement).value));
    if (!answers.length) throw Error("ChatGPT's response must contain a JSON list of field answers.");
    const stored = (await chrome.storage.local.get("profile")).profile as Profile | undefined;
    const matched = attachFieldAnswers(fields, answers, { linkedin: stored?.contact?.linkedin });
    if (!matched.some(field => field.suggestedAnswer)) {
      throw Error("No ChatGPT answers matched the scanned field IDs.");
    }
    fields = matched;
    const result = await sendTab({ type: "FILL_FIELDS", fields });
    status(fillStatus(result));
  } catch (error) {
    status(String(error));
  }
});

function renderFields() {
  const list = $("formFields");
  list.replaceChildren(...fields.map(field => {
    const item = document.createElement("li");
    item.textContent = field.label;
    return item;
  }));
}

function fillStatus(result: FillResult) {
  const reasons: string[] = [];
  if (result.missingAnswer) reasons.push(`${result.missingAnswer} had no matched ChatGPT answer`);
  if (result.needsConfirmation) reasons.push(`${result.needsConfirmation} need your review`);
  if (result.unmatchedOption) reasons.push(`${result.unmatchedOption} answers did not match an available option`);
  if (result.missing) reasons.push(`${result.missing} fields were not found; rescan the form`);
  if (result.unavailable) reasons.push(`${result.unavailable} fields are disabled or read-only`);
  if (result.unsupported) reasons.push(`${result.unsupported} controls stay manual`);
  const detail = reasons.length ? ` ${reasons.join("; ")}.` : "";
  return result.filled
    ? `Filled ${result.filled} required fields.${detail} Review the page; nothing was submitted.`
    : `No required fields were filled.${detail || " Check the page and answer JSON, then rescan if the form changed."} Nothing was submitted.`;
}

async function toData(blob: Blob) {
  const buffer = await blob.arrayBuffer();
  let binary = "";
  new Uint8Array(buffer).forEach(value => binary += String.fromCharCode(value));
  return `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${btoa(binary)}`;
}

init().catch(error => status(String(error)));
