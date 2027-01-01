import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const dates = JSON.parse(readFileSync(join(root, 'src/data/page-dates.json'), 'utf8'));
const read = route => readFileSync(join(dist, route === '/' ? 'index.html' : `${route.slice(1)}/index.html`), 'utf8');
const text = html => html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/\s+/g, ' ');
const checks = [];
const check = (condition, message) => { assert(condition, message); checks.push(message); };

const home = text(read('/'));
check(home.includes('I personally interpret the evidence and write each consulting report') && home.includes('they do not generate the technical assessment'), 'Homepage trust statement distinguishes diagnosis from evidence collection');
const about = text(read('/about'));
check(about.includes('I lead every investigation and write the report myself') && about.includes('About 6 of those years have focused on PostgreSQL in production'), 'About page provides founder accountability and verified background');
const process = text(read('/how-it-works'));
check(process.includes('Scripts and monitoring systems collect evidence. I compare it with the symptom and change timeline'), 'How It Works distinguishes collection from interpretation');
const pricing = text(read('/pricing'));
check(pricing.includes('Kiran Sabne conducts the review and writes the report'), 'Pricing page identifies who performs the work');

const awsHtml = read('/aws-rds-aurora-postgresql');
const awsText = text(awsHtml);
check(awsText.includes('Personally investigated. Not an AI-generated database audit.'), 'AWS page has the human-led section');
for (const phrase of ['Personally performed diagnosis', 'Evidence-backed conclusions', 'Production-aware recommendations', 'Direct technical accountability']) check(awsText.includes(phrase), `AWS page includes ${phrase}`);
for (const href of ['/about', '/evidence-collection', '/sample-report', '/insights/rds-proxy-postgresql-session-pinning']) check(awsHtml.includes(`href="${href}"`), `AWS page links to ${href}`);
check(awsText.includes('synthetic lab data'), 'AWS sample report disclosure remains visible');

function faqFor(html, question) {
  const scripts = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
  const nodes = scripts.flatMap(item => Array.isArray(item) ? item : item['@graph'] ?? [item]);
  const item = nodes.find(node => node['@type'] === 'FAQPage')?.mainEntity?.find(row => row.name === question);
  assert(item, `FAQ schema missing question: ${question}`);
  const visible = [...html.matchAll(/<details\b[^>]*>\s*<summary>([\s\S]*?)<\/summary>\s*<p>([\s\S]*?)<\/p>\s*<\/details>/g)]
    .find(match => text(match[1]) === question);
  assert(visible, `Visible FAQ missing question: ${question}`);
  assert.equal(text(visible[2]), item.acceptedAnswer.text, `Visible and schema FAQ answers differ: ${question}`);
  return item.acceptedAnswer.text;
}
const awsQuestion = "Is WalStack's AWS PostgreSQL audit automated or AI-generated?";
const awsAnswer = faqFor(awsHtml, awsQuestion);
check(awsAnswer.includes('personally interprets') && awsAnswer.includes('do not generate the substantive assessment'), 'AWS FAQ distinguishes human conclusions from diagnostic tools');

const supabaseHtml = read('/supabase-consulting');
const supabaseText = text(supabaseHtml);
check(supabaseText.includes('Personally reviewed by Kiran Sabne') && supabaseText.includes('I personally review the agreed RLS and database evidence'), 'Supabase page names its reviewer accurately');
check(!/100% manual|manually by hand|never with automated AI wrapper scripts/i.test(supabaseText), 'Supabase copy avoids overbroad manual-work claims');
check(supabaseText.includes('$499') && supabaseText.includes('48 hours'), 'Supabase price and delivery remain intact');
const supabaseQuestion = 'Do you use AI tools to generate the Supabase audit report?';
check(faqFor(supabaseHtml, supabaseQuestion).includes('Diagnostic tools can collect and display metrics'), 'Supabase FAQ distinguishes evidence collection from assessment');

const investigation = read('/postgresql-performance-investigation');
check(faqFor(investigation, 'How is this different from asking an AI tool or reading my monitoring dashboard?').includes('I personally compare the evidence'), 'Main investigation FAQ states who interprets evidence');
check(text(read('/postgresql-upgrade-readiness')).includes('I review the read-only evidence and results of any rehearsal'), 'Upgrade assessment identifies the reviewer');
check(text(read('/snapshot')).includes('I personally review each accepted output and write the three findings'), 'Snapshot states what is human-reviewed');
check(text(read('/sample-report')).includes('This report uses synthetic data from an isolated PostgreSQL lab'), 'Sample report remains clearly synthetic');
check(text(read('/partners')).includes('I review the read-only output') && text(read('/partners')).includes('names me as the reviewing engineer'), 'Partner page retains reviewer and engagement boundaries');
check(text(read('/query-rescue')).includes('I review the query in its execution context'), 'Query Rescue identifies personal review');
check(text(read('/database-code-review')).includes('I review queries, stored procedures, functions'), 'Database Code Review identifies personal review');

const llmsFull = readFileSync(join(root, 'public/llms-full.txt'), 'utf8');
check(llmsFull.includes('The substantive assessment and final report are not generated by an AI audit system.'), 'LLM reference text matches Supabase page positioning');
for (const route of ['/', '/how-it-works', '/aws-rds-aurora-postgresql', '/supabase-consulting', '/postgresql-performance-investigation', '/postgresql-upgrade-readiness', '/snapshot']) {
  check(dates[route] === '2027-01-02', `Sitemap date reflects material content changes on ${route}`);
}
console.log(`Human-led positioning audit passed: ${checks.length} checks across key commercial pages, FAQ/schema consistency, sample disclosure and sitemap dates.`);
