// PR safeguard: a changed sitemap page needs an explicit lastmod edit or a documented
// route-specific review decision when its date is intentionally unchanged.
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
const baseDates = JSON.parse(execFileSync('git', ['show', `${baseRef}:src/data/page-dates.json`], { encoding: 'utf8' }));
const decisions = JSON.parse(readFileSync(new URL('../src/data/page-date-review-decisions.json', import.meta.url), 'utf8'));
const sitemap = readFileSync(new URL('../dist/sitemap-0.xml', import.meta.url), 'utf8');
const eligible = new Set([...sitemap.matchAll(/<loc>https:\/\/walstack\.io([^<]*)<\/loc>/g)].map(match => match[1] || '/'));
const routeFor = file => {
  const stem = file.replace(/^src\/pages\//, '').replace(/\.astro$/, '').replace(/(?:^|\/)index$/, '');
  return `/${stem}`.replace(/\/$/, '') || '/';
};
const failures = [];
for (const file of changed) {
  const route = routeFor(file);
  if (!eligible.has(route)) continue;
  if (sourceDates[route] !== baseDates[route]) continue;
  const decision = decisions[route];
  if (!decision || !['material_same_date', 'non_material'].includes(decision.decision) || typeof decision.reason !== 'string' || decision.reason.trim().length < 20) {
    failures.push(`${route}: update its lastmod or record a specific material_same_date/non_material decision (>=20 characters) in src/data/page-date-review-decisions.json`);
    continue;
  }
  if (decision.decision === 'material_same_date' && decision.date !== sourceDates[route]) {
    failures.push(`${route}: material_same_date decision must name the unchanged current lastmod (${sourceDates[route]})`);
  }
}
assert.equal(failures.length, 0, `Page-date review required for changed sitemap pages:\n${failures.join('\n')}`);
console.log(`Page-date review passed: ${changed.length} changed Astro source(s), ${eligible.size} sitemap routes checked; unchanged dates have explicit review decisions.`);
