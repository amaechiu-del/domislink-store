// Explicit Store SKU classification only. Keys are local labels, not Registry
// service IDs, credentials, app URLs, or proof of a provisioning contract.
const candidates=Object.freeze({
 'DL-PRO-PILOT-008':'Pilot eLogbook',
 'DL-PRO-LOG-020':'Professional eLogbook',
 'DL-AV-FLTSIM-030':'FlightSim',
 'DL-BIZ-OS-041':'AI Business OS',
 'DL-CRE-STUDIO-042':'AI Studio',
 'DL-BIZ-SELL-045':'SellNow',
 'DL-BIZ-WA-046':'WhatsApp Business OS',
 'DL-CH-OPS-047':'Church Operations',
 'DL-BIZ-AGENT-060':'Webstore agent storefront'
})
export const serviceSkus=Object.freeze(Object.keys(candidates))
export const serviceName=sku=>Object.hasOwn(candidates,sku)?candidates[sku]:null

// Case variants are blocked from generic commerce too; only canonical SKU
// evidence is classified by serviceName. No aliases can imply app identity.
export const isServiceCandidate=sku=>typeof sku==='string'&&!!serviceName(sku.toUpperCase())
export const serviceHandoffChecks=Object.freeze([
 'Exact target application and registered OneLink client, eligible workspace and authenticated SSO subject',
 'Approved target-app tariff, merchant, amount, currency and unit; no generic Store product intent',
 'Target-app lifecycle order bound to the same entitlement, intent and workspace',
 'Verified matching success event and durable idempotent fulfilment',
 'Paid-only application access independently verified, including full and partial refund/reversal behaviour'
])
