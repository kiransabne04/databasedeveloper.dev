import type { APIRoute } from 'astro';
import { worksheetColumns, worksheetRows, defaultStatus, defaultDecision } from '../../data/supabase-readiness-worksheet';

const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;

export const GET: APIRoute = () => {
  const rows = [
    [...worksheetColumns],
    ...worksheetRows.map((r) => [r.check, r.owner, r.evidence, defaultStatus, defaultDecision, r.next])
  ];
  return new Response(rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/csv; charset=utf-8' }
  });
};
