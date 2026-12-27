import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const origin = 'https://walstack.io';
const legacyArticles = [
  '/postgresql-indexing-when-brin-beats-b-tree',
  '/mastering-mongodb-locking-concurrency-and-performance-optimization-a-deep-dive',
  '/building-a-semantic-similarity-search-api-with-fastapi-sentence-bert-and-postgresql-pgvector',
  '/sharding-postgresql-techniques-for-horizontal-scalability',
  '/mastering-clustering-in-postgresql-for-enhanced-query-performance',
  '/how-to-scale-postgresql-databases-with-partitioning',
  '/postgresql-concurrency-and-locking-a-comprehensive-guide'
];
// Kept live for old-domain links, but noindex and out of the sitemap, feeds and listings since 26 Nov 2026.
const noindexLegacy = new Set(['/mastering-mongodb-locking-concurrency-and-performance-optimization-a-deep-dive']);
const sitemap = readFileSync(join(root, 'dist/sitemap-0.xml'), 'utf8');
const insights = readFileSync(join(root, 'dist/insights/index.html'), 'utf8');
const rss = readFileSync(join(root, 'dist/rss.xml'), 'utf8');
const postgresqlRss = readFileSync(join(root, 'dist/rss/postgresql.xml'), 'utf8');
const redirects = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).redirects;
const seenTitles = new Set();

const feedItems = rss.match(/<item>.*?<\/item>/gs) ?? [];
const planetItems = postgresqlRss.match(/<item>.*?<\/item>/gs) ?? [];
const signatureAtEnd = /&lt;p class=&quot;feed-signature&quot;&gt;.*?&lt;\/p&gt;(?=<\/content:encoded>)/s;
assert(feedItems.length > 0 && rss.includes('xmlns:content="http://purl.org/rss/1.0/modules/content/"'), 'Missing full-text PostgreSQL RSS items');
assert.deepEqual(feedItems.map((item) => item.replace(signatureAtEnd, '')), planetItems.map((item) => item.replace(signatureAtEnd, '')), 'PostgreSQL feeds must publish the same articles and metadata');
const feedLinks = new Set();
for (const [index, item] of feedItems.entries()) {
  const url = item.match(/<link>(.*?)<\/link>/)?.[1];
  assert(url?.startsWith(origin + '/'), 'RSS item missing its absolute WalStack link');
  assert(!feedLinks.has(url), `Duplicate feed item: ${url}`);
  feedLinks.add(url);
  const path = new URL(url).pathname;
  assert(!/\/(?:sql-server|snowflake|mastering-mongodb|pricing|snapshot|query-rescue|database-code-review|postgresql-performance-investigation|postgresql-upgrade-readiness)/.test(path), `Non-editorial feed item: ${path}`);
  assert(item.includes(`<guid isPermaLink="true">${url}</guid>`) && item.includes('<dc:creator>Kiran Sabne</dc:creator>'), `Missing permanent GUID or author: ${path}`);
  const html = readFileSync(join(root, 'dist', path.slice(1), 'index.html'), 'utf8');
  const published = html.match(/<meta property="article:published_time" content="([^"]+)"/)?.[1];
  const rssDate = item.match(/<pubDate>(.*?)<\/pubDate>/)?.[1];
  assert(published && Date.parse(rssDate) === Date.parse(published), `Feed publication date differs from the article: ${path}`);
  const content = item.match(/<content:encoded>(.*?)<\/content:encoded>/s)?.[1] ?? '';
  assert(content.includes('&lt;h2') && content.includes('&lt;p') && !content.includes('article-offer') && !content.includes('data-feed-exclude'), `Missing editorial HTML or leftover promotion: ${path}`);
  const walstackSignature = item.match(signatureAtEnd)?.[0];
  const planetSignature = planetItems[index].match(signatureAtEnd)?.[0];
  assert(walstackSignature?.includes('Written by Kiran Sabne') && walstackSignature.includes('&lt;br&gt;'), `Missing WalStack byline: ${path}`);
  assert(walstackSignature.includes(`href=&quot;${origin}/postgresql-14-upgrade-checklist&quot;`) && walstackSignature.includes('Feb 28, 2027'), `Missing WalStack checklist or cutoff: ${path}`);
  const snapshotLink = `href=&quot;${origin}/snapshot&quot;`;
  assert(walstackSignature.includes(snapshotLink), `Missing WalStack snapshot link: ${path}`);
  assert(planetSignature === `&lt;p class=&quot;feed-signature&quot;&gt;Written by &lt;a href=&quot;${origin}/about&quot;&gt;Kiran Sabne&lt;/a&gt;.&lt;/p&gt;`, `Planet signature should contain author attribution only: ${path}`);
  assert(!planetItems[index].includes(snapshotLink), `Unexpected snapshot promotion in Planet feed: ${path}`);
}
assert(feedLinks.has(`${origin}/case-studies/lab-generic-plan-regression`), 'Missing generic-plan lab feed item');

for (const route of legacyArticles) {
  const file = join(root, 'dist', route.slice(1), 'index.html');
  assert(existsSync(file), `Missing retained article: ${route}`);
  assert(!redirects.some((item) => item.source === route), `Retained article is redirected: ${route}`);
  const html = readFileSync(file, 'utf8');
  const url = `${origin}${route}`;
  assert(html.includes(`<link rel="canonical" href="${url}"`), `Bad canonical: ${route}`);
  if (noindexLegacy.has(route)) {
    assert(html.includes('<meta name="robots" content="noindex,follow"'), `${route} should be noindex,follow`);
    assert(!sitemap.includes(`<loc>${url}</loc>`), `${route} should be out of the sitemap`);
    assert(!insights.includes(`href="${route}"`) && !rss.includes(`<link>${url}</link>`), `${route} should be out of the listing and RSS`);
  } else {
    assert(sitemap.includes(`<loc>${url}</loc>`), `Missing sitemap URL: ${route}`);
    assert(insights.includes(`href="${route}"`), `Missing insights listing: ${route}`);
    assert(rss.includes(`<link>${url}</link>`), `Missing RSS item: ${route}`);
  }
  assert(html.includes('<meta property="og:type" content="article"'), `Missing article Open Graph type: ${route}`);
  assert(/<h1\b[^>]*>.+?<\/h1>/s.test(html), `Missing H1: ${route}`);
  assert(/<meta name="description" content="[^"]+"/.test(html), `Missing description: ${route}`);
  assert(html.includes('id="production-notes"'), `Missing production notes: ${route}`);
  assert(!/hashnode/i.test(html), `Article mentions Hashnode: ${route}`);
  const title = html.match(/<title>(.*?)<\/title>/s)?.[1];
  assert(title && !seenTitles.has(title), `Missing or duplicate title: ${route}`);
  seenTitles.add(title);

  const schemas = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)]
    .map((match) => JSON.parse(match[1]));
  assert(schemas.some((schema) => schema['@type'] === 'BlogPosting' && schema.mainEntityOfPage === url), `Missing BlogPosting: ${route}`);
  assert(schemas.some((schema) => schema['@type'] === 'BreadcrumbList'), `Missing breadcrumbs: ${route}`);

  for (const [, href] of html.matchAll(/<a\b[^>]*href="(\/[^"]*)"/g)) {
    const path = href.split(/[?#]/)[0];
    const target = path === '/' ? join(root, 'dist/index.html') : join(root, 'dist', path.slice(1), 'index.html');
    const asset = join(root, 'dist', path.slice(1));
    assert(existsSync(target) || existsSync(asset), `Broken internal link ${href} in ${route}`);
  }
}

const interview = redirects.find((item) => item.source === '/crack-sql-interviews-with-these-postgresql-internals-and-real-questions' && !item.has);
assert(interview?.permanent && interview.destination.startsWith('https://kiransabne.dev/'), 'Missing permanent interview redirect');
assert(!existsSync(join(root, 'dist', interview.source.slice(1), 'index.html')), 'Redirected interview URL should not have a local page');
assert(!sitemap.includes(`<loc>${origin}${interview.source}</loc>`), 'Redirect URL should not be in the sitemap');

console.log(`Content audit passed: ${legacyArticles.length} retained articles, ${feedItems.length} full-text feed items, one permanent interview redirect, metadata, schema, sitemap and internal links.`);
