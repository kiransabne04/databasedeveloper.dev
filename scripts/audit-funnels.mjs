// Funnel, redirect and indexability checks for the built site (run after `npm run build`).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'ultrahtml';
import { querySelectorAll } from 'ultrahtml/selector';
import { submitSnapshot } from '../src/lib/snapshot-submit.mjs';
import { createTracker, clickProps } from '../src/lib/analytics.mjs';

const root = new URL('..', import.meta.url).pathname;
const dist = join(root, 'dist');
const page = (route) => readFileSync(route === '/' ? join(dist, 'index.html') : join(dist, route.slice(1), 'index.html'), 'utf8');
const main = (route) => page(route).match(/<main[^>]*>(.*?)<\/main>/s)[1];
const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
let checks = 0;
const ok = (cond, msg) => { assert(cond, msg); checks++; };

// 1. Service-specific next steps. Only the PostgreSQL investigation path starts at /snapshot.
const enquiry = (offer, from) => `href="/contact?offer=${offer}&amp;from=${encodeURIComponent(from)}"`;
for (const [route, offer] of [
  ['/query-rescue', 'query-rescue'], ['/database-code-review', 'database-code-review'],
  ['/postgresql-upgrade-readiness', 'upgrade'], ['/sql-server-performance', 'sqlserver'],
  ['/supabase-consulting', 'supabase'], ['/pgvector-performance', 'pgvector'], ['/snowflake-performance', 'snowflake']
]) {
  const body = main(route);
  ok(body.includes(enquiry(offer, route)) || body.includes(enquiry(offer, '/' + offer)), `${route} missing ${offer} enquiry`);
  ok(!/class="button primary"[^>]*href="\/snapshot"|href="\/snapshot"[^>]*class="button primary"/.test(body), `${route} primary button sends buyers to the PostgreSQL snapshot`);
}
const serviceJourneyLinks = [
  ['/', '/postgresql-upgrade-readiness', 'primary_cta_click', 'upgrade'],
  ['/postgresql-14-eol', '/contact?offer=upgrade&from=%2Fpostgresql-14-eol', 'primary_cta_click', 'upgrade'],
  ['/postgresql-14-eol', '/sample-upgrade-readiness-report', 'sample_report_click', 'upgrade'],
  ['/postgresql-14-eol', '/postgresql-upgrade-readiness', 'article_offer_click', 'upgrade'],
  ['/postgresql-upgrade-readiness', '/sample-upgrade-readiness-report', 'sample_report_click', 'upgrade'],
  ['/sample-upgrade-readiness-report', '/contact?offer=upgrade&from=%2Fsample-upgrade-readiness-report', 'primary_cta_click', 'upgrade'],
  ['/insights/rds-proxy-postgresql-session-pinning', '/aws-rds-aurora-postgresql', 'article_offer_click', 'investigation'],
  ['/insights/supabase-rls-in-vs-any-array', '/supabase-consulting', 'article_offer_click', 'supabase'],
  ['/insights/supabase-production-readiness-review', '/supabase-consulting', 'article_offer_click', 'supabase'],
  ['/insights/supabase-production-readiness-review', '/contact?offer=supabase&from=%2Finsights%2Fsupabase-production-readiness-review', 'primary_cta_click', 'supabase']
];
for (const [route, href, event, offer] of serviceJourneyLinks) {
  const links = querySelectorAll(parse(main(route)), 'a[data-track]');
  ok(links.some(({ attributes }) => attributes.href.replace(/&amp;/g, '&') === href &&
    attributes['data-track'] === event && attributes['data-offer'] === offer), `Missing tracked service journey: ${route} → ${href}`);
}
const investigation = main('/postgresql-performance-investigation');
ok(investigation.includes('href="/snapshot"') && investigation.includes(enquiry('investigation', '/postgresql-performance-investigation')), 'Investigation needs snapshot and direct paid route');
ok(investigation.includes('href="/aws-rds-aurora-postgresql"'), 'Investigation should link to the RDS/Aurora evidence page');
const awsRoute = '/aws-rds-aurora-postgresql';
const aws = main(awsRoute);
const symptoms = main('/').match(/Sound familiar\?<\/h2>(.*?)<\/section>/s)?.[1] || '';
ok(symptoms.includes('href="/snapshot"') && symptoms.includes('href="' + awsRoute + '"'), 'Homepage symptoms need both snapshot and AWS service links');
ok(main('/').split('href="' + awsRoute + '"').length === 2, 'Homepage main content should link to the AWS service once');
const awsHeroActions = aws.match(/<div class="actions">(.*?)<\/div>/s)?.[1] || '';
const awsPaidEnquiry = enquiry('investigation', awsRoute);
const awsPaidLink = [...awsHeroActions.matchAll(/<a [^>]*>/g)].find(([link]) => link.includes(awsPaidEnquiry))?.[0] || '';
ok(awsHeroActions.includes('href="/snapshot"'), 'AWS hero must offer a free snapshot');
ok(awsPaidLink.includes('data-track="primary_cta_click"') && awsPaidLink.includes('data-offer="investigation"'), 'AWS hero paid link must preserve the offer, source and click attribution');
const awsClosing = aws.match(/<div class="cta-panel">(.*?)<\/section>/s)?.[1] || '';
ok(awsClosing.includes('href="/snapshot"') && awsClosing.includes(awsPaidEnquiry) && awsClosing.includes('data-track="book_call_click"'), 'AWS closing CTA must offer snapshot, paid enquiry and booking');
const awsExample = aws.match(/<h2>Worked example<\/h2>(.*?)<\/section>/s)?.[1] || '';
const awsSample = [...awsExample.matchAll(/<a [^>]*>/g)].find(([link]) => link.includes('href="/sample-report"'))?.[0] || '';
ok(awsSample.includes('data-track="sample_report_click"') && awsSample.includes('data-offer="investigation"'), 'AWS worked example must link to the attributed sample report');
for (const route of ['/postgresql-concurrency-and-locking-a-comprehensive-guide', '/sharding-postgresql-techniques-for-horizontal-scalability', '/insights/pg-upgrade-check-failures']) {
  const routes = page(route).match(/<p class="small article-offer-routes">(.*?)<\/p>/s)?.[1] || '';
  ok(['href="/snapshot"', 'href="/postgresql-performance-investigation"', 'href="/postgresql-upgrade-readiness"'].every((href) => routes.includes(href)) && routes.includes('$450'), route + ' callout should list all three ways to start and the performance investigation price');
}
const eolMain = main('/postgresql-14-eol');
const eolOffer = eolMain.match(/<aside class="article-offer"[^>]*>.*?<\/aside>/s)?.[0] || '';
ok(eolOffer.includes('Fixed price: $750–900'), 'PG14 EOL page must show the current upgrade scope and price near the short answer');
ok(!eolOffer.includes('Free performance snapshot') && !eolOffer.includes('Slowdown investigation'), 'PG14 EOL offer must stay focused on upgrade readiness');
ok(eolOffer.includes('synthetic sample report'), 'PG14 EOL page must label its sample report as synthetic');
ok(/"@type":"FAQPage"/.test(page('/sharding-postgresql-techniques-for-horizontal-scalability')) && page('/sharding-postgresql-techniques-for-horizontal-scalability').includes('Does PostgreSQL support sharding natively?'), 'Sharding guide FAQ missing');
const primaryTerms = {
  '/': 'PostgreSQL Performance Consultant',
  '/postgresql-performance-investigation': 'PostgreSQL Performance Tuning &amp; Slowdown Audit',
  '/postgresql-upgrade-readiness': 'PostgreSQL 14 Upgrade Readiness Assessment',
  '/aws-rds-aurora-postgresql': 'AWS RDS &amp; Aurora PostgreSQL Performance Tuning Consultant',
  '/query-rescue': 'PostgreSQL Slow Query Optimization',
  '/database-code-review': 'PostgreSQL Schema &amp; Migration Code Review',
  '/snapshot': 'Free PostgreSQL Health Check',
  '/partners': 'PostgreSQL Consultant for Agencies',
  '/pricing': 'PostgreSQL Consulting Pricing'
};
for (const [route, term] of Object.entries(primaryTerms)) ok((page(route).match(/<title>(.*?)<\/title>/s)?.[1] || '').startsWith(term), route + ' title should lead with its primary term: ' + term);
const unescape = (v) => v.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
for (const route of Object.keys(primaryTerms)) {
  const title = unescape(page(route).match(/<title>(.*?)<\/title>/s)?.[1] || '');
  const desc = unescape(page(route).match(/<meta name="description" content="([^"]*)"/)?.[1] || '');
  ok(title.length <= 62, `${route} title is ${title.length} characters; keep it near 60 so search results show it whole`);
  ok(desc.length >= 70 && desc.length <= 160, `${route} description is ${desc.length} characters; keep it between 70 and 160`);
}
ok(main('/partners').includes('href="/contact?offer=partnership&amp;from=%2Fpartners"'), 'Partners enquiry route');
ok(page('/contact').includes('value="partnership"'), 'Contact form must accept the partnership offer');
ok(main('/partners').replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length > 400, 'Partners page is thin');
ok(main('/olap-analytical-performance').includes('href="/contact?from=%2Folap-analytical-performance"'), 'OLAP enquiry route');

// Articles follow their declared offer.
for (const [route, offer] of [
  ['/insights/how-to-profile-slow-postgresql-queries', 'query-rescue'],
  ['/insights/sql-server-parameter-sniffing-query-store', 'query-rescue'],
  ['/insights/pg-upgrade-check-failures', 'upgrade'],
  ['/insights/postgresql-slow-after-major-upgrade', 'upgrade'],
  ['/insights/sql-server-implicit-conversion-nvarchar-varchar', 'sqlserver']
]) ok(main(route).includes(enquiry(offer, route)), `${route} should route to ${offer}`);
ok(main('/postgresql-concurrency-and-locking-a-comprehensive-guide').includes('href="/snapshot"'), 'Locking guide keeps the snapshot route');
// Any panel labelled 'Upgrade readiness' must lead to the upgrade enquiry, not the performance snapshot.
for (const route of ['/postgresql-14-upgrade-checklist', '/insights/postgresql-14-minor-version-deadlines']) {
  const panel = main(route).split('Upgrade readiness</span>')[1] || '';
  ok(panel.includes(enquiry('upgrade', route)) && !/class="button primary"[^>]*href="\/snapshot"/.test(panel.slice(0, 1500)), `${route} upgrade panel must route to the upgrade enquiry`);
}
for (const route of ['/insights/pg-upgrade-check-failures', '/insights/sql-server-implicit-conversion-nvarchar-varchar']) {
  ok(!main(route).includes('Get a free snapshot review'), `${route} offers a PostgreSQL performance snapshot to the wrong buyer`);
}

// 2. Navigation targets exist.
for (const [, href] of page('/').match(/<nav class="desktop-nav"[^>]*>(.*?)<\/nav>/s)[1].matchAll(/href="(\/[^"]*)"/g)) {
  ok(page(href), `Nav target ${href}`);
}

// 3. Indexability.
const sitemap = readFileSync(join(dist, 'sitemap-0.xml'), 'utf8');
for (const route of ['/', '/snapshot', '/postgresql-performance-investigation', '/postgresql-upgrade-readiness', '/aws-rds-aurora-postgresql', '/query-rescue', '/database-code-review', '/pricing', '/partners']) {
  const url = 'https://walstack.io' + route;
  ok(sitemap.includes(`<loc>${url}</loc>`), `Sitemap missing ${route}`);
  ok(page(route).includes(`<link rel="canonical" href="${url}"`), `Canonical ${route}`);
  ok(!/<meta name="robots"[^>]*noindex/.test(page(route)), `${route} must be indexable`);
}
ok(!sitemap.includes('/snapshot/thank-you'), 'Receipt page in sitemap');
for (const route of ['/sql-server-performance', '/snowflake-performance', '/olap-analytical-performance', '/partner-kit', '/privacy', '/terms', '/capabilities', '/insights/snowflake-gen2-vs-adaptive-warehouses', '/insights/sql-server-implicit-conversion-nvarchar-varchar', '/insights/sql-server-parameter-sniffing-query-store', '/mastering-mongodb-locking-concurrency-and-performance-optimization-a-deep-dive']) {
  ok(!sitemap.includes(`<loc>https://walstack.io${route}</loc>`), `${route} should be out of the sitemap`);
  ok(page(route).includes('<meta name="robots" content="noindex,follow"'), `${route} should be noindex,follow`);
}
// Non-PostgreSQL pages are not linked from any indexable page.
const offTopic = ['/insights/snowflake-gen2-vs-adaptive-warehouses', '/insights/sql-server-implicit-conversion-nvarchar-varchar', '/insights/sql-server-parameter-sniffing-query-store', '/mastering-mongodb-locking-concurrency-and-performance-optimization-a-deep-dive'];
for (const [, loc] of sitemap.matchAll(/<loc>https:\/\/walstack\.io([^<]*)<\/loc>/g)) {
  for (const target of offTopic) ok(!page(loc || '/').includes(`href="${target}"`), `${loc || '/'} links to noindexed ${target}`);
}
// Key PostgreSQL 14 and performance guides hand off to a service in their own text (not only in offer panels).
for (const file of ['postgresql-14-upgrade-checklist', 'insights/pg-upgrade-check-failures', 'insights/rds-aurora-postgresql-14-extended-support-cost', 'insights/postgresql-slow-queries-pg-stat-statements', 'insights/postgresql-autovacuum-not-removing-dead-tuples']) {
  const source = readFileSync(join(root, 'src/pages', file + '.astro'), 'utf8');
  const inline = source.match(/<a href="\/(postgresql-upgrade-readiness|postgresql-performance-investigation|snapshot)"/g) || [];
  ok(inline.length >= 2, `/${file} needs at least 2 inline links to upgrade readiness, the investigation or the snapshot (has ${inline.length})`);
}
const sitemapEntries = [...sitemap.matchAll(/<url>(.*?)<\/url>/gs)].map((m) => m[1]);
ok(sitemapEntries.length > 0 && sitemapEntries.every((entry) => /<lastmod>\d{4}-\d{2}-\d{2}/.test(entry)), 'Every sitemap URL needs a lastmod date');
const footer = page('/').match(/<footer[\s\S]*?<\/footer>/)?.[0] || '';
ok(!footer.includes('href="/sql-server-performance"') && !footer.includes('mssqlserver.dev') && footer.includes('href="/how-it-works"') && footer.includes('href="/aws-rds-aurora-postgresql"'), 'Footer should be PostgreSQL-only and link How it works and RDS');
const organizationId = 'https://walstack.io/#organization';
const personId = 'https://walstack.io/#person';
const personPeerlist = 'https://peerlist.io/walstack/resume';
const companyLinkedIn = 'https://www.linkedin.com/company/walstack-labs';
const directoryEurope = 'https://www.postgresql.org/support/professional_support/europe/';
const fullReference = readFileSync(join(dist, 'llms-full.txt'), 'utf8');
const servicePages = { '/supabase-consulting': [499], '/postgresql-performance-investigation': [450, 750], '/postgresql-upgrade-readiness': [750, 900], '/aws-rds-aurora-postgresql': [450, 750], '/snapshot': [0], '/query-rescue': null, '/database-code-review': null };
const faqSets = {};
for (const [route, prices] of Object.entries(servicePages)) {
  const nodes = [...page(route).matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
  const service = nodes.find((n) => n['@type'] === 'Service');
  const faqNode = nodes.find((n) => n['@type'] === 'FAQPage');
  ok(service?.provider?.['@id'] === organizationId && service.provider.founder?.['@id'] === personId && service.provider.founder.name === 'Kiran Sabne', `${route} Service provider`);
  ok(nodes.some((n) => n['@type'] === 'BreadcrumbList'), `${route} BreadcrumbList`);
  ok(faqNode?.mainEntity?.length >= 4, `${route} FAQPage with 4+ questions`);
  for (const q of faqNode?.mainEntity || []) {
    ok(page(route).includes(q.name.replace(/&/g, '&amp;')), `${route} FAQ question must be visible: ${q.name}`);
    ok(fullReference.includes(`### ${q.name}\n\n${q.acceptedAnswer.text}`), `llms-full.txt FAQ out of sync: ${q.name}`);
  }
  ok(service.offers?.every((offer) => offer.seller?.['@id'] === organizationId) ?? true, `${route} offer seller identity`);
  faqSets[route] = (faqNode?.mainEntity || []).map((q) => q.name);
  if (prices) ok(JSON.stringify((service.offers || []).map((o) => Number(o.price))) === JSON.stringify(prices) && service.offers.every((o) => o.priceCurrency === 'USD'), `${route} offers should be ${prices.join('/')} USD`);
}
const allQuestions = Object.values(faqSets).flat();
ok(new Set(allQuestions).size === allQuestions.length, 'Service FAQ questions must be unique across pages');
ok(!/<script type="application\/ld\+json"[^>]*>[^<]*FAQPage/.test(page('/')), 'Homepage should not carry a service FAQPage');
ok(/<meta name="robots" content="noindex/.test(page('/snapshot/thank-you')), 'Receipt page must be noindex');
ok(!/databasedeveloper\.dev/.test(sitemap), 'Sitemap must use the production domain only');
const robots = readFileSync(join(dist, 'robots.txt'), 'utf8');
ok(robots.includes('Sitemap: https://walstack.io/sitemap-index.xml') && !/Disallow:\s*\/\s*$/m.test(robots), 'robots.txt');
for (const route of ['/', '/pricing', '/partners']) {
  const nodes = [...page(route).matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
  const org = nodes.find((n) => n['@id'] === organizationId);
  const founder = nodes.find((n) => n['@id'] === org?.founder?.['@id']);
  ok(org?.['@type'] === 'ProfessionalService' && org.name === 'WalStack' && org.alternateName === 'WalStack Labs' && org.disambiguatingDescription === 'Independent PostgreSQL consulting' && org.url === 'https://walstack.io', `${route} organization identity`);
  ok(org.priceRange === '$450 - $900' && org.knowsAbout.length === 7, `${route} business price range and expertise`);
  ok(org.sameAs.length === 1 && org.sameAs[0] === companyLinkedIn, `${route} company identity links`);
  ok(founder?.['@id'] === personId && founder.name === 'Kiran Sabne' && founder.worksFor?.['@id'] === organizationId && founder.sameAs.includes(personPeerlist) && founder.sameAs.includes('https://github.com/kiransabne04') && founder.sameAs.includes('https://www.linkedin.com/in/kiransabne/'), `${route} founder identity links`);
  ok(org.sameAs.every((url) => !founder.sameAs.includes(url)), `${route} company and founder profiles must identify their respective entities`);
  ok(nodes.some((n) => n['@type'] === 'WebSite' && n.url === 'https://walstack.io' && n.publisher?.['@id'] === organizationId), `${route} WebSite schema`);
}

for (const route of ['/sql-server-performance', '/pgvector-performance', '/snowflake-performance', '/olap-analytical-performance', '/aws-rds-aurora-postgresql', '/postgresql-performance-investigation', '/postgresql-upgrade-readiness']) {
  const nodes = [...page(route).matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
  const service = nodes.find((n) => n['@type'] === 'Service');
  ok(service && service.provider?.['@id'] === organizationId, `${route} needs Service schema linked to the practice`);
}
const favicon = readFileSync(join(dist, 'favicon.png'));
ok(favicon.subarray(1, 4).toString() === 'PNG' && favicon.readUInt32BE(16) === 128 && favicon.readUInt32BE(20) === 128, 'Search favicon should be a 128px square PNG');
const iconTags = [...page('/').matchAll(/<link rel="icon"[^>]*>/g)].map(([tag]) => tag);
ok(iconTags.length === 2 && ['/favicon.png', '/favicon.svg'].every((path) => iconTags.some((tag) => tag.includes(`href="${path}"`))), 'Homepage should link to exactly two same-origin favicon formats');
ok(page('/').includes('"logo":"https://walstack.io/favicon.png"'), 'Organization logo must reference its square PNG');
ok(page('/').includes('<meta name="viewport" content="width=device-width, initial-scale=1"'), 'Viewport must set initial-scale=1');
const answerHeadings = {
  '/aws-rds-aurora-postgresql': ['audit-cost', 'production-access', 'review-scope'],
  '/postgresql-performance-investigation': ['investigation-deliverables', 'investigation-turnaround', 'investigation-price'],
  '/postgresql-upgrade-readiness': ['postgresql-14-deadline', 'upgrade-deliverables', 'upgrade-price']
};
for (const [route, ids] of Object.entries(answerHeadings)) {
  for (const id of ids) {
    const answer = main(route).match(new RegExp(`<h2\\b[^>]*id="${id}"[^>]*>[^<]+\\?</h2>\\s*<p>(.*?)</p>`, 's'));
    const words = answer?.[1].replace(/<[^>]*>/g, '').trim().split(/\s+/).length;
    ok(words >= 40 && words <= 60, `${route}#${id} needs a question followed by a 40–60 word answer (found ${words ?? 0})`);
  }
}
const comparison = main('/pricing').match(/id="consulting-comparison"[\s\S]*?<table>([\s\S]*?)<\/table>/)?.[1] || '';
ok((comparison.match(/scope="col"/g) || []).length === 4 && (comparison.match(/scope="row"/g) || []).length === 4, 'Consulting comparison needs column and row headers');

const llms = readFileSync(join(dist, 'llms.txt'), 'utf8');
ok(llms.startsWith('# WalStack\n') && llms.includes('Up to 5 accepted reviews a month'), 'llms.txt identity and snapshot cap');
for (const [filename, document] of [['llms.txt', llms], ['llms-full.txt', fullReference]]) {
  ok(['WalStack Labs', companyLinkedIn, personPeerlist, directoryEurope, '28 February 2027', '1 March 2027', '$0 USD', '$450 USD', '$750 USD', '$750–900 USD', 'hello@walstack.io'].every((fact) => document.includes(fact)), `${filename} needs brand, deadline, price and contact details`);
  for (const [, path, fragment] of document.matchAll(/\]\(https:\/\/walstack\.io(\/[^)#?]*)(?:#([^)]+))?\)/g)) {
    const target = path.endsWith('.txt') ? readFileSync(join(dist, path.slice(1)), 'utf8') : page(path);
    ok(target && (!fragment || target.includes(`id="${fragment}"`)), `${filename} links to missing destination ${path}${fragment ? '#' + fragment : ''}`);
  }
}

// 4. Redirects: old domain reaches its final URL in one hop; slash variants collapse.
ok(vercel.trailingSlash === false, 'trailingSlash must be false so /path/ redirects to /path');
const oldHosts = ['databasedeveloper.dev', 'www.databasedeveloper.dev'];
for (const host of oldHosts) {
  const rules = vercel.redirects.filter((r) => r.has?.some((h) => h.type === 'host' && h.value === host));
  ok(rules.every((r) => /^https:\/\/(walstack\.io|kiransabne\.dev)\//.test(r.destination) && r.statusCode === 301), `${host} rules must be absolute 301s`);
  const catchAll = rules.findIndex((r) => r.source === '/:path*');
  for (const source of ['/sitemap.xml', '/archive', '/members', '/recommendations', '/crack-sql-interviews-with-these-postgresql-internals-and-real-questions']) {
    const i = rules.findIndex((r) => r.source === source);
    ok(i !== -1 && i < catchAll, `${host}${source} needs a one-hop rule before the catch-all`);
    const generic = vercel.redirects.find((r) => r.source === source && !r.has);
    const target = generic.destination.startsWith('/') ? 'https://walstack.io' + generic.destination : generic.destination;
    ok(rules[i].destination === target, `${host}${source} must match the walstack.io destination`);
  }
}

// 5. Snapshot script stays read-only and redacts credential text.
const sql = readFileSync(join(root, 'public/snapshot/walstack-snapshot.sql'), 'utf8');
const executable = sql.split('\n').filter((l) => !/^\s*(--|\\qecho)/.test(l)).join('\n');
ok(!/\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|VACUUM|ANALYZE|REINDEX|CLUSTER|COPY|EXPLAIN)\b/i.test(executable), 'Snapshot script has a write or execution statement');
ok(/SET default_transaction_read_only = on;/.test(sql) && /SET statement_timeout = '10s';/.test(sql) && /SET lock_timeout = '1s';/.test(sql), 'Snapshot session guards');
ok((sql.match(/omitted by script: text mentions a credential/g) || []).length === 2, 'Both query-text sections redact credentials');
ok(sql.includes('\\if :{?show_query_text}') && sql.includes('\\if :{?show_schema}'), 'Privacy switches must be overridable with psql -v');

// Owner-approved terms (Nov 2026): objective refund condition and a snapshot fit check.
for (const route of ['/', '/pricing', '/postgresql-performance-investigation']) {
  ok(!/evidence-backed improvement|find nothing you can act on/.test(page(route)), `${route} uses the old subjective refund wording`);
  ok(/no (evidence-backed recommendation|recommendation backed by evidence)/.test(page(route)), `${route} missing the objective refund condition`);
}
ok(/up to 5 snapshots a month/.test(page('/snapshot')) && /Up to 5 a month/.test(page('/pricing')), 'Snapshot cap must match site.snapshotMonthlyCap (5)');
ok(/check that the output is usable and the request fits/.test(page('/snapshot')) && /within 1 business day/.test(page('/snapshot')), 'Snapshot fit check missing');
ok(/within 1 business day/i.test(page('/snapshot/thank-you')), 'Receipt page must state the fit-check reply time');

// 6. Snapshot submission with mocked endpoint, analytics and timers.
const run = async (response, { analyticsCalls = true, throws = false } = {}) => {
  const events = []; let navigations = 0; const timers = [];
  const result = await submitSnapshot({
    action: 'https://formspree.test/f/x', data: {},
    fetchImpl: async () => { if (throws) throw new Error('offline'); return response; },
    track: (name, cb) => { events.push(name); if (analyticsCalls) cb(); },
    navigate: () => navigations++, wait: (fn) => timers.push(fn)
  });
  timers.forEach((fn) => fn());
  return { result, events, navigations };
};
let r = await run({ ok: true, status: 200 });
ok(r.result.ok && r.events.join() === 'snapshot_submitted' && r.navigations === 1, 'Accepted upload: one event, one navigation');
r = await run({ ok: true, status: 200 }, { analyticsCalls: false });
ok(r.navigations === 1, 'Blocked analytics must not trap the visitor');
r = await run({ ok: false, status: 422, json: async () => ({ errors: [{ message: 'File uploads are not supported on this plan' }] }) });
ok(!r.result.ok && r.events.length === 0 && r.navigations === 0 && /File uploads/.test(r.result.message), 'Rejected upload: no event, message shown');
r = await run({ ok: false, status: 500, json: async () => { throw new Error('html'); } });
ok(!r.result.ok && r.result.message === '' && r.events.length === 0, 'Server error without JSON');
r = await run(null, { throws: true });
ok(!r.result.ok && r.events.length === 0, 'Network failure');
const snapshotHtml = page('/snapshot');
for (const field of ['utm_source', 'first_utm_source', 'landing_page', 'referring_page', 'referral_source', 'referral_landing_page', '_gotcha', 'allowed_to_share']) {
  ok(snapshotHtml.includes(`name="${field}"`), `Snapshot form field ${field}`);
}

// 7. Analytics dispatch.
const sent = [];
const track = createTracker({ getPlausible: () => (name, opts) => { sent.push([name, opts]); opts.callback?.(); }, location: { pathname: '/pricing' }, campaignContext: { utm_source: 'hn' } });
let called = 0;
track('book_call_click', clickProps({ offer: 'upgrade' }, 'query-rescue'), () => called++);
ok(sent[0][0] === 'book_call_click' && sent[0][1].props.offer === 'upgrade' && sent[0][1].props.service_id === 'query-rescue' && sent[0][1].props.source_page === '/pricing' && sent[0][1].props.utm_source === 'hn' && called === 1, 'Tracked props');
const awsSent = [];
const awsTrack = createTracker({ getPlausible: () => (name, opts) => awsSent.push([name, opts]), location: { pathname: '/aws-rds-aurora-postgresql' }, campaignContext: { first_referral_source: 'postgresql_directory' } });
awsTrack('primary_cta_click', clickProps({ offer: 'investigation' }, 'investigation'));
ok(awsSent[0][0] === 'primary_cta_click' && awsSent[0][1].props.source_page === '/aws-rds-aurora-postgresql' && awsSent[0][1].props.service_id === 'investigation' && awsSent[0][1].props.offer === 'investigation' && awsSent[0][1].props.first_referral_source === 'postgresql_directory', 'AWS service and referral context');
const silent = createTracker({ getPlausible: () => undefined, location: { pathname: '/' }, campaignContext: {} });
silent('x', {}, () => called++);
ok(called === 2, 'Callback runs without analytics');

console.log(`Funnel audit passed: ${checks} checks (service routes, indexability, one-hop redirects, read-only snapshot script, mocked submission and analytics).`);
