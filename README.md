# Agent Job Application Assistant (MVP)

Two separately buildable Microsoft Edge Manifest V3 extensions:
- `openai-api-edition`: calls the OpenAI API using an API key you enter locally.
- `chatgpt-edition`: creates a prompt, copies it, and opens ChatGPT for you to run manually. It does **not** access ChatGPT's private session or subscription as an API.

Both editions share the same local browser storage schema and content-script functionality.

## Requirements
- Node.js 20+
- Microsoft Edge
- An OpenAI API key for the API edition (API billing is separate from a ChatGPT subscription)

## Build
From this directory:

```bash
npm install
npm run build:api
npm run build:chatgpt
```

Load either generated folder in Edge:
1. Open `edge://extensions`
2. Enable **Developer mode**
3. Choose **Load unpacked**
4. Select `dist/openai-api-edition` or `dist/chatgpt-edition`

If an action cannot connect to the active page, the extension attempts to inject its content script automatically. Refresh the page and check the extension's site access if it still fails. Browser-internal pages and extension-store pages cannot be accessed.

## MVP workflow
1. Open a job posting in Edge.
2. Click the extension and choose **Capture job**.
3. Review/edit the captured job description.
4. Generate a complete tailored resume and cover letter using the saved career profile.
5. Download each as a professionally formatted `.docx`.
6. On an application form, scan required fields. The API edition generates and fills answers automatically. The ChatGPT edition copies a prompt based on your saved profile; paste ChatGPT's JSON response back into the extension and choose **Autofill required fields from ChatGPT answers**. Text fields, dropdowns, and matching radio options are supported; checkboxes and sensitive declarations stay manual.

The extension intentionally does not submit applications, click final submit buttons, agree to legal declarations, or select SMS/marketing consent automatically.

## Local data and privacy
- Career profile, settings, and application history are stored in `chrome.storage.local` (Edge supports the Chromium extension API).
- The OpenAI API key is stored locally in extension storage. For stronger security, use a dedicated key with usage limits and remove it when finished.
- In the API edition, job/profile/question content is sent to OpenAI only when you request generation or answer suggestions.
- In the ChatGPT edition, the extension copies a prompt and opens ChatGPT; you paste/run it yourself. It does not scrape ChatGPT pages or automate ChatGPT's UI.
- Generated files are downloaded through the browser's download manager.
- This MVP has no external database or hosted backend.

## Important limitations
- Job and form extraction is heuristic. Review all captured content and every proposed answer.
- Complex Workday/iCIMS/Greenhouse forms, custom widgets, shadow DOM, and multi-step applications may need site-specific adapters.
- The included starter profile is based on facts supplied in the project conversation. Review it carefully before applying.
- The sample career profile is editable in `shared/profile.json`; do not add sensitive data you do not want stored in the browser.
- The resume profile includes contact details, summary, skills, every role, and education from the supplied resume template. Review and update it before generating application documents.

## Project structure
- `shared/`: types, prompt construction, document generation, extraction/fill helpers
- `openai-api-edition/`: API-backed background worker and extension UI
- `chatgpt-edition/`: ChatGPT prompt handoff background worker and extension UI
- `scripts/`: build script


### API edition troubleshooting (updated)
Open the extension popup, paste the complete API key, click **Save settings**, then click **Test API connection**. The test sends a small request to the same Chat Completions endpoint and selected model used for generation. It does not display or log the key. A successful test confirms that the key, endpoint, and selected model work together from the extension. API usage is billed to the key owner's OpenAI project.

If the test returns **401**, replace the saved key with a valid key from the OpenAI API platform. A ChatGPT password or subscription is not an API key. The extension includes OpenAI's error code when available, but never displays the key itself.
