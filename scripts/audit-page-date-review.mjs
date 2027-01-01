// PR safeguard: every changed, sitemap-eligible Astro page needs a lastmod edit or a
// route-specific documented non-material decision in page-date-review-exceptions.json.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const baseRef = process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : 'origin/main';
try {
  execFileSync('git', ['rev-parse', '--verify', `${baseRef}^{commit}`], { stdio: 'ignore' });
} catch {
  console.log(`Page-date review skipped: ${baseRef} is unavailable (local shallow checkout).`);
  process.exit(0);
}

const changed = execFileSync('git', ['diff', '--name-only', `${baseRef}...HEAD`, '--', 'src/pages'], { encoding: 'utf8' })
  .split(/\r?\n/).filter(path => path.endsWith('.astro'));
if (!changed.length) {
  console.log('Page-date review passed: no Astro page sources changed.');
  process.exit(0);
}
const sourceDates = JSON.parse(readFileSync(new URL('../src/data/page-dates.json', import.meta.url), 'utf8'));
const exceptions = JSON.parse(readFileSync(new URL('../src/data/page-date-review-exceptions.json', import.meta.url), 'utf8'));
const sitemap = readFileSync(new URL('../dist/sitemap-0.xml', import.meta.url), 'utf8');
const eligible = new Set([...sitemap.matchAll(/<loc>https:\/\/walstack\.io([^<]*)<\/loc>/g)].map(match => match[1] || '/'));
const routeFor = file => {
  const stem = file.replace(/^src\/pages\//, '').replace(/\.astro$/, '').replace(/(?:^|\/)index$/, '');
  return `/${stem}`.replace(/\/$/, '') || '/';
};
const failures = [];
const dateInTimezone = value => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const get = type => parts.find(part => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};
for (const file of changed) {
  const route = routeFor(file);
  if (!eligible.has(route)) continue;
  const lastChangedAt = execFileSync('git', ['log', '-1', '--format=%cI', 'HEAD', '--', file], { encoding: 'utf8' }).trim();
  const sourceChangeDate = lastChangedAt ? dateInTimezone(new Date(lastChangedAt)) : '';
  if (sourceDates[route] && sourceDates[route] >= sourceChangeDate) continue;
  const reason = exceptions[route];
  if (typeof reason === 'string' && reason.trim().length >= 20) continue;
  failures.push(`${route}: set lastmod to the source change's Asia/Kolkata date or later, or add a specific >=20-character non-material reason to src/data/page-date-review-exceptions.json`);
}
assert.equal(failures.length, 0, `Page-date review required for changed sitemap pages:\n${failures.join('\n')}`);
console.log(`Page-date review passed: ${changed.length} changed Astro source(s), ${eligible.size} sitemap routes checked against Asia/Kolkata commit dates.`);
