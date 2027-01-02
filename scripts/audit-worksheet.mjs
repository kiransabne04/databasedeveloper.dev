// Checks the Supabase launch worksheet: the PDF matches its source, both downloads are built,
// and the article's download links send the documented analytics events.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'ultrahtml';
import { querySelectorAll } from 'ultrahtml/selector';
import { clickProps, createTracker } from '../src/lib/analytics.mjs';
import { worksheetSourceHash } from './worksheet-hash.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const route = '/insights/supabase-production-readiness-review';
const base = '/downloads/supabase-launch-readiness-worksheet';
const manifest = JSON.parse(readFileSync(join(root, 'src/data/worksheet-pdf-manifest.json'), 'utf8'));
const pdf = readFileSync(join(root, 'dist', `${base}.pdf`));
const stale = 'Worksheet PDF is out of date. Run `npm run build`, then `npm run worksheet-pdf`, and commit the PDF and manifest.';
assert.equal(worksheetSourceHash(root), manifest.sourceSha256, stale);
assert.equal(createHash('sha256').update(pdf).digest('hex'), manifest.pdfSha256, stale);
assert.equal(pdf.subarray(0, 5).toString(), '%PDF-', 'Worksheet PDF is not a PDF');

const rows = readFileSync(join(root, 'dist', `${base}.csv`), 'utf8').trimEnd().split('\r\n')
  .map((line) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]));
assert.deepEqual(rows[0], ['Check', 'Owner', 'Evidence', 'Status', 'Release decision', 'Next action'], 'Worksheet CSV header');
assert(rows.length > 1 && rows.every((row) => row.length === 6 && row.every(Boolean)), 'Every worksheet CSV row needs 6 filled cells');

const links = querySelectorAll(parse(readFileSync(join(root, 'dist', route, 'index.html'), 'utf8')), 'a[download]');
for (const type of ['csv', 'pdf']) {
  const link = links.find(({ attributes }) => attributes.href === `${base}.${type}`);
  assert(link, `Missing ${type.toUpperCase()} download link`);
  const sent = [];
  const track = createTracker({ getPlausible: () => (name, options) => sent.push([name, options.props]), location: { pathname: route }, campaignContext: {} });
  track(link.attributes['data-track'], clickProps({ offer: link.attributes['data-offer'] }, null));
  assert.deepEqual(sent, [[`worksheet_${type}_download`, { source_page: route, offer: 'supabase' }]], `${type.toUpperCase()} download event`);
}
console.log(`Worksheet audit passed: current PDF, ${rows.length - 1} CSV rows, two downloads and their events.`);
