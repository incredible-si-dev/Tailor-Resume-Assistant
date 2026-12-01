/**
 * Saves the tailored documents as
 *   <Edge download folder>/<Company - Title>/Resume.docx
 *   <Edge download folder>/<Company - Title>/Cover_Letter.docx
 * Extensions can only write relative to the browser's download folder, so set Edge's
 * download location to E:\2.HomeProjects\TailedResume\dist\outputs.
 */
function cleanPart(value: string): string {
  return (value || "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "");
}

export function jobFolder(company: string, title: string): string {
  const parts = [cleanPart(company), cleanPart(title)].filter(Boolean);
  const name = (parts.join(" - ") || "Company").slice(0, 80).replace(/[.\s]+$/g, "");
  return name || "Company";
}

async function saveOne(url: string, filename: string): Promise<void> {
  await chrome.downloads.download({ url, filename, conflictAction: "overwrite", saveAs: false });
}

export async function saveDocs(company: string, title: string, resumeData: string, coverData: string): Promise<string> {
  const folder = jobFolder(company, title);
  await saveOne(resumeData, `${folder}/Resume.docx`);
  await saveOne(coverData, `${folder}/Cover_Letter.docx`);
  return folder;
}
