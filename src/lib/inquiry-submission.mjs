export function sanitizeDiscoveryOther(value) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

export function buildMailtoInquiry(email, fields, labels) {
  const body = Object.entries(labels)
    .filter(([key]) => String(fields.get(key) ?? '').trim())
    .map(([key, label]) => `${label}: ${String(fields.get(key)).trim()}`)
    .join('\n');
  return `mailto:${email}?subject=${encodeURIComponent('WalStack inquiry')}&body=${encodeURIComponent(body)}`;
}

/** A successful Formspree response can produce one success callback per enquiry.
 * @param {{fetchImpl?: typeof fetch, onSuccess?: (response: Response, props: Record<string, unknown>) => void}} options
 */
export function createFormspreeSubmitter({ fetchImpl = fetch, onSuccess = () => {} } = {}) {
  let inFlight = false;
  /** @param {{action: string, body: BodyInit, props?: Record<string, unknown>}} submission */
  return async function submit({ action, body, props = {} }) {
    if (inFlight) return { ok: false, duplicate: true };
    inFlight = true;
    try {
      const response = await fetchImpl(action, { method: 'POST', body, headers: { Accept: 'application/json' } });
      if (!response.ok) return { ok: false, status: response.status };
      onSuccess(response, props);
      return { ok: true, response };
    } catch (error) {
      return { ok: false, error };
    } finally {
      inFlight = false;
    }
  };
}
