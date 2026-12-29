/**
 * Builds the track() used by BaseLayout. Events go to Plausible only when its
 * queue exists (production hostnames). The optional callback always runs, so
 * a form that waits for it never hangs when analytics is absent or blocked.
 */
export function createTracker({ getPlausible, location, campaignContext }) {
  return function track(name, extra = {}, callback) {
    const props = { source_page: location.pathname, ...campaignContext, ...extra };
    const plausible = getPlausible();
    if (plausible) plausible(name, callback ? { props, callback } : { props });
    else if (callback) callback();
  };
}

/** Props for a click on an element carrying data-track and optional data-offer. */
export function clickProps(dataset, serviceId) {
  const extra = serviceId ? { service_id: serviceId } : {};
  if (dataset.offer) extra.offer = dataset.offer;
  return extra;
}

/** Pass only standard UTM values to Cal.com; referral classifications stay separate. */
export function withBookingCampaign(href, campaignContext = {}) {
  try {
    const url = new URL(href);
    if (url.protocol !== 'https:' || !(url.hostname === 'cal.com' || url.hostname.endsWith('.cal.com'))) return href;
    const safeValues = [];
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
      const value = campaignContext[key];
      if (typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,119}$/i.test(value)) safeValues.push([key, value]);
    }
    if (!safeValues.length) return href;
    for (const [key, value] of safeValues) url.searchParams.set(key, value);
    return url.toString();
  } catch {
    return href;
  }
}
