import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const markdown = readFileSync(join(root, "docs/USER_GUIDE_FA.md"), "utf8");
const escapeHtml = (value) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const inline = (value) =>
  escapeHtml(value)
    .replace(/`([^`]+)`/g, '<code dir="ltr">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

const body = [];
let list = null;
const closeList = () => {
  if (list) body.push(`</${list}>`);
  list = null;
};
for (const line of markdown.split(/\r?\n/)) {
  if (!line.trim()) {
    closeList();
    continue;
  }
  const heading = line.match(/^(#{1,3})\s+(.+)$/);
  if (heading) {
    closeList();
    const level = heading[1].length;
    body.push(`<h${level}>${inline(heading[2])}</h${level}>`);
    continue;
  }
  const bullet = line.match(/^[-*]\s+(.+)$/);
  const numbered = line.match(/^\d+\.\s+(.+)$/);
  if (bullet || numbered) {
    const kind = bullet ? "ul" : "ol";
    if (list !== kind) {
      closeList();
      body.push(`<${kind}>`);
      list = kind;
    }
    body.push(`<li>${inline((bullet ?? numbered)[1])}</li>`);
    continue;
  }
  closeList();
  body.push(`<p>${inline(line.replace(/\s{2,}$/g, ""))}</p>`);
}
closeList();

const html = `<!doctype html>
<html lang="fa" dir="rtl"><head><meta charset="utf-8">
<title>راهنمای کامل کاربر Task Manager</title>
<style>
@page { size: A4; margin: 17mm 17mm 19mm; }
* { box-sizing: border-box; }
body { direction: rtl; text-align: right; color: #20283a; font-family: Tahoma, Arial, sans-serif; font-size: 10.2pt; line-height: 1.78; }
h1 { color: #18284a; font-size: 25pt; line-height: 1.35; margin: 0 0 12pt; padding-bottom: 11pt; border-bottom: 3px solid #536de8; }
h2 { color: #263d75; font-size: 15pt; line-height: 1.5; margin: 20pt 0 7pt; padding-right: 9pt; border-right: 3px solid #7188ee; break-after: avoid; }
h3 { color: #34466d; font-size: 11.5pt; margin: 12pt 0 4pt; break-after: avoid; }
p { margin: 5pt 0 8pt; orphans: 3; widows: 3; }
ul, ol { margin: 4pt 0 10pt; padding-right: 22pt; padding-left: 0; }
li { margin: 2pt 0; padding-right: 2pt; }
strong { color: #18284a; }
code { direction: ltr; unicode-bidi: isolate; display: inline-block; font: 9pt Consolas, monospace; background: #edf1fa; color: #283d75; padding: 0 4px; border-radius: 3px; }
h1 + p { color: #53617b; font-size: 11pt; }
h2:nth-of-type(1) { margin-top: 15pt; }
@media print { a { color: inherit; text-decoration: none; } }
</style></head><body>${body.join("\n")}</body></html>`;

const temp = mkdtempSync(join(tmpdir(), "task-manager-guide-"));
const htmlPath = join(temp, "guide.html");
const pdfPath = join(root, "docs", "راهنمای-کامل-کاربر-Task-Manager.pdf");
writeFileSync(htmlPath, html, "utf8");
const browser =
  process.env.CHROME_PATH ??
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const result = spawnSync(
  browser,
  [
    "--headless",
    "--disable-gpu",
    "--no-pdf-header-footer",
    `--user-data-dir=${join(temp, "profile")}`,
    `--print-to-pdf=${pdfPath}`,
    `file:///${htmlPath.replaceAll("\\", "/")}`,
  ],
  { encoding: "utf8", timeout: 60_000 },
);
rmSync(temp, { recursive: true, force: true });
if (result.error || result.status !== 0) {
  console.error(
    result.stderr || result.error?.message || "Chrome PDF export failed",
  );
  process.exit(result.status ?? 1);
}
console.log(`Created ${pdfPath}`);
