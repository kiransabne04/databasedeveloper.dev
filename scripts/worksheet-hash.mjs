import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Hash of everything that shapes the worksheet PDF: the built CSV and the PDF template script. */
export function worksheetSourceHash(root) {
  const hash = createHash('sha256');
  for (const file of ['dist/downloads/supabase-launch-readiness-worksheet.csv', 'scripts/build-worksheet-pdf.mjs']) {
    hash.update(readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n')).update('\0');
  }
  return hash.digest('hex');
}
