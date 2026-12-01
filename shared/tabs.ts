import type { FillResult, FormField } from "./types.js";

type Frames<T> = Array<{ frameId: number; result?: T }>;

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw Error("No active tab");
  return tab;
}

async function runInFrames<T>(tabId: number, name: string, arg?: unknown): Promise<Frames<T>> {
  // (Re)install the page API in every frame; safe if the content script is already there.
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["content.js"] });
  return await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: (n: string, a: unknown) => (globalThis as any).__aja?.[n]?.(a),
    args: [name, arg ?? null]
  }) as Frames<T>;
}

/** Page access for the popup: runs the request in all frames of the active tab and merges the answers. */
export async function sendTab(msg: { type: string; fields?: FormField[] }): Promise<any> {
  const tab = await activeTab();
  if (!/^https?:\/\//i.test(tab.url || "")) {
    throw Error("The extension cannot access this page. Open a regular website and try again.");
  }
  if (msg.type === "EXTRACT_JOB") {
    const frames = await runInFrames<{ title: string; company: string; description: string; url: string }>(tab.id!, "extractJob");
    const jobs = frames.map(f => f.result).filter((r): r is NonNullable<typeof r> => Boolean(r));
    if (!jobs.length) throw Error("Nothing could be read from this page.");
    const best = jobs.reduce((a, b) => (b.description.length > a.description.length ? b : a));
    const top = frames.find(f => f.frameId === 0)?.result;
    return {
      ...best,
      title: best.title || top?.title || "",
      company: best.company || top?.company || "",
      url: top?.url || best.url
    };
  }
  if (msg.type === "SCAN_FORM") {
    const frames = await runInFrames<FormField[]>(tab.id!, "scanForm");
    return frames.flatMap(f => f.result || []);
  }
  if (msg.type === "FILL_FIELDS") {
    const fields = msg.fields || [];
    const frames = await runInFrames<{ result: FillResult; notFound: string[] }>(tab.id!, "fillFields", fields);
    const answered = frames.map(f => f.result).filter((r): r is NonNullable<typeof r> => Boolean(r));
    const total: FillResult = {
      filled: 0, needsConfirmation: 0, missingAnswer: 0, missing: 0,
      unavailable: 0, unsupported: 0, unmatchedOption: 0
    };
    for (const r of answered) {
      for (const key of Object.keys(total) as Array<keyof FillResult>) {
        if (key !== "missing") total[key] += r.result[key];
      }
    }
    total.missing = fields.filter(f => answered.every(r => r.notFound.includes(f.id))).length;
    return total;
  }
  throw Error(`Unknown request: ${msg.type}`);
}
