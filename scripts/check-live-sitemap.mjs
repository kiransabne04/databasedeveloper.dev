// Read-only production sitemap and indexability check. Does not submit URLs anywhere.
import assert from 'node:assert/strict';

const origin = 'https://walstack.io';
const get = async url => {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15_000) });
  assert.equal(response.status, 200, `${url} returned ${response.status}`);
  return { response, body: await response.text() };
};
const { body: robots } = await get(`${origin}/robots.txt`);
assert(robots.split(/\r?\n/).includes(`Sitemap: ${origin}/sitemap-index.xml`), 'robots.txt sitemap reference is missing');
assert(!/^Disallow:\s*\/\s*$/mi.test(robots), 'robots.txt blocks all crawling');
const { body: index } = await get(`${origin}/sitemap-index.xml`);
assert(/<sitemapindex\b/.test(index), 'Invalid sitemap index XML');
const childUrls = [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
assert(childUrls.length > 0 && new Set(childUrls).size === childUrls.length, 'Missing or duplicate child sitemap');
const entries = [];
for (const child of childUrls) {
  const parsed = new URL(child);
  assert.equal(parsed.origin, origin, `Unexpected sitemap host: ${child}`);
  const { body } = await get(child);
  assert(/<urlset\b/.test(body), `Invalid child sitemap XML: ${child}`);
  for (const [, entry] of body.matchAll(/<url>(.*?)<\/url>/gs)) {
    const loc = entry.match(/<loc>([^<]+)<\/loc>/)?.[1];
    const lastmod = entry.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1];
    assert(loc && lastmod, `Missing loc/lastmod in ${child}`);
    const url = new URL(loc);
    assert.equal(url.origin, origin, `Wrong URL host: ${loc}`);
    assert(!url.search && !url.hash && (url.pathname === '/' || !url.pathname.endsWith('/')), `Noncanonical sitemap path: ${loc}`);
    assert(!entries.some(item => item.loc === loc), `Duplicate sitemap location: ${loc}`);
    assert(!Number.isNaN(Date.parse(lastmod)), `Malformed lastmod for ${loc}`);
    entries.push({ loc, lastmod });
  }
}
const required = ['/', '/aws-rds-aurora-postgresql', '/supabase-consulting', '/postgresql-performance-investigation', '/postgresql-upgrade-readiness', '/query-rescue', '/database-code-review', '/partners', '/pricing', '/snapshot', '/sample-report', '/sample-upgrade-readiness-report', '/about'];
for (const path of required) assert(entries.some(item => new URL(item.loc).pathname === path), `Missing commercial URL: ${path}`);
const queue = [...entries];
const failures = [];
await Promise.all(Array.from({ length: 8 }, async () => {
  while (queue.length) {
    const item = queue.shift();
    try {
      const { response, body } = await get(item.loc);
      const canonical = [...body.matchAll(/<link\s+rel="canonical"\s+href="([^"]+)"/g)].map(match => match[1]);
      if (canonical.length !== 1 || canonical[0] !== item.loc) failures.push(`${item.loc}: canonical mismatch (${canonical.join(', ') || 'missing'})`);
      if (/name="(?:robots|googlebot)"[^>]*content="[^"]*noindex/i.test(body) || /content="[^"]*noindex[^\"]*"[^>]*name="(?:robots|googlebot)"/i.test(body)) failures.push(`${item.loc}: noindex directive present`);
      if (response.headers.get('x-robots-tag')?.match(/noindex/i)) failures.push(`${item.loc}: X-Robots-Tag blocks indexing`);
    } catch (error) { failures.push(`${item.loc}: ${error.message}`); }
  }
}));
assert.equal(failures.length, 0, `Live page checks failed:\n${failures.join('\n')}`);
const aws = entries.find(item => new URL(item.loc).pathname === '/aws-rds-aurora-postgresql');
const supabase = entries.find(item => new URL(item.loc).pathname === '/supabase-consulting');
console.log(`Live sitemap passed: ${entries.length} URLs across ${childUrls.length} child sitemap(s); all return 200 with matching canonical and indexable directives.`);
console.log(`Live lastmod snapshot: AWS ${aws.lastmod}; Supabase ${supabase.lastmod}. This check does not submit indexing requests.`);

// Vercel's historical sitemap routing can be platform-configured separately from this repo.
const old = await fetch('https://databasedeveloper.dev/sitemap.xml', { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
const oldLocation = old.headers.get('location');
await old.body?.cancel();
if (![301, 308].includes(old.status) || !oldLocation) console.warn(`Historical sitemap URL did not redirect permanently (status ${old.status}).`);
else if (new URL(oldLocation, 'https://databasedeveloper.dev').href !== `${origin}/sitemap-index.xml`) console.warn(`Historical /sitemap.xml currently redirects to ${oldLocation}; direct one-hop sitemap migration needs a Vercel/domain configuration review.`);
