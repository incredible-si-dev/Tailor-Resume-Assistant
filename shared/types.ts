export type Profile = {
  schemaVersion: number;
  fullName: string; headline: string; location: string; citizenship: string;
  contact: { email: string; phone: string; linkedin: string };
  summary: string; coreStrengths: string[];
  skillGroups: Array<{category:string;skills:string[]}>;
  workAuthorization: string; education: Array<{degree:string;school:string;dates:string}>;
  experience: Array<{company:string;location:string;title:string;dates:string;highlights:string[]}>;
  skills: string[]; guardrails: string[];
  address?: {street:string;city:string;state:string;zip:string;country:string};
  requiresSponsorship?: boolean; selfIdentification?: {veteran:string;disability:string;gender:string;hispanicLatino?:string;race?:string};
  baseResumeMarkdown?: string; baseCoverLetterMarkdown?: string;
};
export type JobRecord = {
  id: string; company: string; title: string; url: string; description: string;
  capturedAt: string; resumeMarkdown?: string; coverLetterMarkdown?: string;
};
export type FormField = {
  id: string; label: string; type: string; required: boolean;
  options: string[]; value: string; suggestedAnswer?: string; confidence?: string;
};
export type FillResult = {
  filled: number; needsConfirmation: number; missingAnswer: number; missing: number;
  unavailable: number; unsupported: number; unmatchedOption: number;
};
export type HistoryRecord = { id:string; company:string; title:string; url:string; date:string; status:string };
