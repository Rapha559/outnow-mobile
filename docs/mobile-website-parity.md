# Website / native app parity — December 2026

Compared website main f68702250a00d1fef6da015529df15acc3b71c41 with native main 4d52b5cf0b7bef1628e0a17772c2eae3b730b96e.

| Journey | Native status in this release |
|---|---|
| Discovery, search, following, saved events, reviews, waitlist, promo codes, seating, notifications | Existing native implementation retained |
| Checkout | Real event selling currency for line items, total and payment handoff; display currency cannot gate or change charges |
| Customer order history | Recorded currency breakdown, exact paid totals, separate currency summaries, seller and receipt language, refunds/retained totals, ticket links and targeted notification links |
| Refunds | GBP partial request validation; foreign/NGN remaining balance request; server's refund currency and limits, no display-FX arithmetic |
| Ticket detail and offline passes | Suppress unusable QR/wallet actions, transferred buyer values omitted, invalidate revoked cached records, billing link, authenticated PDF share/save/print |
| Authentication | Existing email verification, Google and Apple retained; native password recovery through existing rate-limited website endpoints |
| Support and account help | Native help navigation using canonical website help, contact, privacy and terms content |
| Promoter operations | Existing event create/edit, seating and private invitations, headliner identity and financial report, media, orders, staff, analytics, check-in, payouts, early payout, country and tax settings retained |
| Promoter reviews | Owned-event list including moderation statuses, approved reputation metrics and pagination |
| Role separation | Promoter route guard; specific staff scanner route with event permission verification; all API authorization remains server-side |

The privileged Owner, Admin, Finance, Finance NG, Support and internal Staff portals remain separate web-only surfaces. This release does not enable any payment method, international live sales, disbursement, certification, bank evidence approval or cross-country controls. Public help articles intentionally use the canonical website rather than duplicating potentially stale content.

Deployment order: merge and deploy backwards-compatible website APIs first; then verify iOS and Android native builds, including signed-in and signed-out navigation, transferred and invalid tickets, offline/online recovery, PDF sharing, password reset, each configured currency and assigned staff scanner access. Release only after device smoke tests. The existing Expo UI dependency was aligned with SDK 58 Router peer requirements; the app runtime version is bumped to 1.0.1. Use new native EAS builds, not an OTA-only release. An offline QR always represents last-synced data; the venue verifies current validity. No production or test-payment mutations are required for source verification.
