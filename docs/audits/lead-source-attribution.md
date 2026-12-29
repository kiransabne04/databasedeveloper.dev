# WalStack lead-source attribution

## Current journey audit

| Journey | Before this change | What the site can record after this change | Remaining unknowns |
| --- | --- | --- | --- |
| Google search → article → service → form | Session UTMs and internal `from_page`; only PostgreSQL.org referrals were classified. Plausible recorded clicks and a successful Formspree response. | First landing path, first observed external source/domain, latest observed external source/domain, first and latest UTMs, internal source page, selected offer, self-reported discovery, and `website_form`. | Referrer headers may be absent; this cannot prove which result or query caused a visit. |
| ChatGPT, Perplexity or Gemini → site → enquiry | No AI-specific referral classification and no discovery question. | Recognized referrer host/classification when exposed, kept separate from the optional self-reported discovery answer. | Many AI visits will arrive without a usable referrer; a referral does not prove an AI answer recommended WalStack. |
| Planet PostgreSQL, PostgreSQL.org, GitHub or LinkedIn → site | PostgreSQL.org host only, stored as a special referral. | Planet PostgreSQL, PostgreSQL.org, GitHub and LinkedIn classes; unknown sites retain only a normalized host. | Redirects, privacy settings and referrer policies can hide the originating site. |
| Direct email | `email_click` recorded a click, but direct messages had no source field. | No source is inferred. The later qualification question is documented for optional use; no email is sent automatically. | Historical and new direct emails remain unknown until the prospect answers. |
| Booking | `book_call_click` recorded the click, not a booking. Cal.com received no campaign tags. | Standard safe UTMs are added to existing Cal.com links when available. | Confirmed booking status must be checked in Cal.com; the site has no booking webhook/API reconciliation. |

## Attribution rules and privacy

- Attribution lives in `sessionStorage` for the current tab only. There is no persistent visitor ID, cookie, fingerprint, cross-device link or 30-day attribution store.
- The first landing path is separate from the first observed external referral. First and latest referral source/domain are separate from first and latest UTM fields.
- Internal visits and direct visits do not replace a known external source. The first observed external source may be learned later in the same tab if the tab began with no observable referrer.
- Referrer URLs are reduced to a normalized hostname. Query strings, paths, fragments and credentials are not retained.
- `discovery_source_reported` and the optional, 120-character `discovery_source_other` are sent only with the enquiry. Neither answer is sent to Plausible.
- Hidden attribution fields are optional. If JavaScript or storage is unavailable, the ordinary form still submits; unavailable attribution stays blank. The form's explicit discovery answer still works without attribution storage.
- The visible `from_page` stays an internal path, selected offer stays a controlled value, and the enquiry channel is `website_form`.

## Synthetic Formspree payload example

```text
discovery_source_reported=chatgpt
discovery_source_other=
first_landing_page=/insights/supabase-rls-in-vs-any-array
first_referral_source=chatgpt
first_referral_domain=chatgpt.com
latest_referral_source=chatgpt
latest_referral_domain=chatgpt.com
first_utm_source=partner_newsletter
first_utm_medium=email
first_utm_campaign=supabase_launch_review
utm_source=partner_newsletter
utm_medium=email
utm_campaign=supabase_launch_review
from_page=/insights/supabase-rls-in-vs-any-array
offer=supabase
enquiry_channel=website_form
```

This is a fabricated example for documentation, not a real enquiry or conversion.

## Analytics and booking configuration

- Existing Plausible event names are retained. `contact_submit` is emitted once only after a successful Formspree response. Failed requests and duplicates emit no success event.
- `email_click` means an email link was clicked. `book_call_click` means a booking link was clicked. Neither is a sent email or completed meeting.
- Recommended Plausible goals: primary `contact_submit`; diagnostic `contact_start`, `email_click`, `book_call_click`. Do not count diagnostic events as leads. The connected Plausible account was not available in this work, so no goal was configured or verified.
- Cal.com officially supports automatic capture of `utm_source`, `utm_medium`, `utm_campaign`, `utm_term` and `utm_content` from booking URLs. This site forwards those fields only. See [Cal.com UTM tracking](https://cal.com/help/bookings/utm-tracking). No test booking was created and Cal.com records were not inspected.
- After deployment, reconcile a completed booking in Cal.com manually with the associated form/contact and its UTM fields. Until a booking is verified, report only `book_call_click`.

## HubSpot mapping proposal

The connected HubSpot property search found native contact fields `hs_analytics_source` (Original Traffic Source), `hs_analytics_first_referrer` (First Referring Site), `hs_analytics_first_url` (First Page Seen), `hs_latest_source` (Latest Traffic Source), and `hs_analytics_last_referrer` (Last Referring Site). Deal properties include `dealstage`, `hs_analytics_source` and `hs_analytics_latest_source`. No matching custom discovery/referral fields surfaced in keyword searches. No CRM records or properties were changed.

| Meaning | Proposed HubSpot mapping |
| --- | --- |
| Reported discovery source | New contact property `walstack_discovery_source_reported`, only after owner approval; preserve separately from automatic fields. |
| Recorded first source | Native `hs_analytics_source` / `hs_analytics_first_referrer` where HubSpot has populated them; otherwise a new `walstack_first_observed_source` property after approval. |
| Recorded latest source | Native `hs_latest_source` / `hs_analytics_last_referrer`; preserve the form's latest observed source if HubSpot's session source is different. |
| Landing page | Native `hs_analytics_first_url`; form `first_landing_page` if the visitor's first WalStack session did not identify in HubSpot. |
| Enquiry source page | New `walstack_enquiry_source_page` property after approval, populated from `from_page`. |
| Enquiry channel | New `walstack_enquiry_channel` property after approval (`website_form`, `email`, or `booking`). |
| Attribution confidence | New `walstack_attribution_evidence` property after approval (`self_reported`, `observed`, or `unknown`); these labels describe evidence, not probability. |
| Offer and sales outcome | Use the submitted `offer` for service; use the existing deal and `dealstage` only when a real sales opportunity is intentionally created. Record proposal/contract/payment outcomes from real sales activity. |

Manual email questions can be recorded as self-reported only when the prospect answers. Never infer AI discovery from an email address, company, message text or an unrelated HubSpot source field. No automatic contact/deal creation or field writes are part of this PR.

## Manual email qualification question

“One quick question for our records: where did you first come across WalStack—Google, an AI assistant, PostgreSQL.org, GitHub, a recommendation, or somewhere else?”

Use only where it fits the conversation. Do not send it automatically or interrupt contract, NDA, invoice or payment discussions.

## Validation and deployment notes

- Run `npm run audit:attribution`, `npm run check`, `npm run build`, `npm run audit:content`, and `git diff --check`.
- No production forms, bookings, CRM records, analytics goals or account settings were changed during implementation.
- Rollback is limited to the attribution helper/form fields and booking URL decoration; existing Formspree and Cal.com endpoints remain unchanged.
- After owner approval and deployment, perform the synthetic Formspree and Cal.com checks only when separately authorized. Confirm one success event, no event on a failed request, exact received fields, and no free-text answer in Plausible.
