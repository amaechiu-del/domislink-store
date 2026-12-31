import {isStoreCategory} from './store-categories.mjs'
export const draftImportLimit=20
export const draftImportBytes=24000
const fields=['sku','country_code','title','amount_minor','currency','category','description']
const currencies=new Set(Intl.supportedValuesOf('currency'))
const identifier=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const control=/[\u0000-\u001f\u007f]/
const fail=()=>{throw new Error('invalid_order')}

export function validateDraftBatch(rows){
 if(!Array.isArray(rows)||!rows.length||rows.length>draftImportLimit)fail()
 const seen=new Set()
 return rows.map(row=>{
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(key=>!fields.includes(key)))fail()
  const {sku,country_code,title,amount_minor,currency,category='uncategorized',description=''}=row
  if(typeof sku!=='string'||!identifier.test(sku)||seen.has(sku.toLowerCase())||
   typeof country_code!=='string'||!/^[A-Z]{2}$/.test(country_code)||
   typeof currency!=='string'||!currencies.has(currency)||
   typeof title!=='string'||!title.trim()||title.length>160||control.test(title)||
   !Number.isSafeInteger(amount_minor)||amount_minor<=0||
   !isStoreCategory(category)||typeof description!=='string'||description.length>400||control.test(description))fail()
  seen.add(sku.toLowerCase())
  return {sku,country_code,title:title.trim(),amount_minor,currency,category,description:description.trim()}
 })
}

// RFC-style CSV records: quoted commas, escaped quotes, CRLF and embedded newlines.
// Newlines inside product fields are rejected by the common field validator.
export function csvRecords(text){
 const records=[];let record=[],field='',quoted=false,closed=false
 const cell=()=>{record.push(field);field='';closed=false}
 const end=()=>{cell();records.push(record);record=[]}
 for(let i=0;i<text.length;i++){
  const c=text[i]
  if(quoted){
   if(c==='"'){if(text[i+1]==='"'){field+='"';i++}else{quoted=false;closed=true}}
   else field+=c
  }else if(c===','){cell()}
  else if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;end()}
  else if(c==='"'&&!field&&!closed){quoted=true}
  else {if(closed||c==='"')fail();field+=c}
 }
 if(quoted)fail()
 if(field||record.length||closed)end()
 return records
}

export function parseDraftImport(text){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>draftImportBytes)fail()
 const clean=text.replace(/^\uFEFF/,'').trim()
 if(clean.startsWith('['))return validateDraftBatch(JSON.parse(clean))
 const [header,...rows]=csvRecords(clean)
 if(!header||header.length!==fields.length||new Set(header).size!==fields.length||header.some(key=>!fields.includes(key)))fail()
 return validateDraftBatch(rows.map(record=>{
  if(record.length!==fields.length)fail()
  const row=Object.fromEntries(header.map((key,i)=>[key,record[i]]))
  if(!/^[1-9][0-9]*$/.test(row.amount_minor))fail()
  row.amount_minor=Number(row.amount_minor)
  return row
 }))
}
