const { Client } = require('pg');
const { execFileSync } = require('node:child_process');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');

const connection = {
  host: process.env.PGHOST || '/tmp',
  port: Number(process.env.PGPORT || 5599),
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE || 'postgres',
  ssl: process.env.PGSSL === '1'
};
const container = process.env.PSQL_CONTAINER;
const policies = [
  ['A1', 'bare auth.uid(), no index', 'user_id = auth.uid()'],
  ['A2', 'wrapped auth.uid(), no index', 'user_id = (select auth.uid())'],
  ['A3', 'bare auth.uid(), indexed', 'user_id = auth.uid()', 'user_id'],
  ['A4', 'wrapped auth.uid(), indexed', 'user_id = (select auth.uid())', 'user_id'],
  ['B1', 'per-row function is_member(team_id)', 'is_member(team_id)', 'team_id'],
  ['B2', 'correlated EXISTS', 'exists (select 1 from team_members m where m.team_id = docs.team_id and m.user_id = (select auth.uid()))', 'team_id'],
  ['B3', 'IN (subquery)', 'team_id in (select m.team_id from team_members m where m.user_id = (select auth.uid()))', 'team_id'],
  ['B5', '= ANY(ARRAY(inline subquery))', 'team_id = any(array(select m.team_id from team_members m where m.user_id = (select auth.uid())))', 'team_id'],
  ['B4', '= ANY(ARRAY(select my_teams()))', 'team_id = any(array(select my_teams()))', 'team_id']
];
const queries = {
  count: 'select count(*) from docs',
  page: 'select * from docs order by created_at desc limit 20'
};

function loadSchema(n) {
  const args = ['-X', '-q', '-U', connection.user, '-d', connection.database, '-v', 'ON_ERROR_STOP=1', '-v', 'n=' + n];
  const options = { stdio: ['ignore', 'ignore', 'inherit'] };
  if (container) {
    execFileSync('docker', ['exec', container, 'psql', ...args, '-f', '/lab/01_schema.sql'], options);
  } else {
    execFileSync('psql', ['-h', connection.host, '-p', String(connection.port), ...args, '-f', join(__dirname, '01_schema.sql')], {
      ...options,
      env: { ...process.env, PGSSLMODE: connection.ssl ? 'verify-full' : 'disable' }
    });
  }
}

function docsNode(plan) {
  if (plan['Relation Name'] === 'docs' || plan['Index Name']?.startsWith('docs')) return plan['Node Type'];
  return plan.Plans?.map(docsNode).find(Boolean);
}

async function measure(client, sql, claims) {
  const samples = [];
  let plan;
  for (let run = 0; run < 6; run++) {
    await client.query('begin');
    try {
      await client.query("set local role authenticated; set local statement_timeout = '120s'");
      await client.query("select set_config('request.jwt.claims', $1, true)", [claims]);
      const result = await client.query('explain (analyze, buffers, timing off, format json) ' + sql);
      const measured = result.rows[0]['QUERY PLAN'][0];
      plan = measured.Plan;
      await client.query('commit');
      const ms = measured['Execution Time'];
      if (run > 0) samples.push(ms);
      if (run === 0 && ms > 20000) {
        samples.push(ms);
        break;
      }
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    }
  }
  samples.sort((a, b) => a - b);
  return {
    ms: samples[Math.floor(samples.length / 2)],
    runs: samples.length,
    buf: (plan['Shared Hit Blocks'] ?? 0) + (plan['Shared Read Blocks'] ?? 0),
    node: docsNode(plan)
  };
}

async function main() {
  const input = process.argv.slice(2);
  if (!input.length || input.some(value => !/^\d+$/.test(value) || Number(value) < 1000 || Number(value) > 2147483647 || Number(value) % 1000)) {
    throw new Error('Pass one or more row counts that are positive multiples of 1000 within the PostgreSQL integer range.');
  }
  if (process.env.WALSTACK_RLS_DISPOSABLE !== '1') {
    throw new Error('Use run-lab.sh or explicitly set WALSTACK_RLS_DISPOSABLE=1 for a disposable database. The lab replaces rls_bench.');
  }

  const results = [];
  for (const n of input.map(Number)) {
    loadSchema(n);
    const client = new Client(connection);
    await client.connect();
    try {
      await client.query('set search_path = rls_bench');
      const { rows: [{ uid }] } = await client.query("select md5('u1')::uuid as uid");
      const claims = JSON.stringify({ sub: uid, role: 'authenticated' });

      for (const [id, name, predicate, index] of policies) {
        await client.query('drop policy if exists p on docs; drop index if exists docs_user_id_idx; drop index if exists docs_team_id_idx');
        if (index) await client.query(`create index docs_${index}_idx on docs(${index})`);
        await client.query(`create policy p on docs for select to authenticated using (${predicate}); analyze docs`);
        for (const [q, sql] of Object.entries(queries)) {
          let measurement;
          try {
            measurement = await measure(client, sql, claims);
          } catch (error) {
            throw new Error(`${n} rows, policy ${id}, ${q}: ${error.message}`, { cause: error });
          }
          const result = { n, id, name, q, ...measurement };
          results.push(result);
          console.error(JSON.stringify(result));
        }
      }
    } finally {
      await client.end();
    }
  }
  writeFileSync(join(__dirname, 'results-latest.json'), JSON.stringify(results, null, 1) + '\n');
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
