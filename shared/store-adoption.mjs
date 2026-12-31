import {createAdoptionEngine} from './domislink-sdk/adoption.mjs'
import {FIRST_WAVE_LOCALES,formatCurrencyMinor,applyLocale} from './domislink-sdk/locales.mjs'

// Only English Store UI is complete. More languages are genuine saved preferences
// until the Store has its own complete reviewed message bundles.
const currencies=typeof Intl.supportedValuesOf==='function'?Intl.supportedValuesOf('currency'):['NGN','USD','EUR','GBP']
export const adoption=createAdoptionEngine({
  supportedLocales:['en'],defaultLocale:'en',plannedLocales:FIRST_WAVE_LOCALES,
  supportedCurrencies:[...new Set(['NGN',...currencies])],defaultCurrency:'NGN'
})
export const preferenceOptions={locales:adoption.config.preferenceLocales,currencies:adoption.config.supportedCurrencies}
export {applyLocale}

// Currency preference filters available products; it never converts amounts
// or changes the currency of a quote, receipt, or entitlement.
export function displayMoney(item, locale='en') {
  return formatCurrencyMinor(item.amount_minor,{currency:item.currency,locale})
}
