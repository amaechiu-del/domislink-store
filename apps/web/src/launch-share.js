import QRCode from '../../../shared/vendor/qr/index.mjs'
import {launchCollection, LAUNCH_SHORTLIST_LIMIT} from './launch-collection.js'
import {launchTranslator} from './launch-locales.js'

const known = new Set(launchCollection.map(pack => pack.sku))
const valid = items => Array.isArray(items) && items.length > 0 && items.length <= LAUNCH_SHORTLIST_LIMIT &&
 new Set(items).size === items.length && items.every(sku => typeof sku === 'string' && known.has(sku))

// Links encode only explicitly selected unpublished public SKU identifiers.
// Never copy a source URL, account identity, referral, tracking or token.
export function launchComparisonLink(items) {
 if (!valid(items)) throw new Error('Invalid public preview comparison.')
 const url = new URL('https://webstore.domislink.com/')
 url.searchParams.set('packs', items.join(','))
 url.hash = 'compare-packs'
 return url.href
}
export function readSharedLaunchComparison(params) {
 const values = params.getAll('packs')
 if (!values.length) return {present: false, items: null}
 if (values.length !== 1 || params.has('pack') || values[0].length > 75) return {present: true, items: null}
 const items = values[0].split(',')
 return {present: true, items: valid(items) ? items : null}
}
export function launchComparisonMessage(items, locale = 'en') {
 const url = launchComparisonLink(items)
 return launchTranslator(locale)('shareMessage') + '\n' + url
}
export function launchComparisonWhatsApp(items, locale, consent) {
 if (consent !== true) throw new Error('Recipient consent is required.')
 return 'https://wa.me/?' + new URLSearchParams({text: launchComparisonMessage(items, locale)})
}
export function launchComparisonQr(items) {
 const qr = new QRCode(-1, 1)
 qr.addData(launchComparisonLink(items)); qr.make()
 const count = qr.getModuleCount(); let path = ''
 for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) if (qr.isDark(y, x)) path += `M${x+4} ${y+4}h1v1h-1z`
 return {size: count + 8, path}
}
export const LITE_MODE_KEY = 'domislink.webstore.lite.v1'
export function readLiteMode(storage) {
 try { return storage?.getItem(LITE_MODE_KEY) === 'true' } catch { return false }
}
export function saveLiteMode(storage, enabled) {
 if (typeof enabled !== 'boolean') return false
 try { storage.setItem(LITE_MODE_KEY, String(enabled)); return true } catch { return false }
}
