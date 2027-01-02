import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { pageDateReviewFailure } from './page-date-review-policy.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const currentDate = '2027-01-02';
const priorDecision = {
  decision: 'material_same_date',
  date: currentDate,
  reason: 'PR #69 added human-led wording on January 2, so the existing page date already represents that same-day update.'
};

for (const route of ['/aws-rds-aurora-postgresql', '/supabase-consulting']) {
  test(`${route}: a later page edit cannot reuse the existing January 2 decision`, () => {
    const failure = pageDateReviewFailure({
      route,
      sourceDate: currentDate,
      baseDate: currentDate,
      currentDecision: priorDecision,
      baseDecision: priorDecision,
      today: currentDate
    });
    assert.match(failure, /newly added or materially updated/);
  });
}

test('a newly documented non-material source change passes without changing lastmod', () => {
  const failure = pageDateReviewFailure({
    route: '/about',
    sourceDate: '2026-12-27',
    baseDate: '2026-12-27',
    currentDecision: { decision: 'non_material', reason: 'Only an HTML comment changed; rendered copy and structured data are identical.' },
    baseDecision: undefined,
    today: currentDate
  });
  assert.equal(failure, null);
});

test('a materially updated same-day decision passes when the date is still today', () => {
  const failure = pageDateReviewFailure({
    route: '/aws-rds-aurora-postgresql',
    sourceDate: currentDate,
    baseDate: currentDate,
    currentDecision: {
      decision: 'material_same_date',
      date: currentDate,
      reason: 'This PR adds a substantial human-led review section. The page was materially updated on the current Asia/Kolkata date, so January 2 remains the accurate lastmod.'
    },
    baseDecision: priorDecision,
    today: currentDate
  });
  assert.equal(failure, null);
});

test('a material lastmod update passes only when its review date is today', () => {
  const decision = {
    decision: 'material_date_updated',
    date: currentDate,
    reason: 'This PR adds a substantive reviewer explanation to the homepage and updates lastmod to the current publication date.'
  };
  assert.equal(pageDateReviewFailure({
    route: '/', sourceDate: currentDate, baseDate: '2026-12-28',
    currentDecision: decision, baseDecision: undefined, today: currentDate
  }), null);
  assert.match(pageDateReviewFailure({
    route: '/', sourceDate: currentDate, baseDate: '2026-12-28',
    currentDecision: decision, baseDecision: undefined, today: '2027-01-03'
  }), /reassess lastmod before merge/);
});

test('an updated lastmod requires removing a stale same-day exception', () => {
  const failure = pageDateReviewFailure({
    route: '/supabase-consulting',
    sourceDate: '2027-01-03',
    baseDate: currentDate,
    currentDecision: priorDecision,
    baseDecision: priorDecision,
    today: '2027-01-03'
  });
  assert.match(failure, /remove the material_same_date decision/);
});

test('the PR audit fails closed when its required base reference is unavailable', () => {
  const result = spawnSync(process.execPath, ['scripts/audit-page-date-review.mjs'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_BASE_REF: 'codex-missing-required-base' }
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Cannot inspect required page-date review base/);
});
