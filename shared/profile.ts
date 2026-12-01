import type { Profile } from "./types.js";

export function mergeProfile(defaults: Profile, stored?: Partial<Profile>): Profile {
  if (!stored) return defaults;

  const isCurrentVersion = stored.schemaVersion === defaults.schemaVersion;
  const storedExperience = stored.experience || [];
  const customExperience = storedExperience.filter(saved =>
    !defaults.experience.some(base =>
      base.company.toLowerCase() === saved.company.toLowerCase()
      && base.title.toLowerCase() === saved.title.toLowerCase()
    )
  );

  return {
    ...defaults,
    ...stored,
    schemaVersion: defaults.schemaVersion,
    contact: { ...defaults.contact, ...stored.contact },
    selfIdentification: defaults.selfIdentification
      ? { ...defaults.selfIdentification, ...stored.selfIdentification }
      : stored.selfIdentification,
    summary: stored.summary || defaults.summary,
    coreStrengths: stored.coreStrengths?.length ? stored.coreStrengths : defaults.coreStrengths,
    skillGroups: stored.skillGroups?.length ? stored.skillGroups : defaults.skillGroups,
    experience: isCurrentVersion && storedExperience.length
      ? storedExperience
      : [...defaults.experience, ...customExperience],
    education: stored.education?.length ? stored.education : defaults.education,
    skills: stored.skills?.length ? stored.skills : defaults.skills,
    guardrails: Array.from(new Set([...defaults.guardrails, ...(stored.guardrails || [])]))
  };
}
