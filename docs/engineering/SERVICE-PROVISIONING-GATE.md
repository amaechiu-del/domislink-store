# Named app service purchase gate

Nine exact Store SKUs classify existing DomisLink apps or account capabilities, not files. C172 is not classified: the aircraft variant has not been verified. The local labels in shared/store-service-products.mjs are not Registry IDs.

For a reviewed sandbox catalog order, an exact matching sandbox checkout session and verified purchase are required. Store uses the existing authenticated buyer identity and Central Pay verification. A matching purchase displays provisioning pending, never app access. Refund reconciliation uses the original verified purchase; a revoked service has no access grant. Merchant and independent tenant reviewer evidence includes only order, SKU, state and limited display details, never buyer identifiers or storage keys. Service SKUs cannot mint or serve file-download entitlements. No new service entitlement tables, app account creation or write adapter are added.

Central Pay owns the app workspace lifecycle: amaechiu-del/domislink-pay main src/lifecycle-service.ts and migration 0097 use pay_lifecycle_entitlements and eligibility. POST /v1/application/lifecycle/status requires a server service token (exact client and subject mapping, token_use=service, scope=pay:lifecycle, lifetime at most 300 seconds), active registered application, eligible workspace_subject and lifecycle record. Full access applies to paid, trial, or comeback states; records/billing/checkpoint/essential safety access must remain available per the central contract. A Store purchase reference, a public page or Registry visibility is not proof of such a lifecycle record.

Before any app grant: verify exact Registry identity and approved service offering, approved pricing/currency, explicit Store SKU to app scope/workspace and immutable SSO subject mapping, configured service credentials, Central Pay purchase-to-lifecycle provisioning contract, target application enforcement and refund/revocation behaviour in isolated sandbox. The existing service status endpoint does not itself establish how a purchase activates app access. No requests to that endpoint or credentials are used by this Store batch. Keep pending until an actual sanctioned server-side provisioning adapter and application acceptance are available. Do not enable live payment or public sale based on this evidence.

## Admission and handoff status

Generic Store quotes, even historical bound checkout starts, generic Pay product
matching, sandbox/public publication and new R2 uploads are now blocked for the
named service candidates (including case variants). Historical exact sandbox
purchase evidence remains visible as provisioning-pending/revoked only, no
access grant. Reviewer approval is still a catalog review; it is not proof of
target-app provisioning and does not override the guard.

To change this gate, independently establish the target-app lifecycle mapping:
active Registry/OneLink application and exact app-owned service JWT client/sub;
eligible workspace bound to immutable SSO buyer subject; explicit target
merchant/tariff/unit/price/currency; distinct lifecycle intent bound to that
same app, entitlement and order; verified matching success event; and durable
replay-safe fulfilment. Do not attach a generic Store intent to a target
lifecycle order. Store cannot infer these values from an SKU or from a user
supplied document.

The local Central Pay source rehearsal separately reproduced a reflected full
refund with the existing aggregate paid window remaining paid. Status-only
positive access is therefore insufficient evidence; the service gate also
requires independently verified provider event/financial ledger refund handling
(full, partial, disputes/reversals and valid distinct renewals) and target-app
enforcement. The current Store batch does not change Central Pay or attempt
any network lifecycle operation.
