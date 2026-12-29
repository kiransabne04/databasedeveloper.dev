export const campaignFields = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

const contextKey = 'walstack-campaign-context';
const internalPageKey = 'walstack-last-internal-page';
const validCampaignValue = /^[a-z0-9][a-z0-9_-]{0,119}$/i;

function cleanPath(value) {
  if (typeof value !== 'string' || !value.startsWith('/')) return '';
  try {
    const parsed = new URL(value, 'https://walstack.io');
    if (parsed.origin !== 'https://walstack.io') return '';
    return parsed.pathname.slice(0, 200);
  } catch {
    return '';
  }
}

function safelyRead(storage, key) {
  try { return storage?.getItem(key) || ''; } catch { return ''; }
}

function safelyWrite(storage, key, value) {
  try { storage?.setItem(key, value); } catch { /* Storage is optional. */ }
}

function cleanReferrerPath(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? `${url.origin}${url.pathname}` : '';
  } catch { return ''; }
}

function referralHost(referrer, siteOrigin) {
  try {
    const url = new URL(referrer);
    const siteHost = new URL(siteOrigin).hostname.toLowerCase().replace(/^www\./, '');
    if (!['http:', 'https:'].includes(url.protocol) || url.origin === siteOrigin || (hostIs(siteHost, 'walstack.io') && hostIs(url.hostname.toLowerCase(), 'walstack.io'))) return '';
    return url.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  } catch {
    return '';
  }
}

function hostIs(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

export function classifyReferral(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  if (!host) return { source: 'unknown', domain: '' };
  if (hostIs(host, 'chatgpt.com') || hostIs(host, 'chat.openai.com')) return { source: 'chatgpt', domain: host };
  if (hostIs(host, 'perplexity.ai')) return { source: 'perplexity', domain: host };
  if (hostIs(host, 'gemini.google.com')) return { source: 'gemini', domain: host };
  if (hostIs(host, 'claude.ai')) return { source: 'claude', domain: host };
  if (host === 'planet.postgresql.org') return { source: 'planet_postgresql', domain: host };
  if (hostIs(host, 'postgresql.org')) return { source: 'postgresql_directory', domain: host };
  if (hostIs(host, 'github.com')) return { source: 'github', domain: host };
  if (hostIs(host, 'linkedin.com')) return { source: 'linkedin', domain: host };
  if (/^google\.[a-z]{2,}(?:\.[a-z]{2})?$/.test(host)) return { source: 'google_search', domain: host };
  if (hostIs(host, 'bing.com')) return { source: 'bing_search', domain: host };
  return { source: 'other_referral', domain: host };
}

/** @param {unknown} value @returns {Record<string, string>} */
function sanitizedStoredContext(value) {
  const stored = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  /** @type {Record<string, string>} */
  const context = {};
  for (const key of campaignFields) {
    context[key] = validCampaignValue.test(String(stored[key] || '')) ? String(stored[key]) : '';
    const firstKey = `first_${key}`;
    context[firstKey] = validCampaignValue.test(String(stored[firstKey] || '')) ? String(stored[firstKey]) : '';
  }
  for (const key of ['landing_page', 'first_landing_page', 'latest_landing_page', 'referring_page', 'referral_landing_page']) {
    context[key] = cleanPath(stored[key]);
  }
  for (const key of ['first_referral_domain', 'latest_referral_domain']) {
    const host = String(stored[key] || '').toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
    try {
      context[key] = /^[a-z0-9.-]+$/.test(host) && new URL(`https://${host}`).hostname === host ? host.slice(0, 253) : '';
    } catch { context[key] = ''; }
  }
  for (const key of ['first_referral_source', 'latest_referral_source']) {
    const source = String(stored[key] || '');
    context[key] = /^(unknown|google_search|bing_search|chatgpt|perplexity|gemini|claude|planet_postgresql|postgresql_directory|github|linkedin|other_referral)$/.test(source) ? source : 'unknown';
  }
  // Migrate the old directory-only field without changing its meaning for consumers.
  if (stored.referral_source === 'postgresql.org' && !context.first_referral_domain) {
    context.first_referral_source = 'postgresql_directory';
    context.first_referral_domain = 'postgresql.org';
    context.latest_referral_source = context.latest_referral_source === 'unknown' ? 'postgresql_directory' : context.latest_referral_source;
    context.latest_referral_domain ||= 'postgresql.org';
  }
  context.referral_source = stored.referral_source === 'postgresql.org' ? 'postgresql.org' : '';
  return context;
}

/** @returns {{campaignContext: Record<string, string>, cleanPage: string, cleanReferrer: string}} */
export function resolveCampaignContext(location, referrer = '', storage = null) {
  const params = new URLSearchParams(location.search || '');
  const incoming = Object.fromEntries(campaignFields.map((key) => {
    const value = (params.get(key) || '').trim().slice(0, 120);
    return [key, validCampaignValue.test(value) ? value : ''];
  }));
  const hasIncoming = Object.values(incoming).some(Boolean);
  const cleanPage = `${location.origin}${location.pathname}`;
  let parsed = {};
  try { parsed = JSON.parse(safelyRead(storage, contextKey) || '{}'); } catch { parsed = {}; }
  const context = sanitizedStoredContext(parsed);
  const previousPage = cleanPath(safelyRead(storage, internalPageKey));
  const currentPage = cleanPath(location.pathname) || '/';
  const hadContext = Boolean(context.first_landing_page || context.landing_page);

  if (!context.first_landing_page) context.first_landing_page = context.landing_page || currentPage;
  context.landing_page = context.first_landing_page; // Backward-compatible alias: first landing page.
  if (!hadContext && !context.latest_landing_page) context.latest_landing_page = currentPage;
  if (!context.first_referral_source) context.first_referral_source = 'unknown';
  if (!context.latest_referral_source) context.latest_referral_source = 'unknown';
  context.first_referral_domain ||= '';
  context.latest_referral_domain ||= '';

  const externalHost = referralHost(referrer, location.origin);
  if (externalHost) {
    const referral = classifyReferral(externalHost);
    if (!hadContext || context.first_referral_source === 'unknown') {
      context.first_referral_source = referral.source;
      context.first_referral_domain = referral.domain;
    }
    context.latest_referral_source = referral.source;
    context.latest_referral_domain = referral.domain;
    context.latest_landing_page = currentPage;
    if (referral.source === 'postgresql_directory' && !context.referral_source) {
      context.referral_source = 'postgresql.org';
      context.referral_landing_page = currentPage;
    }
  }

  if (hasIncoming) {
    const firstTaggedVisit = !context.latest_landing_page || !campaignFields.some((key) => context[`first_${key}`]);
    for (const key of campaignFields) {
      if (firstTaggedVisit && incoming[key] && !context[`first_${key}`]) context[`first_${key}`] = incoming[key];
      if (incoming[key]) context[key] = incoming[key];
      else delete context[key];
    }
    context.latest_landing_page = currentPage;
  }

  context.referring_page = previousPage && previousPage !== currentPage ? previousPage : '';
  safelyWrite(storage, contextKey, JSON.stringify(context));
  safelyWrite(storage, internalPageKey, currentPage);
  return { campaignContext: context, cleanPage, cleanReferrer: externalHost ? cleanReferrerPath(referrer) : '' };
}

export function successfulSubmissionEvent(response, props = {}) {
  if (!response.ok) throw new Error(String(response.status));
  return new CustomEvent('dd:track', { detail: { name: 'contact_submit', props } });
}
