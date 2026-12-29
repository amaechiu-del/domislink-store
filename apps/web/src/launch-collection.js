// Metadata from the four completed, locally verified product packs.
// This is a launch preview, not Store inventory, pricing or entitlement data.
export const launchCollection=Object.freeze([
 Object.freeze({sku:'DL-BIZ-INV-017',title:'DomisLink Invoice & Receipt Template Pack',category:'Finance',description:'Four editable XLSX templates: blank and worked invoice and receipt examples, automatic totals and payment balances, and a quick-start guide.',format:'4 editable XLSX files + guide',artwork:'invoice',mark:'INV',status:'unpublished'}),
 Object.freeze({sku:'DL-BIZ-BK-015',title:'DomisLink Small Business Bookkeeping Kit',category:'Finance',description:'Blank and fictional-example XLSX workbooks with a 300-entry register, 12 monthly totals, account reconciliation and quick-start instructions.',format:'2 editable XLSX workbooks + guide',artwork:'bookkeeping',mark:'BK',status:'unpublished'}),
 Object.freeze({sku:'DL-BIZ-BP-016',title:'DomisLink Business Plan Template Pack',category:'Planning',description:'Editable four-page DOCX template with financial assumptions, business canvas, marketing actions and writing guidance.',format:'Editable DOCX',artwork:'plan',mark:'BP',status:'unpublished'}),
 Object.freeze({sku:'DL-BIZ-INVST-037',title:'DomisLink Inventory & Stock Control Workbook',category:'Operations',description:'Blank XLSX workbook for 60 SKUs and 300 stock movements, with reorder checks, stock-count reconciliation, exercises and a quick-start guide.',format:'Editable XLSX + exercises',artwork:'inventory',mark:'STK',status:'unpublished'}),
])
export const launchCategories=Object.freeze(['All','Finance','Planning','Operations'])
export function filterLaunchCollection(category,query=''){
 const term=query.trim().toLowerCase()
 return launchCollection.filter(item=>(category==='All'||item.category===category)&&
  (!term||[item.sku,item.title,item.category,item.description].join(' ').toLowerCase().includes(term)))
}
