import { documentPrompt, answersPrompt } from "../shared/prompts.js";
import type { Profile, JobRecord, FormField } from "../shared/types.js";
async function getLocal<T>(key:string):Promise<T>{const d=await chrome.storage.local.get(key);return d[key] as T;}
chrome.runtime.onMessage.addListener((msg,_sender,sendResponse)=>{
 (async()=>{try{
   const profile=await getLocal<Profile>("profile");
   if(msg.type==="MAKE_PROMPT"){sendResponse({ok:true,prompt:documentPrompt(profile,msg.job)});return;}
   if(msg.type==="MAKE_ANSWER_PROMPT"){sendResponse({ok:true,prompt:answersPrompt(profile,msg.job,msg.fields)});return;}
   sendResponse({ok:false,error:"Unknown request"});
 }catch(e){sendResponse({ok:false,error:String(e)});}})();return true;
});
