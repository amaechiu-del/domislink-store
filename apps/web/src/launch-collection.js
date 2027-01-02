import {localizedLaunchPack,launchTranslator} from './launch-locales.js'
// Metadata from the nine completed, locally verified product packs.
// This is a launch preview, not Store inventory, pricing or entitlement data.
export const launchCollection=Object.freeze([
 Object.freeze({sku:'DL-BIZ-INV-017',title:'DomisLink Invoice & Receipt Template Pack',category:'Finance',description:'Four editable XLSX templates: blank and worked invoice and receipt examples, automatic totals and payment balances, and a quick-start guide.',format:'4 editable XLSX files + guide',artwork:'invoice',mark:'INV',status:'unpublished'}),
 Object.freeze({sku:'DL-BIZ-BK-015',title:'DomisLink Small Business Bookkeeping Kit',category:'Finance',description:'Blank and fictional-example XLSX workbooks with a 300-entry register, 12 monthly totals, account reconciliation and quick-start instructions.',format:'2 editable XLSX workbooks + guide',artwork:'bookkeeping',mark:'BK',status:'unpublished'}),
 Object.freeze({sku:'DL-BIZ-BP-016',title:'DomisLink Business Plan Template Pack',category:'Planning',description:'Editable four-page DOCX template with financial assumptions, business canvas, marketing actions and writing guidance.',format:'Editable DOCX',artwork:'plan',mark:'BP',status:'unpublished'}),
 Object.freeze({sku:'DL-BIZ-INVST-037',title:'DomisLink Inventory & Stock Control Workbook',category:'Operations',description:'Blank XLSX workbook for 60 SKUs and 300 stock movements, with reorder checks, stock-count reconciliation, exercises and a quick-start guide.',format:'Editable XLSX + exercises',artwork:'inventory',mark:'STK',status:'unpublished'}),
 Object.freeze({sku:'DL-CRE-ADS-018',title:'DomisLink Social Media Advertisement Template Pack',category:'Marketing',description:'A digital template pack for planning and preparing social media advertisements.',format:'Digital template pack',artwork:'marketing',mark:'ADS',status:'unpublished'}),
 Object.freeze({sku:'DL-CH-ADM-019',title:'DomisLink Church Administration Toolkit',category:'Administration',description:'A church administration toolkit for organizing the recurring work of a ministry.',format:'Digital toolkit',artwork:'church',mark:'CH',status:'unpublished'}),
 Object.freeze({sku:'DL-BIZ-CUST-038',title:'DomisLink Customer Relationship Management Starter Kit',category:'Operations',description:'A starter kit for organizing customer relationships and follow-up tasks.',format:'Digital starter kit',artwork:'customers',mark:'CRM',status:'unpublished'}),
 Object.freeze({sku:'DL-BIZ-CASH-039',title:'DomisLink Cashflow & Budget Planner',category:'Finance',description:'A planner for organizing cash inflows, outflows and budgets.',format:'Digital planner',artwork:'cashflow',mark:'CF',status:'unpublished'}),
 Object.freeze({sku:'DL-BIZ-MKT-059',title:'DomisLink Marketplace Merchant Starter Kit',category:'Operations',description:'A starter kit to help merchants prepare and organize their marketplace activity.',format:'Digital starter kit',artwork:'merchant',mark:'MKT',status:'unpublished'}),
])
export const launchCategories=Object.freeze(['All','Finance','Planning','Operations','Marketing','Administration'])
const normalizedSearch=value=>String(value).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()
export function filterLaunchCollection(category,query='',locale='en'){
 const terms=normalizedSearch(query).split(/\s+/).filter(Boolean)
 return launchCollection.filter(item=>{
  if(category!=='All'&&item.category!==category)return false
  const local=localizedLaunchPack(item,locale)
  const haystack=normalizedSearch([item.sku,item.title,item.category,item.description,item.format,local.category,local.description,local.format].join(' '))
  return terms.every(term=>haystack.includes(term))
 })
}

export const LAUNCH_SHORTLIST_KEY='domislink.webstore.launch-shortlist.v1'
export const LAUNCH_SHORTLIST_LIMIT=3
const knownSku=sku=>typeof sku==='string'&&launchCollection.some(item=>item.sku===sku)
export function normalizeLaunchShortlist(value){
 if(!Array.isArray(value))return []
 return [...new Set(value.slice(0,9).filter(knownSku))].slice(0,LAUNCH_SHORTLIST_LIMIT)
}
export function readLaunchShortlist(storage){
 try{
  const raw=storage?.getItem(LAUNCH_SHORTLIST_KEY)
  if(typeof raw!=='string'||raw.length>512)return []
  return normalizeLaunchShortlist(JSON.parse(raw))
 }catch{return []}
}
export function toggleLaunchShortlist(value,sku){
 const prior=normalizeLaunchShortlist(value)
 if(!knownSku(sku))return {items:prior,changed:false,reason:'Unknown pack.'}
 if(prior.includes(sku))return {items:prior.filter(item=>item!==sku),changed:true}
 if(prior.length>=LAUNCH_SHORTLIST_LIMIT)return {items:prior,changed:false,reason:'Compare up to 3 packs. Remove one first.'}
 return {items:[...prior,sku],changed:true}
}
export function saveLaunchShortlist(storage,value){
 try{storage.setItem(LAUNCH_SHORTLIST_KEY,JSON.stringify(normalizeLaunchShortlist(value)));return true}catch{return false}
}
export function launchPackQuery(params){
 const values=params.getAll('pack')
 return values.length===1&&knownSku(values[0])?values[0]:null
}
export function launchPackLink(sku){
 if(!knownSku(sku))throw new Error('Unknown pack.')
 const url=new URL('https://webstore.domislink.com/')
 url.searchParams.set('pack',sku);url.hash='launch'
 return url.href
}


export function formatLaunchComparison(value,locale='en'){
 const items=normalizeLaunchShortlist(value).map(sku=>localizedLaunchPack(launchCollection.find(item=>item.sku===sku),locale))
 if(!items.length)return ''
 const t=launchTranslator(locale)
 return [
  t('summaryTitle'),
  t('summaryDisclaimer'),
  ...items.map(item=>[
   item.title,
   t('sku')+': '+item.sku,
   t('category')+': '+item.category,
   t('format')+': '+item.format,
   t('summaryContents')+': '+item.description,
   t('summaryPreview')+': '+launchPackLink(item.sku)
  ].join('\n'))
 ].join('\n\n')
}
