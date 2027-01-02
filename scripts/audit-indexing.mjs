// Checks built routes after npm run build. Network checks are opt-in via npm run check:live.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'ultrahtml';
import { querySelectorAll } from 'ultrahtml/selector';

const origin = 'https://walstack.io';
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const read = (name) => readFileSync(join(dist, name), 'utf8');
const publishedDates = JSON.parse(readFileSync(new URL('../src/data/page-dates.json', import.meta.url), 'utf8'));
const commercialRoutes = [
  '/', '/about', '/aws-rds-aurora-postgresql', '/supabase-consulting',
  '/postgresql-performance-investigation', '/postgresql-upgrade-readiness',
  '/query-rescue', '/database-code-review', '/partners', '/pricing',
  '/snapshot', '/sample-report', '/sample-upgrade-readiness-report', '/contact',
  '/how-it-works', '/evidence-collection', '/pgvector-performance',
  '/postgresql-14-eol', '/postgresql-14-upgrade-checklist',
  '/problems/postgresql-high-cpu', '/problems/postgresql-connection-exhaustion',
  '/problems/postgresql-lock-contention', '/problems/postgresql-plan-regression',
  '/insights/rds-proxy-postgresql-session-pinning',
  '/insights/supabase-rls-in-vs-any-array', '/insights/pg-upgrade-check-failures',
  '/insights/rds-aurora-postgresql-14-extended-support-cost',
  '/insights/rds-aurora-postgresql-14-to-18-blue-green',
  '/insights/postgresql-14-minor-version-deadlines'
];
const aliases = { '/postgresql-query-rescue': '/query-rescue', '/postgresql-pr-review': '/database-code-review' };
let checks = 0;
const check = (value, message) => { assert(value, message); checks++; };

const pages = new Map();
for (const file of readdirSync(dist, { recursive: true, withFileTypes: true })) {
  if (!file.isFile() || file.name !== 'index.html') continue;
  const route = '/' + relative(dist, file.parentPath).split(sep).join('/');
  const doc = parse(read(join(route, file.name)));
  const canonical = querySelectorAll(doc, 'link[rel="canonical"]');
  check(canonical.length === 1 && canonical[0].attributes.href === origin + (aliases[route] ?? route), `Incorrect or duplicate canonical: ${route}`);
  const noindex = querySelectorAll(doc, 'meta').some(({ attributes }) =>
    /^(robots|googlebot)$/i.test(attributes.name ?? '') && /\bnoindex\b/i.test(attributes.content ?? ''));
  const schema = querySelectorAll(doc, 'script[type="application/ld+json"]').flatMap(node => {
    const data = JSON.parse(node.children.map(child => child.value ?? '').join(''));
    return Array.isArray(data) ? data : data['@graph'] ?? [data];
  });
  const urlPath = (href) => {
    if (!href) return '';
    const url = new URL(href, origin + route);
    return url.origin === origin ? url.pathname.replace(/\/$/, '') || '/' : '';
  };
  const links = querySelectorAll(doc, 'a[href]');
  const mainLinks = new Set(querySelectorAll(doc, 'main a[href]').map(node => urlPath(node.attributes.href)));
  pages.set(route, { noindex, links: new Set(links.map(node => urlPath(node.attributes.href))), mainLinks });

  const article = schema.find(node => ['Article', 'BlogPosting'].includes(node['@type']));
  if (article && !noindex) {
    check(article.author?.['@id'] === origin + '/#person', `Missing canonical Person author: ${route}`);
    check(links.some(node =>
      urlPath(node.attributes.href) === '/about' &&
      node.children.some(child => child.value?.trim() === article.author.name)), `Missing visible author link: ${route}`);
    if (article.dateModified) {
      check(publishedDates[route] >= article.dateModified.slice(0, 10), `Stale article lastmod: ${route}`);
    }
  }
}

const index = read('sitemap-index.xml');
const files = [...index.matchAll(/<sitemap>\s*<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
check(files.length > 0 && new Set(files).size === files.length, 'Missing or duplicate sitemap files');
const sitemap = new Set();
for (const file of files) {
  const url = new URL(file);
  check(url.origin === origin && /^\/sitemap-\d+\.xml$/.test(url.pathname) && !url.search && !url.hash, `Unexpected sitemap file: ${file}`);
  const entries = [...read(url.pathname).matchAll(/<url>(.*?)<\/url>/gs)];
  check(entries.length > 0, `Empty sitemap: ${file}`);
  for (const [, entry] of entries) {
    const location = entry.match(/<loc>([^<]+)<\/loc>/)?.[1];
    const url = new URL(location);
    const route = url.pathname;
    check(location === origin + route && !url.search && !url.hash && (route === '/' || !route.endsWith('/')), `Noncanonical sitemap URL: ${location}`);
    check(pages.has(route) && !pages.get(route).noindex && !aliases[route], `Sitemap includes a missing, excluded or aliased page: ${route}`);
    check(!sitemap.has(route), `Duplicate sitemap URL: ${location}`);
    const lastmod = entry.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1];
    check(Boolean(lastmod), `Missing sitemap lastmod: ${route}`);
    const date = publishedDates[route];
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
    check(validDate, `Missing or malformed page date: ${route}`);
    check(lastmod?.slice(0, 10) === date, `Incorrect sitemap lastmod: ${route}`);
    const todayParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const today = `${todayParts.find(part => part.type === 'year').value}-${todayParts.find(part => part.type === 'month').value}-${todayParts.find(part => part.type === 'day').value}`;
    check(date <= today, `Future sitemap lastmod: ${route} (${date} > ${today})`);
    sitemap.add(route);
  }
}
for (const route of commercialRoutes) check(sitemap.has(route), `Commercial or supporting page missing from sitemap: ${route}`);
check(publishedDates['/aws-rds-aurora-postgresql'] >= '2027-01-02', 'AWS lastmod must include the material 2027-01-02 update from PR #65');
check(publishedDates['/supabase-consulting'] >= '2027-01-02', 'Supabase lastmod must include the owner-confirmed 2027-01-02 page update');
const robots = read('robots.txt');
check(robots.split(/\r?\n/).includes(`Sitemap: ${origin}/sitemap-index.xml`), 'robots.txt does not point to the sitemap index');
check(!/^Disallow:\s*\/\s*$/mi.test(robots), 'robots.txt blocks the entire site');

const eolHtml = read('postgresql-14-eol/index.html');
check(eolHtml.includes('<title>PostgreSQL 14 End of Life Date: RDS, Aurora and Azure — WalStack</title>'), 'PG14 EOL title must match the page’s primary date query');
const eolAnswerAt = eolHtml.indexOf('<strong>Answer:</strong>');
const eolDatesAt = eolHtml.indexOf('<h2 id="dates">');
const eolOfferAt = eolHtml.indexOf('aria-label="PostgreSQL 14 upgrade readiness"');
check(eolAnswerAt >= 0 && eolAnswerAt < eolDatesAt && eolDatesAt < eolOfferAt, 'PG14 EOL answer and date table must appear before the commercial callout');
const llms = read('llms.txt');
const llmsFull = read('llms-full.txt');
check(llms.includes('[PostgreSQL 14 End of Life Date: RDS, Aurora and Azure](https://walstack.io/postgresql-14-eol)') && llms.includes('PostgreSQL 14.25 was the final community release'), 'llms.txt must identify the EOL guide with its direct answer');
check(llmsFull.includes('## PostgreSQL 14 end-of-life dates') && llmsFull.includes('Azure Database for PostgreSQL Flexible Server.** Standard support ends on 31 January 2027'), 'llms-full.txt must include the current EOL dates with platform attribution');
check(!llms.includes('$600 founding price') && !llmsFull.includes('$600 USD founding price'), 'LLM reference files must not repeat superseded upgrade pricing');

const linked = new Set();
for (const [route, { noindex, links }] of pages) {
  if (noindex || aliases[route]) continue;
  check(sitemap.has(route), `Indexable page is missing from the sitemap: ${route}`);
  for (const target of links) if (target !== route) linked.add(target);
}
for (const route of sitemap) if (route !== '/') check(linked.has(route), `Unlinked indexable page: ${route}`);

const contextualLinks = [
  ['/postgresql-14-upgrade-checklist', '/postgresql-14-eol'],
  ['/postgresql-14-upgrade-checklist', '/postgresql-upgrade-readiness'],
  ['/insights/rds-aurora-postgresql-14-extended-support-cost', '/postgresql-14-eol'],
  ['/insights/rds-proxy-postgresql-session-pinning', '/aws-rds-aurora-postgresql'],
  ['/insights/supabase-rls-in-vs-any-array', '/supabase-consulting'],
  ['/insights/supabase-advisors-production-blind-spots', '/supabase-consulting'],
  ['/supabase-consulting', '/insights/supabase-advisors-production-blind-spots'],
  ['/insights/supabase-production-readiness-review', '/supabase-consulting'],
  ['/supabase-consulting', '/insights/supabase-production-readiness-review'],
  ['/insights/supabase-production-readiness-review', '/insights/supabase-advisors-production-blind-spots'],
  ['/supabase-consulting', '/insights/supabase-rls-in-vs-any-array']
];
for (const [from, to] of contextualLinks) check(pages.get(from)?.mainLinks.has(to), `Missing contextual link: ${from} → ${to}`);

console.log(`Indexing audit passed: ${checks} checks across ${pages.size} built routes and ${sitemap.size} sitemap URLs.`);
