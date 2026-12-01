import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";

const edition = process.argv[2];
if (!["api", "chatgpt"].includes(edition)) throw new Error("Use api or chatgpt");
const source = edition === "api" ? "openai-api-edition" : "chatgpt-edition";
const out = path.resolve("dist", edition === "api" ? "openai-api-edition" : "chatgpt-edition");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const f of ["popup.html", "popup.css", "manifest.json"]) fs.copyFileSync(`${source}/${f}`, `${out}/${f}`);
await build({
  entryPoints: [`${source}/background.ts`, `${source}/content.ts`, `${source}/popup.ts`],
  bundle: true, format: "iife", target: "chrome114",
  outdir: out, entryNames: "[name]", sourcemap: false
});
fs.mkdirSync(`${out}/shared`, {recursive:true});
fs.copyFileSync("shared/profile.json", `${out}/shared/profile.json`);
console.log(`Built ${out}`);
