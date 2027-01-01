function normalized(value) {
  return typeof value === 'string' ? value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() : '';
}

function changedReasonLength(before, after) {
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (suffix < before.length - prefix && suffix < after.length - prefix && before.at(-1 - suffix) === after.at(-1 - suffix)) suffix++;
  return before.length + after.length - (2 * prefix) - (2 * suffix);
}

function materiallyUpdated(current, base) {
  if (!base) return true;
  if (current.decision !== base.decision || current.date !== base.date) return true;
  const before = normalized(base.reason);
  const after = normalized(current.reason);
  return before !== after && changedReasonLength(before, after) >= 24;
}

function validDecision(decision) {
  return decision &&
    ['material_same_date', 'material_date_updated', 'non_material'].includes(decision.decision) &&
    typeof decision.reason === 'string' &&
    decision.reason.trim().length >= 20;
}

export function pageDateReviewFailure({ route, sourceDate, baseDate, currentDecision, baseDecision, today }) {
  if (sourceDate !== baseDate) {
    if (!currentDecision) return null;
    if (currentDecision.decision === 'material_same_date') {
      return `${route}: remove the material_same_date decision because lastmod changed from ${baseDate} to ${sourceDate}`;
    }
    if (currentDecision.decision !== 'material_date_updated') {
      return `${route}: a changed lastmod requires a material_date_updated decision, not ${currentDecision.decision}`;
    }
    if (!validDecision(currentDecision) || !materiallyUpdated(currentDecision, baseDecision)) {
      return `${route}: the material_date_updated decision must be valid and newly added or materially updated in this PR`;
    }
    if (currentDecision.date !== sourceDate) {
      return `${route}: material_date_updated decision must match the updated lastmod (${sourceDate})`;
    }
    if (currentDecision.date !== today) {
      return `${route}: material_date_updated date must match today's Asia/Kolkata publication date (${today}); reassess lastmod before merge`;
    }
    return null;
  }

  if (!validDecision(currentDecision)) {
    return `${route}: unchanged lastmod requires a specific material_same_date/non_material decision with a reason of at least 20 characters`;
  }
  if (!materiallyUpdated(currentDecision, baseDecision)) {
    return `${route}: the unchanged-date review decision must be newly added or materially updated in this PR`;
  }
  if (currentDecision.decision === 'material_same_date') {
    if (currentDecision.date !== sourceDate) {
      return `${route}: material_same_date decision must name the unchanged current lastmod (${sourceDate})`;
    }
    if (currentDecision.date !== today) {
      return `${route}: material_same_date applies only on its recorded Asia/Kolkata date (${currentDecision.date}); update lastmod and remove the exception`;
    }
  }
  return null;
}
