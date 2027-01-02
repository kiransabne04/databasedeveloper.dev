// Proposes dates for src/data/page-dates.json from each route's source and imported originals.
// Preview is the default. Review semantic changes before passing --write.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, globSync } from 'node:fs';

const timezone = 'Asia/Kolkata';
const today = dateInTimezone(new Date());
const write = process.argv.includes('--write');
const current = JSON.parse(readFileSync('src/data/page-dates.json', 'utf8'));
const dirty = new Set(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' })
  .split('\n').filter(Boolean).map((line) => line.slice(3).trim()));

function dateInTimezone(value) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

const fileDate = (file) => {
  if (dirty.has(file) || [...dirty].some((d) => d.endsWith('/') && file.startsWith(d))) return today;
  const committedAt = execFileSync('git', ['log', '-1', '--format=%cI', '--', file], { encoding: 'utf8' }).trim();
  return committedAt ? dateInTimezone(new Date(committedAt)) : today;
};

const proposed = {};
for (const file of globSync('src/pages/**/*.astro')) {
  let route = '/' + file.replace(/^src\/pages\//, '').replace(/\.astro$/, '').replace(/(^|\/)index$/, '');
  route = route.replace(/\/$/, '') || '/';
  if (route.includes('[')) continue;
  const sources = [file, ...[...readFileSync(file, 'utf8').matchAll(/from '\.\.\/(?:\.\.\/)?(originals\/[^']+\.md)'/g)].map((m) => 'src/' + m[1])];
  const sourceDate = sources.map(fileDate).sort().at(-1) || today;
  proposed[route] = current[route] && current[route] > sourceDate ? current[route] : sourceDate;
}

const changes = Object.entries(proposed).filter(([route, date]) => current[route] !== date);
if (write) {
  writeFileSync('src/data/page-dates.json', JSON.stringify(Object.fromEntries(Object.entries(proposed).sort()), null, 2) + '\n');
  console.log(`page-dates: wrote ${changes.length} reviewed date proposals across ${Object.keys(proposed).length} routes`);
} else {
  for (const [route, date] of changes) console.log(`${route}: ${current[route] ?? '(missing)'} -> ${date}`);
  console.log(`page-dates: ${changes.length} proposals across ${Object.keys(proposed).length} routes; no files written (${timezone} dates). Review each change, then use npm run page-dates -- --write.`);
}
