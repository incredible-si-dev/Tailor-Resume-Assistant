import type { FillResult, JobRecord, FormField, Profile } from "../shared/types.js";
import { mergeProfile } from "../shared/profile.js";
import { attachFieldAnswers } from "../shared/field-answers.js";
import { sendTab } from "../shared/tabs.js";
import { saveDocs } from "../shared/save.js";
const $ = (id:string)=>document.getElementById(id) as HTMLInputElement|HTMLTextAreaElement|HTMLButtonElement|HTMLDivElement;
let fields:FormField[]=[];
let job:JobRecord={id:crypto.randomUUID(),company:"",title:"",url:"",description:"",capturedAt:new Date().toISOString()};
function status(s:string){$("status").textContent=s;}
function sanitizeApiKey(raw:string):string {
  return (raw || "")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .replace(/^Bearer\s+/i, "")
    .replace(/\s+/g, "");
}
async function activeTab(){const [t]=await chrome.tabs.query({active:true,currentWindow:true});if(!t?.id)throw Error("No active tab");return t;}
async function init(){
 const d=await chrome.storage.local.get(["apiKey","model","profile","lastJob"]);
 if(d.lastJob){job=d.lastJob;($("company") as HTMLInputElement).value=job.company;($("title") as HTMLInputElement).value=job.title;($("description") as HTMLTextAreaElement).value=job.description;}
 ($("apiKey") as HTMLInputElement).value=d.apiKey||"";
 ($("model") as HTMLInputElement).value=d.model||"gpt-4.1-mini";
 const defaults=await fetch(chrome.runtime.getURL("shared/profile.json")).then(r=>r.json()) as Profile;
 const profile=mergeProfile(defaults,d.profile as Partial<Profile>|undefined);
 if(!d.profile||d.profile.schemaVersion!==profile.schemaVersion)await chrome.storage.local.set({profile});
}
$("save").addEventListener("click",async()=>{const apiKey=sanitizeApiKey(($("apiKey") as HTMLInputElement).value);const model=($("model") as HTMLInputElement).value.trim()||"gpt-4.1-mini";await chrome.storage.local.set({apiKey,model});($("apiKey") as HTMLInputElement).value=apiKey;($("model") as HTMLInputElement).value=model;status("Settings saved locally. API key is stored on this device.");});
$("testApi").addEventListener("click",async()=>{try{const apiKey=sanitizeApiKey(($("apiKey") as HTMLInputElement).value);const model=($("model") as HTMLInputElement).value.trim()||"gpt-4.1-mini";if(!apiKey)throw Error("Paste your API key and click Save settings first.");await chrome.storage.local.set({apiKey,model});status("Testing API connection…");const r=await chrome.runtime.sendMessage({type:"TEST_API"});if(!r?.ok)throw Error(r?.error||"Connection test failed.");status(r.message);}catch(e){status(e instanceof Error?e.message:"Connection test failed.");}});
$("capture").addEventListener("click",async()=>{try{const x=await sendTab({type:"EXTRACT_JOB"});job={...job,...x};($("company") as HTMLInputElement).value=x.company;($("title") as HTMLInputElement).value=x.title;($("description") as HTMLTextAreaElement).value=x.description;await chrome.storage.local.set({lastJob:job});status("Job captured. Review the description before generating.");}catch(e){status(String(e));}});
$("generate").addEventListener("click",async()=>{try{const apiKey=sanitizeApiKey(($("apiKey") as HTMLInputElement).value);const model=($("model") as HTMLInputElement).value.trim()||"gpt-4.1-mini";if(!apiKey)throw Error("Paste your API key and click Save settings first.");await chrome.storage.local.set({apiKey,model});job.company=($("company") as HTMLInputElement).value;job.title=($("title") as HTMLInputElement).value;job.description=($("description") as HTMLTextAreaElement).value;job.url=(await activeTab()).url||"";status("Generating documents…");const r=await chrome.runtime.sendMessage({type:"GENERATE",job});if(!r.ok)throw Error(r.error);const folder=await saveDocs(job.company,job.title,r.resumeData,r.coverData);await chrome.storage.local.set({lastJob:job,latestDrafts:{resume:r.resumeMarkdown,cover:r.coverLetterMarkdown}});status(`Saved ${folder}/Resume.docx and Cover_Letter.docx in your Edge download folder. Review before applying.`);}catch(e){status(String(e));}});
$("scan").addEventListener("click",async()=>{try{const apiKey=sanitizeApiKey(($("apiKey") as HTMLInputElement).value);const model=($("model") as HTMLInputElement).value.trim()||"gpt-4.1-mini";if(!apiKey)throw Error("Paste your API key and click Save settings first.");await chrome.storage.local.set({apiKey,model});job.company=($("company") as HTMLInputElement).value;job.title=($("title") as HTMLInputElement).value;job.description=($("description") as HTMLTextAreaElement).value;status("Scanning form…");fields=await sendTab({type:"SCAN_FORM"});if(!fields.length){renderFields();status("No empty form fields found on the active page (including embedded frames).");return;}status(`Found ${fields.length} fields. Asking OpenAI for answers…`);const r=await chrome.runtime.sendMessage({type:"ANSWERS",job,fields});if(!r.ok)throw Error(r.error);const stored=(await chrome.storage.local.get("profile")).profile as Profile|undefined;fields=attachFieldAnswers(fields,Array.isArray(r.answers)?r.answers:[],{linkedin:stored?.contact?.linkedin});renderFields();const fillResult=await sendTab({type:"FILL_FIELDS",fields});status(fillStatus(fillResult));}catch(e){status(String(e));}});
$("fill").addEventListener("click",async()=>{try{const r=await sendTab({type:"FILL_FIELDS",fields});status(fillStatus(r));}catch(e){status(String(e));}});
function renderFields(){const root=$("formFields");root.innerHTML="";fields.forEach((f,i)=>{const d=document.createElement("div");d.className="field";const l=document.createElement("label");l.textContent=`${f.label}${f.required?" *":""}`;const small=document.createElement("small");small.textContent=`${f.type} · ${f.confidence||"review required"}`;const input=document.createElement("input");input.value=f.suggestedAnswer||"";input.addEventListener("input",()=>fields[i].suggestedAnswer=input.value);d.append(l,small,input);root.append(d);});}
function fillStatus(result:FillResult){const reasons:string[]=[];if(result.missingAnswer)reasons.push(`${result.missingAnswer} had no matched answer`);if(result.needsConfirmation)reasons.push(`${result.needsConfirmation} need your review`);if(result.unmatchedOption)reasons.push(`${result.unmatchedOption} answers did not match an available option`);if(result.missing)reasons.push(`${result.missing} fields were not found; rescan the form`);if(result.unavailable)reasons.push(`${result.unavailable} fields are disabled or read-only`);if(result.unsupported)reasons.push(`${result.unsupported} controls stay manual`);const detail=reasons.length?` ${reasons.join("; ")}.`:"";return result.filled?`Filled ${result.filled} required fields.${detail} Review every field; nothing was submitted.`:`No required fields were filled.${detail||" Check the page and answer JSON, then rescan if the form changed."} Nothing was submitted.`;}
init().catch(e=>status(String(e)));
