// PR safeguard: a changed sitemap page needs an explicit lastmod edit or a documented
// route-specific review decision when its date is intentionally unchanged.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pageDateReviewFailure } from './page-date-review-policy.mjs';

const baseRef = process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : 'origin/main';
try {
  execFileSync('git', ['rev-parse', '--verify', `${baseRef}^{commit}`], { stdio: 'ignore' });
} catch {
  throw new Error(`Cannot inspect required page-date review base ${baseRef}; fetch the PR base before running this audit.`);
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
const baseDecisionPath = `${baseRef}:src/data/page-date-review-decisions.json`;
let baseDecisions = {};
let baseDecisionFileExists = true;
try {
  execFileSync('git', ['cat-file', '-e', baseDecisionPath], { stdio: 'ignore' });
} catch {
  // The file may not exist in an otherwise verified base (for example, its first PR).
  baseDecisionFileExists = false;
}
if (baseDecisionFileExists) baseDecisions = JSON.parse(execFileSync('git', ['show', baseDecisionPath], { encoding: 'utf8' }));
const sitemap = readFileSync(new URL('../dist/sitemap-0.xml', import.meta.url), 'utf8');
const eligible = new Set([...sitemap.matchAll(/<loc>https:\/\/walstack\.io([^<]*)<\/loc>/g)].map(match => match[1] || '/'));
const routeFor = file => {
  const stem = file.replace(/^src\/pages\//, '').replace(/\.astro$/, '').replace(/(?:^|\/)index$/, '');
  return `/${stem}`.replace(/\/$/, '') || '/';
};
const dateInTimezone = value => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const get = type => parts.find(part => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};
const today = dateInTimezone(new Date());
const failures = [];
for (const file of changed) {
  const route = routeFor(file);
  if (!eligible.has(route)) continue;
  const failure = pageDateReviewFailure({ route, sourceDate: sourceDates[route], baseDate: baseDates[route], currentDecision: decisions[route], baseDecision: baseDecisions[route], today });
  if (failure) failures.push(failure);
}
assert.equal(failures.length, 0, `Page-date review required for changed sitemap pages:\n${failures.join('\n')}`);
console.log(`Page-date review passed: ${changed.length} changed Astro source(s), ${eligible.size} sitemap routes checked; unchanged dates have explicit review decisions.`);
