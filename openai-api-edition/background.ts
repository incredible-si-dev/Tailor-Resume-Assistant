import { documentPrompt, answersPrompt } from "../shared/prompts.js";
import { makeDocx } from "../shared/docx.js";
import { parseJsonLoose, extractAnswerList } from "../shared/json.js";
import type { Profile, JobRecord, FormField } from "../shared/types.js";

async function getLocal<T>(key:string):Promise<T> {
  const data = await chrome.storage.local.get(key);
  return data[key] as T;
}

function friendlyApiError(status:number, body:string, model:string):string {
  let code = "";
  try {
    const data: unknown = JSON.parse(body);
    if (typeof data === "object" && data !== null && "error" in data) {
      const error = data.error;
      if (typeof error === "object" && error !== null) {
        if ("code" in error && typeof error.code === "string") code = error.code;
        else if ("type" in error && typeof error.type === "string") code = error.type;
      }
    }
  } catch { /* ignore non-JSON error bodies */ }
  if (status === 401) {
    const codeDetail = code ? `, ${code}` : "";
    return `OpenAI rejected the saved API key (401${codeDetail}). Replace it with a valid key from the OpenAI API platform, click Save settings, then Test API connection. A ChatGPT password or subscription is not an API key. The key is not shown here.`;
  }
  if (status === 403) return `The API key was recognized, but this project is not allowed to perform this request (403). Check project permissions and model access for ${model}.`;
  if (status === 404) return `The requested model or API endpoint was not found (404). Check the model name: ${model}.`;
  if (status === 429) return "OpenAI returned a usage or rate-limit error (429). Check the project's billing, quota, and rate limits.";
  return `OpenAI API request failed (HTTP ${status}${code ? `, ${code}` : ""}). Check the model name and project permissions, then try the connection test again.`;
}

function sanitizeApiKey(raw: string): string {
  return (raw || "")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .replace(/^Bearer\s+/i, "")
    .replace(/\s+/g, "");
}

async function openAIRequest(prompt:string, testOnly=false):Promise<string> {
  const storedKey = await getLocal<string>("apiKey");
  const apiKey = sanitizeApiKey(storedKey || "");
  const model = ((await getLocal<string>("model")) || "gpt-4.1-mini").trim();
  if (!apiKey) throw new Error("Add your OpenAI API key and click Save settings first.");
  if (!/^sk-[A-Za-z0-9_-]+$/.test(apiKey)) {
    const prefix = apiKey.startsWith("sk-proj-") ? "sk-proj-"
      : apiKey.startsWith("sk-svcacct-") ? "sk-svcacct-"
      : apiKey.startsWith("sk-") ? "sk-" : "other";
    throw new Error(`The saved value does not look like an OpenAI API key (prefix ${prefix}, length ${apiKey.length}). Re-paste the full key, save, then test again.`);
  }
  if (!model) throw new Error("Enter a model name first.");

  const messages = testOnly
    ? [{role:"user", content:"Reply with the single word OK."}]
    : [{role:"system",content:"Return only valid JSON. Follow user constraints exactly."},{role:"user",content:prompt}];
  const payload:any = { model, messages };
  if (!testOnly) {
    payload.temperature = 0.2;
    payload.response_format = {type:"json_object"};
  } else {
    payload.max_completion_tokens = 8;
  }

  let response:Response;
  try {
    response = await fetch("https://api.openai.com/v1/chat/completions", {
      method:"POST",
      headers:{"Content-Type":"application/json","Authorization":`Bearer ${apiKey}`},
      body:JSON.stringify(payload)
    });
  } catch {
    throw new Error("Could not reach api.openai.com. Check your internet connection and Edge extension permissions.");
  }
  if (!response.ok) {
    const body = await response.text();
    throw new Error(friendlyApiError(response.status, body, model));
  }
  const data = await response.json();
  return data.choices?.[0]?.message?.content || "{}";
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async()=>{
    try {
      if (msg.type === "TEST_API") {
        await openAIRequest("", true);
        const model = ((await getLocal<string>("model")) || "gpt-4.1-mini").trim();
        sendResponse({ok:true,message:`Connection successful. The API key was accepted and model ${model} responded.`});
        return;
      }
      const profile = await getLocal<Profile>("profile");
      if (msg.type === "GENERATE") {
        const job = msg.job as JobRecord;
        const parsed = parseJsonLoose(await openAIRequest(documentPrompt(profile, job))) as any;
        if (!parsed?.resumeMarkdown || !parsed?.coverLetterMarkdown) throw new Error("The model response was missing the resume or cover letter. Try again.");
        const resume = await makeDocx("Resume", parsed.resumeMarkdown, "resume");
        const cover = await makeDocx("Cover Letter", parsed.coverLetterMarkdown, "cover");
        const toData = async (b:Blob) => {
          const buf = await b.arrayBuffer(); let binary = "";
          new Uint8Array(buf).forEach(x=>binary+=String.fromCharCode(x));
          return `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${btoa(binary)}`;
        };
        sendResponse({ok:true,resumeMarkdown:parsed.resumeMarkdown,coverLetterMarkdown:parsed.coverLetterMarkdown,
          resumeData:await toData(resume),coverData:await toData(cover)});
        return;
      }
      if (msg.type === "ANSWERS") {
        const job = msg.job as JobRecord, fields = msg.fields as FormField[];
        const answers = extractAnswerList(parseJsonLoose(await openAIRequest(answersPrompt(profile, job, fields))));
        if (!answers.length) throw new Error("The model returned no field answers. Try again.");
        sendResponse({ok:true,answers}); return;
      }
      sendResponse({ok:false,error:"Unknown request"});
    } catch(e) { sendResponse({ok:false,error:e instanceof Error ? e.message : "Unexpected extension error."}); }
  })();
  return true;
});
