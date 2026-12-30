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
