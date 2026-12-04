import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { ELEMENT_NODE, parse, renderSync } from 'ultrahtml';
import { querySelector, querySelectorAll } from 'ultrahtml/selector';
import { site } from '../config/site';
import { offers } from '../data/offers';
import { posts } from '../data/posts';

type FeedPage = Parameters<AstroContainer['renderToString']>[0];
const pages = import.meta.glob<{ default: FeedPage }>('../pages/**/*.astro');

const caseStudies = [
  { path: '/case-studies/lab-generic-plan-regression', title: 'PostgreSQL Generic Plan Regression: Measured Lab Walkthrough', description: 'A PostgreSQL 17 lab reproduces a slow generic plan and shows how to validate the fix.' },
  { path: '/case-studies/lab-lock-queue', title: 'PostgreSQL DDL Lock Queue: Measured Incident Lab', description: 'A reproducible lab shows how a waiting ALTER TABLE can stall later readers and tests a lock timeout.' }
];
const entries = [...posts.filter((post) => post.postgresql), ...caseStudies];
const servicePaths = new Set([...Object.values(offers).map((offer) => offer.href), '/aws-rds-aurora-postgresql', '/contact', '/pricing', '/snapshot', '/olap-analytical-performance']);
const upgradeChecklist = `<a href="${site.url}${offers.upgrade.magnet.href}">PG14 Upgrade Readiness checklist</a>`;
const planetSignature = `<p class="feed-signature">Written by ${site.personName}.<br>For PostgreSQL 14 on AWS RDS or Aurora, see the ${upgradeChecklist} before standard support ends on Feb 28, 2027.</p>`;
const walstackSignature = `<p class="feed-signature">Written by ${site.personName}, independent PostgreSQL performance consultant at ${site.brand}.<br>Running PostgreSQL 14 on AWS RDS or Aurora before the Feb 28, 2027 standard support cutoff? See our ${upgradeChecklist} or <a href="${site.url}/snapshot">request a free read-only performance snapshot</a>.</p>`;

const escapeXml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
})[character] ?? character);

function articleBody(html: string, url: URL) {
  const page = parse(html);
  const published = querySelector(page, 'meta[property="article:published_time"]')?.attributes.content;
  const date = published ? new Date(published) : null;
  const article = querySelector(page, '#main .article-body') ?? querySelector(page, '#main .prose');
  if (!date || !Number.isFinite(date.getTime()) || !article) {
    throw new Error(`PostgreSQL feed item needs article content and a publication date: ${url.pathname}`);
  }

  // Syndicate editorial content without offer panels, inline promotions, or site UI.
  for (const node of querySelectorAll(article, '.article-offer, .cta-panel, [data-feed-exclude], script, style, form')) {
    const parent = node.parent;
    if (parent?.type === ELEMENT_NODE) {
      parent.children = parent.children.filter((child) => child !== node);
    }
  }
  for (const node of querySelectorAll(article, 'a, img')) {
    const attribute = node.name === 'a' ? 'href' : 'src';
    const value = node.attributes[attribute];
    if (!value) continue;
    const target = new URL(value, url);
    const parent = node.parent;
    if (node.name === 'a' && target.origin === url.origin && servicePaths.has(target.pathname) && parent?.type === ELEMENT_NODE) {
      parent.children = parent.children.flatMap((child) => child === node ? node.children : [child]);
      continue;
    }
    node.attributes[attribute] = target.href;
  }
  const content = article.children.map(renderSync).join('').trim();
  if (!content) throw new Error(`Empty PostgreSQL feed item: ${url.pathname}`);
  return { date, content };
}

async function buildItems() {
  const container = await AstroContainer.create();
  const items = await Promise.all(entries.map(async ({ path, title, description }) => {
    const url = new URL(path, site.url);
    const load = pages[`../pages${path}.astro`];
    if (!load) throw new Error(`Missing PostgreSQL feed article: ${path}`);
    const { default: Page } = await load();
    const html = await container.renderToString(Page, { request: new Request(url), partial: false });
    return { title, description, url: url.href, ...articleBody(html, url) };
  }));
  return items.sort((a, b) => b.date.getTime() - a.date.getTime());
}

export async function postgresqlFeed(feedPath: '/rss.xml' | '/rss/postgresql.xml'): Promise<Response> {
  const signature = feedPath === '/rss/postgresql.xml' ? planetSignature : walstackSignature;
  const entries = (await buildItems()).map(({ title, description, url, date, content }) =>
    `<item><title>${escapeXml(title)}</title><link>${escapeXml(url)}</link><guid isPermaLink="true">${escapeXml(url)}</guid><dc:creator>${escapeXml(site.personName)}</dc:creator><description>${escapeXml(description)}</description><pubDate>${date.toUTCString()}</pubDate><content:encoded>${escapeXml(content + signature)}</content:encoded></item>`
  ).join('');
  const self = new URL(feedPath, site.url).href;
  const title = escapeXml(`${site.personName}: WalStack PostgreSQL guides`);
  const description = 'Technical guides and reproducible PostgreSQL labs, including Amazon RDS and Aurora.';
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>${title}</title><link>${site.url}/insights</link><atom:link href="${self}" rel="self" type="application/rss+xml"/><description>${description}</description><language>en</language>${entries}</channel></rss>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
}
