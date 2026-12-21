// Indexing regression checks for the built site (run after `npm run build`).
// Covers sitemap integrity, canonical tags, contextual internal links and lastmod consistency.
// Live redirect behaviour on the old domain is checked separately by `npm run check:live`.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const dist = join(root, 'dist');
const origin = 'https://walstack.io';
let checks = 0;
const ok = (cond, msg) => { assert(cond, msg); checks++; };

// Every built page, keyed by route.
const pages = new Map();
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (name === 'index.html') {
      const rel = relative(dist, dirname(path));
      pages.set(rel ? '/' + rel : '/', readFileSync(path, 'utf8'));
    }
  }
};
walk(dist);
const isNoindex = (html) => /<meta name="robots" content="[^"]*noindex/.test(html);
const mainOf = (html) => (html.match(/<main[^>]*>([\s\S]*?)<\/main>/) || [, ''])[1];
const internalLinks = (html) => new Set([...html.matchAll(/href="(?:https:\/\/walstack\.io)?(\/[^"#?]*)/g)]
  .map((m) => m[1].replace(/\/$/, '') || '/'));

// 1. Sitemap integrity.
const index = readFileSync(join(dist, 'sitemap-index.xml'), 'utf8');
ok(/<loc>https:\/\/walstack\.io\/sitemap-0\.xml<\/loc>/.test(index), 'sitemap-index.xml must list sitemap-0.xml on walstack.io');
const sitemap = readFileSync(join(dist, 'sitemap-0.xml'), 'utf8');
const entries = [...sitemap.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?/g)].map(([, loc, lastmod]) => ({ loc, lastmod }));
const locs = entries.map((e) => e.loc);
ok(entries.length >= 40, `Sitemap unexpectedly small: ${entries.length} URLs`);
ok(new Set(locs).size === locs.length, 'Duplicate URLs in the sitemap');
const sitemapRoutes = new Set();
for (const { loc, lastmod } of entries) {
  ok(loc.startsWith(origin + '/'), `Sitemap URL not on ${origin}: ${loc}`);
  ok(loc === origin + '/' || !loc.endsWith('/'), `Sitemap URL has a trailing slash: ${loc}`);
  ok(!/[?#]/.test(loc), `Sitemap URL has a query or fragment: ${loc}`);
  const route = loc.slice(origin.length).replace(/\/$/, '') || '/';
  sitemapRoutes.add(route);
  const html = pages.get(route);
  ok(html !== undefined, `Sitemap URL has no built page: ${loc}`);
  ok(!isNoindex(html), `Sitemap URL is noindex: ${loc}`);
  // The sitemap must never claim a page is older than the dateModified it declares itself.
  const declared = (html.match(/"dateModified":"(\d{4}-\d{2}-\d{2})/) || [])[1];
  if (declared) ok(lastmod && lastmod.slice(0, 10) >= declared, `Sitemap lastmod ${lastmod} older than dateModified ${declared}: ${loc}`);
}

// 2. Canonical tags: exactly one, absolute, on walstack.io, self-referencing for indexable pages.
const aliases = { '/postgresql-query-rescue': '/query-rescue', '/postgresql-pr-review': '/database-code-review' };
for (const [route, html] of pages) {
  if (route === '404') continue;
  const canonicals = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map((m) => m[1]);
  ok(canonicals.length === 1, `${route} has ${canonicals.length} canonical tags`);
  const expected = origin + (aliases[route] || route);
  ok(canonicals[0] === expected, `${route} canonical is ${canonicals[0]}, expected ${expected}`);
  ok(!/databasedeveloper\.dev(?!\/tree|\/blob)/.test(html.replace(/github\.com\/kiransabne04\/databasedeveloper\.dev/g, '')), `${route} references the old domain`);
}

// 3. Every indexable page except the homepage and nav/footer targets needs a contextual link from
//    the main content of another indexable page. Header and footer links do not count.
// Nav and footer hubs (/pricing, /problems, /partners ...) are linked from every page by design.
const navRoutes = new Set([
  ...readFileSync(join(root, 'src/config/site.ts'), 'utf8').matchAll(/href: '(\/[^']*)'/g),
  ...readFileSync(join(root, 'src/layouts/BaseLayout.astro'), 'utf8').matchAll(/<a href="(\/[^"#?]*)"/g)
].map((m) => m[1]));
const inbound = new Map();
for (const [route, html] of pages) {
  if (isNoindex(html) || route === '404') continue;
  for (const target of internalLinks(mainOf(html))) {
    if (target === route) continue;
    if (!inbound.has(target)) inbound.set(target, new Set());
    inbound.get(target).add(route);
  }
}
for (const route of sitemapRoutes) {
  if (route === '/' || navRoutes.has(route)) continue;
  ok((inbound.get(route)?.size || 0) >= 1, `${route} has no contextual link from another indexable page`);
}

// 4. Contextual links added after the December 2026 indexing audit. These connect the indexed
//    checklist to its siblings and give the sharding guide links from relevant pages.
const mustLink = [
  ['/postgresql-14-upgrade-checklist', '/postgresql-14-eol'],
  ['/postgresql-14-upgrade-checklist', '/postgresql-upgrade-readiness'],
  ['/postgresql-14-upgrade-checklist', '/insights/pg-upgrade-check-failures'],
  ['/postgresql-14-upgrade-checklist', '/insights/postgresql-slow-after-major-upgrade'],
  ['/postgresql-14-upgrade-checklist', '/problems/postgresql-plan-regression'],
  ['/postgresql-upgrade-readiness', '/postgresql-14-eol'],
  ['/postgresql-upgrade-readiness', '/postgresql-14-upgrade-checklist'],
  ['/postgresql-14-eol', '/postgresql-upgrade-readiness'],
  ['/insights/rds-aurora-postgresql-14-extended-support-cost', '/postgresql-14-eol'],
  ['/problems/postgresql-high-cpu', '/sharding-postgresql-techniques-for-horizontal-scalability'],
  ['/how-to-scale-postgresql-databases-with-partitioning', '/sharding-postgresql-techniques-for-horizontal-scalability'],
  ['/about', '/insights/postgresql-slow-after-major-upgrade'],
  ['/about', '/insights/pg-upgrade-check-failures']
];
for (const [from, to] of mustLink) ok(internalLinks(mainOf(pages.get(from))).has(to), `${from} should link to ${to} in its main content`);
ok(mainOf(pages.get('/sharding-postgresql-techniques-for-horizontal-scalability')).includes('id="worked-example"'), 'Sharding guide lost its worked example');
for (const route of ['/insights/postgresql-work-mem-temp-file-spills', '/problems/postgresql-plan-regression', '/insights/postgresql-slow-queries-pg-stat-statements']) {
  ok(mainOf(pages.get(route)).includes('https://www.planreader.dev/'), `${route} should link to PlanReader`);
}

// 5. Author attribution on articles: a byline to /about and a Person author in the schema.
for (const [route, html] of pages) {
  if (isNoindex(html) || !/"@type":"(BlogPosting|Article)"/.test(html)) continue;
  ok(mainOf(html).includes('By <a href="/about">'), `${route} article is missing the byline`);
  ok(/"author":\{"@type":"Person"/.test(html), `${route} article schema is missing a Person author`);
}

console.log(`Indexing audit passed: ${checks} checks (sitemap integrity, canonicals, contextual links, lastmod, author attribution).`);
