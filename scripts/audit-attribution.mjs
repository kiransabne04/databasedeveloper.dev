import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveCampaignContext, classifyReferral, successfulSubmissionEvent } from '../src/lib/campaign-context.mjs';
import { withBookingCampaign, createTracker } from '../src/lib/analytics.mjs';
import { buildMailtoInquiry, createFormspreeSubmitter, sanitizeDiscoveryOther } from '../src/lib/inquiry-submission.mjs';

let checks = 0;
const ok = (condition, message) => { assert.ok(condition, message); checks++; };
const equal = (actual, expected, message) => { assert.equal(actual, expected, message); checks++; };
const memoryStorage = () => {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), values };
};
const page = (pathname, search = '') => ({ origin: 'https://walstack.io', pathname, search });

// Referral classification uses complete hostname boundaries, with Gemini checked before Google.
for (const [host, source] of [
  ['www.google.com', 'google_search'], ['google.co.in', 'google_search'], ['www.bing.com', 'bing_search'],
  ['chatgpt.com', 'chatgpt'], ['chat.openai.com', 'chatgpt'], ['perplexity.ai', 'perplexity'],
  ['gemini.google.com', 'gemini'], ['claude.ai', 'claude'], ['planet.postgresql.org', 'planet_postgresql'],
  ['www.postgresql.org', 'postgresql_directory'], ['github.com', 'github'], ['www.linkedin.com', 'linkedin'],
  ['docs.example.org', 'other_referral'], ['google.com.example.org', 'other_referral'], ['fakegithub.com', 'other_referral']
]) equal(classifyReferral(host).source, source, `classify ${host}`);
equal(classifyReferral('').source, 'unknown', 'missing referrer is unknown');

// First/latest external referrals survive internal navigation and direct returns; UTMs remain separate.
const storage = memoryStorage();
const first = resolveCampaignContext(page('/insights/rls', '?utm_source=community&utm_medium=referral&utm_campaign=rls_lab&utm_content=guide&utm_term=policy'), 'https://www.google.com/search?q=private', storage);
equal(first.campaignContext.first_landing_page, '/insights/rls', 'first landing');
equal(first.campaignContext.first_referral_source, 'google_search', 'first observed referrer');
equal(first.campaignContext.first_referral_domain, 'google.com', 'normalized first referrer domain');
equal(first.campaignContext.first_utm_campaign, 'rls_lab', 'first UTM campaign');
equal(first.campaignContext.utm_term, 'policy', 'latest UTM term');
ok(!first.cleanReferrer.includes('?') && !JSON.stringify(first).includes('private'), 'referrer query is discarded');
const internal = resolveCampaignContext(page('/supabase-consulting'), 'https://walstack.io/insights/rls?token=secret', storage);
equal(internal.campaignContext.first_referral_source, 'google_search', 'internal navigation preserves first source');
equal(internal.campaignContext.latest_referral_source, 'google_search', 'internal navigation preserves latest external source');
equal(internal.campaignContext.latest_landing_page, '/insights/rls', 'internal navigation does not replace latest meaningful landing');
equal(internal.campaignContext.referring_page, '/insights/rls', 'internal page path is retained without query');
const later = resolveCampaignContext(page('/contact'), 'https://chatgpt.com/share/123?token=hidden', storage);
equal(later.campaignContext.first_referral_source, 'google_search', 'first source remains unchanged');
equal(later.campaignContext.latest_referral_source, 'chatgpt', 'later external source recorded separately');
equal(later.campaignContext.latest_referral_domain, 'chatgpt.com', 'later referral domain retained safely');
const direct = resolveCampaignContext(page('/pricing'), '', storage);
equal(direct.campaignContext.latest_referral_source, 'chatgpt', 'direct return does not overwrite a known referral');

// A direct-first session can still record its first later-observed external visit.
const directStorage = memoryStorage();
const directFirst = resolveCampaignContext(page('/'), '', directStorage);
equal(directFirst.campaignContext.first_referral_source, 'unknown', 'direct initial source stays explicitly unknown');
const laterKnown = resolveCampaignContext(page('/contact'), 'https://perplexity.ai/search?q=private', directStorage);
equal(laterKnown.campaignContext.first_referral_source, 'perplexity', 'first known external source is retained');

// Spoofed domains classify as unknown external sites, and no raw query is retained.
const spoof = resolveCampaignContext(page('/'), 'https://google.com.example.org/?access_token=do-not-store', memoryStorage());
equal(spoof.campaignContext.first_referral_source, 'other_referral', 'spoofed hostname does not become Google');
equal(spoof.campaignContext.first_referral_domain, 'google.com.example.org', 'unknown referral keeps hostname only');
ok(!JSON.stringify(spoof).includes('access_token') && !JSON.stringify(spoof).includes('do-not-store'), 'referrer credentials and query are not stored');
const noStorage = resolveCampaignContext(page('/contact', '?utm_source=mail&utm_medium=email'), '', null);
equal(noStorage.campaignContext.utm_source, 'mail', 'campaign works with storage unavailable');
const throwingStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
equal(resolveCampaignContext(page('/'), '', throwingStorage).campaignContext.first_landing_page, '/', 'storage exceptions do not block page context');

// Cal.com receives only valid standard UTM values; no attribution or personal data is disguised as a UTM.
const plainBooking = 'https://cal.com/kiransabne13/15min';
equal(withBookingCampaign(plainBooking, {}), plainBooking, 'booking URL without UTMs stays unchanged');
const booking = new URL(withBookingCampaign(plainBooking, { utm_source: 'partner', utm_campaign: 'launch_review', first_referral_source: 'chatgpt', discovery_source_reported: 'chatgpt' }));
equal(booking.searchParams.get('utm_source'), 'partner', 'Cal.com source UTM');
equal(booking.searchParams.get('utm_campaign'), 'launch_review', 'Cal.com campaign UTM');
equal(booking.searchParams.get('first_referral_source'), null, 'referral classification is not sent as a UTM');
equal(withBookingCampaign('https://notcal.com/a', { utm_source: 'google' }), 'https://notcal.com/a', 'non-Cal links remain unchanged');

// Form and mailto fallbacks preserve source fields, with no analytics exposure for answers.
equal(sanitizeDiscoveryOther('  Dev.to\n\u0000 post  '), 'Dev.to post', 'free text controls are stripped and whitespace normalized');
equal(sanitizeDiscoveryOther('x'.repeat(140)).length, 120, 'free text is limited to 120 characters');
const fields = new Map([['discovery_source_reported', 'other'], ['discovery_source_other', 'Dev.to post'], ['enquiry_channel', 'website_form']]);
const mailto = new URL(buildMailtoInquiry('hello@walstack.io', fields, { discovery_source_reported: 'Discovery source', discovery_source_other: 'Other source', enquiry_channel: 'Enquiry channel' }));
const mailBody = decodeURIComponent(mailto.searchParams.get('body'));
ok(mailBody.includes('Discovery source: other') && mailBody.includes('Other source: Dev.to post') && mailBody.includes('Enquiry channel: website_form'), 'mailto fallback includes source attribution');
const contactSource = readFileSync(new URL('../src/pages/contact.astro', import.meta.url), 'utf8');
ok(contactSource.includes('action={action}') && contactSource.includes('method="POST"') && contactSource.includes('mailto:') && contactSource.includes('buildMailtoInquiry('), 'native Formspree and mailto fallback remain available without JavaScript');
for (const option of ['search_engine', 'chatgpt', 'perplexity', 'gemini', 'other_ai', 'postgresql_directory', 'planet_postgresql', 'github', 'linkedin_community', 'recommendation', 'other', 'not_sure']) ok(contactSource.includes(`value="${option}"`), `discovery source option ${option}`);
for (const field of ['discovery_source_reported', 'discovery_source_other', 'first_landing_page', 'first_referral_source', 'first_referral_domain', 'latest_referral_source', 'latest_referral_domain', 'first_utm_campaign', 'utm_campaign', 'from_page', 'offer', 'enquiry_channel']) ok(contactSource.includes(`name="${field}"`) || contactSource.includes(field + ':'), `contact attribution includes ${field}`);

// Formspree success is emitted once after a successful response; failures can be retried.
globalThis.CustomEvent ??= class CustomEvent { constructor(type, init) { this.type = type; this.detail = init.detail; } };
let releaseFetch;
let fetchCalls = 0;
const successes = [];
const submit = createFormspreeSubmitter({ fetchImpl: async () => { fetchCalls++; await new Promise((resolve) => { releaseFetch = resolve; }); return { ok: true, status: 200 }; }, onSuccess: (response, props) => successes.push(successfulSubmissionEvent(response, props).detail) });
const firstSubmit = submit({ action: 'https://formspree.test/f/test', body: {}, props: { offer: 'supabase' } });
const duplicate = await submit({ action: 'https://formspree.test/f/test', body: {} });
ok(duplicate.duplicate && fetchCalls === 1, 'concurrent form submission is ignored');
releaseFetch();
ok((await firstSubmit).ok, 'successful Formspree response accepted');
equal(successes.length, 1, 'one successful submission event');
equal(successes[0].name, 'contact_submit', 'successful event name');
let failedEvents = 0;
const failingSubmit = createFormspreeSubmitter({ fetchImpl: async () => ({ ok: false, status: 422 }), onSuccess: () => failedEvents++ });
const failure = await failingSubmit({ action: 'https://formspree.test/f/test', body: {} });
ok(!failure.ok && failure.status === 422 && failedEvents === 0, 'failed response is not counted');
let retryCalls = 0;
let retryEvents = 0;
const retrySubmit = createFormspreeSubmitter({ fetchImpl: async () => (++retryCalls === 1 ? { ok: false, status: 422 } : { ok: true, status: 200 }), onSuccess: () => retryEvents++ });
await retrySubmit({ action: 'https://formspree.test/f/test', body: {} });
ok((await retrySubmit({ action: 'https://formspree.test/f/test', body: {} })).ok && retryEvents === 1, 'failed request can be retried and counts only once on success');
let networkEvents = 0;
const networkFail = createFormspreeSubmitter({ fetchImpl: async () => { throw new Error('offline'); }, onSuccess: () => networkEvents++ });
ok(!(await networkFail({ action: 'https://formspree.test/f/test', body: {} })).ok && networkEvents === 0, 'network failure is not counted');

// Plausible receives a click/submit event and safe metadata only, never contact answers.
const tracked = [];
const tracker = createTracker({ getPlausible: () => (name, options) => tracked.push({ name, options }), location: { pathname: '/contact' }, campaignContext: { first_referral_source: 'chatgpt', latest_referral_domain: 'chatgpt.com', utm_source: 'partner' } });
tracker('email_click', { offer: 'supabase' });
ok(!JSON.stringify(tracked).includes('discovery_source_other') && !JSON.stringify(tracked).includes('hello@walstack.io'), 'Plausible does not receive discovery text or identity');
equal(tracked[0].name, 'email_click', 'email click remains a click event');
ok(!contactSource.includes("name: 'email_sent'") && contactSource.includes('data-track="book_call_click"'), 'email and booking clicks are not treated as completed outcomes');

console.log(`Attribution audit passed: ${checks} checks across source classification, storage, form, email, Cal.com and Plausible behavior.`);
