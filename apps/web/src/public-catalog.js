import {validStoreReferral} from './store-session.js'
import {isStoreCategory} from '../../../shared/store-categories.mjs'
export function parseStorefrontQuery(query){
 const values=query.getAll('agent')
 if(!values.length)return {agent:null,invalid:false}
 if(values.length!==1||!validStoreReferral(values[0]))return {agent:null,invalid:true}
 return {agent:values[0],invalid:false}
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export function validatePublicCatalog(page,country,prior=null,agent=null){
 if(!page||page.country_code!==country||page.checkout_enabled!==false||!Array.isArray(page.items)||
   page.items.length>25||(page.next_cursor!==null&&!uuid.test(page.next_cursor??''))||
   (page.agent_slug??null)!==agent || (prior&&(prior.country_code!==country||(prior.agent_slug??null)!==agent)))throw new Error('Published catalog is not connected.')
 const seen=new Set()
 const items=[...(prior?.items??[]),...page.items].map(item=>{
  if(!item||!uuid.test(item.public_id??'')||seen.has(item.public_id)||typeof item.title!=='string'||!item.title||
    item.title.length>160||!isStoreCategory(item.category)||typeof item.description!=='string'||item.description.length>400||
    !Number.isSafeInteger(item.amount_minor)||item.amount_minor<1||!/^[A-Z]{3}$/.test(item.currency))throw new Error('Invalid public product details.')
  seen.add(item.public_id)
  const {public_id,title,category,description,amount_minor,currency}=item
  return {public_id,title,category,description,amount_minor,currency}
 })
 if(page.next_cursor!==null&&(!page.items.length||page.next_cursor!==page.items.at(-1).public_id||page.next_cursor===prior?.next_cursor))throw new Error('Invalid catalog page.')
 return {country_code:country,items,next_cursor:page.next_cursor,checkout_enabled:false,...(agent?{agent_slug:agent}:{})}
}
export async function fetchPublicCatalog(params,prior=null,fetcher=fetch){
 const response=await fetcher('/v1/store/public-catalog?'+new URLSearchParams(params),{
  cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(10000),
 })
 if(!response.ok||!response.headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))
    throw new Error('Published catalog is not available yet.')
 return validatePublicCatalog(await response.json(),params.country,prior,params.agent??null)
}
