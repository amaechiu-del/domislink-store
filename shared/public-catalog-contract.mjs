import {isStoreCategory} from './store-categories.mjs'
export const PUBLIC_CATALOG_PATH='/v1/store/public-catalog'
export const MAX_CATALOG_BYTES=128*1024
const keys=['country','q','category','currency','after','agent']
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export const validCatalogAgent=value=>typeof value==='string'&&value.length>=3&&value.length<=40&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)

export function parseCatalogQuery(input){
 if(typeof input==='string'&&input.length>1024)throw Error('invalid_catalog_query')
 const params=new URLSearchParams(input)
 if(params.toString().length>1024||[...params.keys()].some(key=>!keys.includes(key))||keys.some(key=>params.getAll(key).length>1))throw Error('invalid_catalog_query')
 const country=params.get('country'),category=params.get('category')??'',currency=params.get('currency')??'',after=params.get('after')??'',q=(params.get('q')??'').trim(),agent=params.get('agent')
 if(!/^[A-Z]{2}$/.test(country??'')||(category&&!isStoreCategory(category))||(currency&&!/^[A-Z]{3}$/.test(currency))||(after&&!uuid.test(after))||q.length>100||/[\u0000-\u001f\u007f]/.test(q)||(agent!==null&&!validCatalogAgent(agent)))throw Error('invalid_catalog_query')
 return {country,category,currency,after,q,agent}
}
export function catalogQueryString({country,category='',currency='',after='',q='',agent=null}){
 return new URLSearchParams({country,...(q?{q}:{}),...(category?{category}:{}),...(currency?{currency}:{}),...(after?{after}:{}),...(agent!==null?{agent}:{})}).toString()
}
// Validate only public projection. Reject unexpected scope, unsorted/duplicate page,
// checkout activation or cursor mismatch; never relay extra merchant or buyer fields.
export function validateCatalogPublicPage(page,{country,agent=null,category='',currency='',after=''}){
 if(!page||page.country_code!==country||page.checkout_enabled!==false||!Array.isArray(page.items)||
   page.items.length>25||(page.next_cursor!==null&&!uuid.test(page.next_cursor??''))||
   (page.agent_slug??null)!==agent)throw Error('invalid_catalog_page')
 let previous=after
 const items=page.items.map(item=>{
  if(!item||!uuid.test(item.public_id??'')||item.public_id<=previous||typeof item.title!=='string'||!item.title||
    item.title.length>160||!isStoreCategory(item.category)||(category&&item.category!==category)||typeof item.description!=='string'||item.description.length>400||
    !Number.isSafeInteger(item.amount_minor)||item.amount_minor<1||!/^[A-Z]{3}$/.test(item.currency)||(currency&&item.currency!==currency))throw Error('invalid_catalog_item')
  previous=item.public_id
  const {public_id,title,category:productCategory,description,amount_minor,currency:productCurrency}=item
  return {public_id,title,category:productCategory,description,amount_minor,currency:productCurrency}
 })
 if(page.next_cursor!==null&&(!items.length||page.next_cursor!==items.at(-1).public_id))throw Error('invalid_catalog_cursor')
 return {country_code:country,items,next_cursor:page.next_cursor,checkout_enabled:false,...(agent!==null?{agent_slug:agent}:{})}
}
export async function readCatalogJson(response,{signal}={}){
 const mime=response.headers.get('Content-Type')??''
 if(!/^application\/json(?:\s*;|$)/i.test(mime)||response.redirected||!response.body)throw Error('invalid_catalog_content')
 const length=response.headers.get('Content-Length')
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_CATALOG_BYTES))throw Error('catalog_payload_too_large')
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true})
 let size=0,text=''
 const cancel=()=>{void reader.cancel().catch(()=>{})}
 signal?.addEventListener('abort',cancel,{once:true})
 try{
  if(signal?.aborted){cancel();throw Error('catalog_timeout')}
  for(;;){
   const {done,value}=await reader.read()
   if(signal?.aborted)throw Error('catalog_timeout')
   if(done){text+=decoder.decode();break}
   size+=value.byteLength
   if(size>MAX_CATALOG_BYTES)throw Error('catalog_payload_too_large')
   text+=decoder.decode(value,{stream:true})
  }
  return JSON.parse(text)
 }catch(error){
  cancel()
  throw error
 }finally{signal?.removeEventListener('abort',cancel);reader.releaseLock()}
}
