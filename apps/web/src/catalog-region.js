// A selected country is a catalog scope, not an authorization or exchange-rate claim.
export function normalizeCountry(value) {
  const country = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (!/^[A-Z]{2}$/.test(country)) throw new Error('Enter a two-letter country code, for example NG.')
  return country
}

export function validateCatalogPage(page, country, previous = null) {
  if (!page || page.country_code !== country || !Array.isArray(page.items) || page.items.length > 25 ||
      (page.next_cursor !== null && (typeof page.next_cursor !== 'string' || !page.next_cursor || page.next_cursor.length > 128))) {
    throw new Error('The Store returned a catalog for an unexpected country. Reload the catalog.')
  }
  if (previous && previous.country_code !== country) throw new Error('Reload the catalog for this country.')
  const items = [...(previous?.items ?? []), ...page.items]
  const seen = new Set()
  for (const item of items) {
    if (!item || typeof item.sku !== 'string' || !item.sku || item.sku.length > 128 || seen.has(item.sku) ||
        !Number.isSafeInteger(item.amount_minor) || item.amount_minor < 1 || !/^[A-Z]{3}$/.test(item.currency)) {
      throw new Error('The Store returned invalid catalog details. Reload the catalog.')
    }
    seen.add(item.sku)
  }
  if (page.next_cursor !== null && (page.items.length === 0 || page.next_cursor !== page.items.at(-1).sku ||
      page.next_cursor === previous?.next_cursor)) throw new Error('The Store returned an invalid catalog cursor.')
  return { ...page, items }
}

export function catalogQuoteCountry(catalog, selected, sku) {
  const country = normalizeCountry(selected)
  if (catalog?.country_code !== country || !catalog.items.some(item => item.sku === sku)) {
    throw new Error('Reload the catalog for the selected country before requesting a quote.')
  }
  return country
}

// Never show or pay a quote for a different order, SKU, country or malformed price.
// A deliberate fresh server quote may differ from the previously viewed listing.
export function validateOrderQuote(quote,{id,sku,country,listing}) {
  if(quote?.order_id!==id || quote.sku!==sku || quote.country_code!==country ||
    !Number.isSafeInteger(quote.amount_minor)||quote.amount_minor<1||!/^[A-Z]{3}$/.test(quote.currency)||
    !listing||listing.sku!==sku||!Number.isSafeInteger(listing.amount_minor)||listing.amount_minor<1||
    !/^[A-Z]{3}$/.test(listing.currency)) throw new Error('The order quote could not be verified. Reload the catalog.')
  return {order:{...quote,status:'quoted'},priceChanged:quote.amount_minor!==listing.amount_minor||quote.currency!==listing.currency}
}
