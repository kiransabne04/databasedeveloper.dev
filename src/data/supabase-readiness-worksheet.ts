/** Launch-readiness worksheet. The article table, CSV and PDF are all built from this list. */
export const worksheetColumns = ['Check', 'Owner', 'Evidence', 'Status', 'Release decision', 'Next action'] as const;

export interface WorksheetRow { check: string; owner: string; evidence: string; next: string; }

export const worksheetRows: WorksheetRow[] = [
  { check: 'User types and the records each may read or change', owner: 'Product owner', evidence: 'Signed-off access table', next: 'List every user type, including removed members' },
  { check: 'RLS policies and grants match the access table', owner: 'Backend lead', evidence: 'Staging test results for each user type', next: 'Test read, insert, update and delete' },
  { check: 'Storage buckets and file access', owner: 'Backend lead', evidence: 'Bucket list with public or private setting and policies', next: 'Confirm each public bucket holds only public files' },
  { check: 'Privileged keys stay on the server', owner: 'Backend lead', evidence: 'Inventory of where each key is stored and used', next: 'Name an owner for key rotation' },
  { check: 'Main user workflows meet their latency targets', owner: 'Engineering manager', evidence: 'Agreed targets and staging timings with realistic data', next: 'Agree a target for each main workflow' },
  { check: 'Plans and indexes for the most frequent queries', owner: 'Backend lead', evidence: 'Query statistics and saved execution plans', next: 'Save a plan for each query on the list' },
  { check: 'Connection budget', owner: 'Backend lead', evidence: 'Peak instances multiplied by connections per instance', next: 'Compare the total with both connection limits' },
  { check: 'Pending migrations', owner: 'Release owner', evidence: 'Rehearsal notes, duration and recovery steps', next: 'Rehearse on production-like data' },
  { check: 'Backup and restore', owner: 'Operations owner', evidence: 'Backup settings and a dated restore test', next: 'Agree acceptable data loss and downtime' },
  { check: 'Monitoring and incident ownership', owner: 'Engineering manager', evidence: 'Alert list and named contacts', next: 'Send a test alert to the named contact' }
];

export const defaultStatus = 'Not started';
export const defaultDecision = 'Undecided';
export const worksheetCsvPath = '/downloads/supabase-launch-readiness-worksheet.csv';
export const worksheetPdfPath = '/downloads/supabase-launch-readiness-worksheet.pdf';
