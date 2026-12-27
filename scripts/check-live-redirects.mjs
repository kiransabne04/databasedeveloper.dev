// Live production checks for the databasedeveloper.dev -> walstack.io move. Uses the network,
// so it is not part of the build. Run after a deploy or a Vercel domain change:
//   npm run check:live            all historical paths on 4 old-domain variants + walstack.io variants
//   npm run check:live -- --quick one path per check, for a smoke test
// The old-domain redirect is configured in the Vercel dashboard, not vercel.json, so only a
// live request can verify it. Exit code 1 on any failure.
import { readFileSync } from 'node:fs';

const quick = process.argv.includes('--quick');
const site = 'https://walstack.io';
const maxHops = 3; // http -> https (Vercel), old -> new (dashboard), alias -> target (vercel.json)

// Explicit retained routes plus legacy Hashnode aliases that redirect to a different path.
const aliases = {
  '/archive': '/insights', '/members': '/insights', '/recommendations': '/insights',
  '/sitemap.xml': '/sitemap-index.xml',
  '/crack-sql-interviews-with-these-postgresql-internals-and-real-questions':
    'https://kiransabne.dev/cracking-the-sql-interview-real-questions-and-postgresql-internals-you-should-know'
};
const routes = JSON.parse(readFileSync(new URL('required-routes.json', import.meta.url), 'utf8'));
const paths = quick ? ['/', '/postgresql-14-eol', '/archive'] : [...new Set([...routes, ...Object.keys(aliases), '/rss.xml'])];
const oldHosts = ['https://databasedeveloper.dev', 'http://databasedeveloper.dev', 'https://www.databasedeveloper.dev', 'http://www.databasedeveloper.dev'];
const newHosts = ['http://walstack.io', 'https://www.walstack.io', 'http://www.walstack.io'];

function request(url) {
  return fetch(url, {
    redirect: 'manual',
    headers: { 'user-agent': 'walstack-redirect-check' },
    signal: AbortSignal.timeout(10_000)
  });
}

async function trace(url) {
  const hops = [];
  let current = url;
  for (let i = 0; i <= 6; i++) {
    const res = await request(current);
    const location = res.headers.get('location');
    hops.push({ url: current, status: res.status });
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel();
      current = new URL(location, current).href;
      continue;
    }
    const isHtml = res.status === 200 && (res.headers.get('content-type') || '').includes('text/html');
    const body = isHtml ? await res.text() : '';
    if (!isHtml) await res.body?.cancel();
    return { hops, final: current, status: res.status, body, robots: res.headers.get('x-robots-tag') };
  }
  return { hops, final: current, status: 'loop', body: '' };
}

const failures = [];
let count = 0;
const fail = (msg) => failures.push(msg);
async function check(url, expected, { allowedHops = maxHops } = {}) {
  count++;
  const r = await trace(url).catch(error => {
    throw new Error(`${url}: ${error.message}`, { cause: error });
  });
  const chain = r.hops.map((h) => `${h.status} ${h.url}`).join(' -> ');
  if (r.status !== 200) return fail(`${url}: final status ${r.status} (${chain})`);
  if (r.final !== expected) return fail(`${url}: landed on ${r.final}, expected ${expected} (${chain})`);
  const redirects = r.hops.length - 1;
  if (redirects > allowedHops) fail(`${url}: ${redirects} redirects (${chain})`);
  if (r.hops.slice(0, -1).some((h) => ![301, 308].includes(h.status))) fail(`${url}: non-permanent redirect (${chain})`);
  if (r.robots && /noindex/i.test(r.robots)) fail(`${url}: X-Robots-Tag ${r.robots}`);
  if (new URL(expected).origin === site && !new URL(expected).pathname.endsWith('.xml')) {
    const canonicals = [...r.body.matchAll(/<link rel="canonical" href="([^"]+)"/g)];
    if (canonicals.length !== 1 || canonicals[0][1] !== expected) fail(`${url}: canonical mismatch at ${expected}`);
  }
}

const jobs = [];
for (const path of paths) {
  const target = aliases[path] ? (aliases[path].startsWith('http') ? aliases[path] : site + aliases[path]) : site + (path === '/' ? '/' : path);
  for (const host of oldHosts) jobs.push(() => check(host + path, target));
}
// Old pages must never be served directly on the old domain: the first response is a redirect.
jobs.push(async () => {
  count++;
  const r = await request('https://databasedeveloper.dev/postgresql-14-eol');
  await r.body?.cancel();
  if (r.status !== 301 && r.status !== 308) fail(`databasedeveloper.dev served ${r.status} instead of redirecting`);
});
for (const path of quick ? ['/postgresql-14-eol'] : ['/', '/postgresql-14-eol', '/about', '/snapshot', '/insights']) {
  for (const host of newHosts) jobs.push(() => check(host + path, site + (path === '/' ? '/' : path), { allowedHops: 2 }));
  if (path !== '/') jobs.push(() => check(`${site}${path}/`, site + path, { allowedHops: 1 }));
}
// Unknown paths must 404, not fall back to the homepage.
jobs.push(async () => {
  count++;
  const r = await trace('https://databasedeveloper.dev/walstack-redirect-check-missing');
  if (r.status !== 404) fail(`Unknown old-domain path ended ${r.status} at ${r.final}, expected 404`);
});

const queue = [...jobs];
await Promise.all(Array.from({ length: 12 }, async () => {
  while (queue.length) {
    try {
      await queue.shift()();
    } catch (error) {
      fail(`Network check failed: ${error.message}`);
    }
  }
}));

if (failures.length) {
  console.error(`Live redirect check FAILED (${failures.length} of ${count}):\n` + failures.join('\n'));
  process.exit(1);
}
console.log(`Live redirect check passed: ${count} URLs (old-domain variants, walstack.io host/slash variants, canonicals, 404 fallback).`);
