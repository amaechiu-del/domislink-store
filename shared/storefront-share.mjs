import QRCode from './vendor/qr/index.mjs'
import {validCatalogAgent,validateCatalogPublicPage} from './public-catalog-contract.mjs'

// Public destination only. Never copy window.location, account URLs, credentials,
// private order IDs, or a caller-provided origin into a customer-facing card.
export const storeShareOrigin='https://webstore.domislink.com'
export const campaignStyles=Object.freeze({
 introduction:'Introduce my storefront',
 discovery:'Invite people to browse the catalog'
})
const marketCode=value=>typeof value==='string'&&/^[A-Z]{2}$/.test(value)
const authorized=(entry,slug)=>entry?.state==='approved'&&entry.slug===slug&&validCatalogAgent(slug)
export function storefrontLink(slug){
 if(!validCatalogAgent(slug))throw Error('Invalid storefront name.')
 const url=new URL('/',storeShareOrigin);url.searchParams.set('agent',slug);url.hash='published'
 return url.href
}
function assertCard(card){
 if(!card||!validCatalogAgent(card.slug)||!marketCode(card.country)||card.url!==storefrontLink(card.slug))throw Error('Invalid storefront card.')
}

// The source of authority remains Store membership and the anonymous catalog
// projection, not the share draft. A failed/mismatched/empty catalog is blocked.
// This may be checked again for every preparation; no storage or external calls.
export async function prepareStorefrontShare({slug,country,readEnrollment,readCatalog}){
 if(!validCatalogAgent(slug)||!marketCode(country))throw Error('Enter a two-letter market code.')
 if(!authorized(await readEnrollment(),slug))throw Error('Your storefront is not currently approved.')
 const page=validateCatalogPublicPage(await readCatalog({country,agent:slug}),{country,agent:slug})
 if(!page.items.length)throw Error('No approved published products are available in this market.')
 if(!authorized(await readEnrollment(),slug))throw Error('Your storefront is not currently approved.')
 return Object.freeze({slug,country,url:storefrontLink(slug),checkedAt:Date.now()})
}

export function campaignText(card,style){
 assertCard(card)
 if(!Object.hasOwn(campaignStyles,style))throw Error('Unknown share message.')
 const intro=style==='introduction'
  ? 'Explore my independently approved DomisLink Webstore storefront.'
  : 'Discover currently published products in this DomisLink Webstore storefront.'
 return intro+' Choose market '+card.country+' to browse the showcase. Listings only; no checkout or guaranteed availability. '+card.url
}

// WhatsApp opens a user-reviewed draft ONLY after affirmative consent.
// No phone number, sending API, tracking parameters, private data or provider token.
export function whatsappDraft(card,style,consent){
 if(consent!==true)throw Error('Confirm the recipient consent before preparing a draft.')
 return 'https://wa.me/?'+new URLSearchParams({text:campaignText(card,style)})
}

// Reuse the MIT-licensed QR encoder already used by the Digital City
// address-sharing feature. Its exact source and license are pinned in
// shared/vendor/qr/PROVENANCE.md. Four light modules on every side.
export function storefrontQr(card){
 assertCard(card)
 const qr=new QRCode(-1,1);qr.addData(card.url);qr.make()
 const n=qr.getModuleCount();let path=''
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))path+=`M${x+4} ${y+4}h1v1h-1z`
 return {size:n+8,path}
}

// SVG content is derived only from the validated, public slug and market, and
// the local encoder's numeric module path. No external image or embedded script.
export function storefrontCardSvg(card){
 const {size,path}=storefrontQr(card)
 // Slug is validated ASCII with at most 40 characters. Split to fit small cards.
 const names=card.slug.match(/.{1,20}/g)
 const nameText=names.map((name,i)=>`<text x="28" y="${132+i*30}" fill="#17223c" font-family="sans-serif" font-size="24" font-weight="bold">${name}</text>`).join('')
 const qrScale=Math.floor(240/size)
 return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360" role="img" aria-label="DomisLink storefront card"><title>DomisLink Webstore storefront — ${card.slug}</title><rect width="640" height="360" rx="20" fill="#eff4ff"/><rect width="640" height="68" rx="16" fill="#374785"/><text x="28" y="45" fill="white" font-size="26" font-family="sans-serif" font-weight="bold">DomisLink Webstore</text><text x="28" y="97" fill="#17223c" font-size="16" font-family="sans-serif">Independent storefront</text>${nameText}<text x="28" y="210" fill="#17223c" font-size="19" font-family="sans-serif">Choose market: ${card.country}</text><text x="28" y="244" fill="#17223c" font-size="17" font-family="sans-serif">Published showcase only.</text><text x="28" y="268" fill="#17223c" font-size="17" font-family="sans-serif">No checkout or stock guarantee.</text><g transform="translate(380 85) scale(${qrScale})" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="white"/><path fill="black" d="${path}"/></g><text x="28" y="329" fill="#17223c" font-size="16" font-family="sans-serif">webstore.domislink.com • scan to browse</text></svg>`
}
