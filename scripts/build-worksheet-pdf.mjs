// Regenerates public/downloads/supabase-launch-readiness-worksheet.pdf from the built CSV.
// Run `npm run build` first. Needs Chrome; set CHROME to override its path.
// Also records source and PDF hashes, which scripts/audit-worksheet.mjs uses to detect an outdated PDF.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { worksheetSourceHash } from './worksheet-hash.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const name = 'downloads/supabase-launch-readiness-worksheet';
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const escape = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const [head, ...rows] = readFileSync(join(root, 'dist', `${name}.csv`), 'utf8').trim().split('\r\n')
  .map((line) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1].replace(/""/g, '"')));
const boxes = (options) => options.map((o) => `<span class="box">${o}</span>`).join('');

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Supabase launch-readiness worksheet</title><style>
@page { size:A4 landscape; margin:11mm; }
body { font:9pt/1.35 Arial,sans-serif; color:#111; margin:0; }
h1 { font-size:15pt; margin:0 0 2mm; } p { margin:0 0 2.5mm; }
table { width:100%; border-collapse:collapse; table-layout:fixed; }
th,td { border:1px solid #888; padding:1.6mm 2mm; text-align:left; vertical-align:top; }
thead th { background:#eee; } tr { break-inside:avoid; }
.box { display:block; } .box::before { content:""; display:inline-block; width:2.3mm; height:2.3mm; border:1px solid #333; margin-right:1.5mm; }
.role { color:#444; } .line { display:block; border-bottom:1px solid #888; height:5mm; }
</style></head><body><h1>Supabase launch-readiness worksheet</h1>
<p>Project: ______________________  Release date: ______________  Completed by: ______________________</p>
<table><colgroup><col style="width:20%"><col style="width:14%"><col style="width:22%"><col style="width:11%"><col style="width:12%"><col style="width:21%"></colgroup>
<thead><tr>${head.map((h) => `<th scope="col">${escape(h)}</th>`).join('')}</tr></thead><tbody>
${rows.map(([check, owner, evidence, , , next]) => `<tr><th scope="row">${escape(check)}</th><td><span class="role">${escape(owner)}</span><span class="line"></span></td><td>${escape(evidence)}</td><td>${boxes(['Not started', 'In progress', 'Done'])}</td><td>${boxes(['Ready', 'Hold', 'Mitigate', 'After launch'])}</td><td>${escape(next)}</td></tr>`).join('\n')}
</tbody></table><p style="margin-top:3mm">This worksheet records your team's decisions. It does not test your app. Guide: <a href="https://walstack.io/insights/supabase-production-readiness-review">walstack.io/insights/supabase-production-readiness-review</a></p></body></html>`;

const dir = mkdtempSync(join(tmpdir(), 'worksheet-'));
try {
  const file = join(dir, 'worksheet.html');
  writeFileSync(file, html);
  execFileSync(chrome, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--user-data-dir=${join(dir, 'profile')}`,
    `--print-to-pdf=${join(root, 'public', `${name}.pdf`)}`, pathToFileURL(file).href], { stdio: 'ignore', timeout: 60_000 });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
const pdfSha256 = createHash('sha256').update(readFileSync(join(root, 'public', `${name}.pdf`))).digest('hex');
writeFileSync(join(root, 'src/data/worksheet-pdf-manifest.json'), JSON.stringify({ sourceSha256: worksheetSourceHash(root), pdfSha256 }, null, 2) + '\n');
console.log(`Wrote public/${name}.pdf and its manifest`);
