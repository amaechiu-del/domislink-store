import {validCatalogAgent,parseCatalogQuery,catalogQueryString,readCatalogJson,validateCatalogPublicPage,PUBLIC_CATALOG_PATH} from '../../../shared/public-catalog-contract.mjs'
export function parseStorefrontQuery(query){
 const values=query.getAll('agent')
 if(!values.length)return {agent:null,invalid:false}
 if(values.length!==1||!validCatalogAgent(values[0]))return {agent:null,invalid:true}
 return {agent:values[0],invalid:false}
}
// Page provenance is deliberately kept in memory, not sent to the backend or stored offline.
const pageScope=new WeakMap()
function scopeKey(country,agent,filters){
 return catalogQueryString({country,agent,category:filters.category??'',currency:filters.currency??'',q:(filters.q??'').trim()})
}
function checkPagination(country,agent,filters,prior){
 const key=scopeKey(country,agent,filters)
 if(prior&&(pageScope.get(prior)!==key||prior.country_code!==country||(prior.agent_slug??null)!==agent||!prior.next_cursor||prior.next_cursor!==filters.after))throw new Error('Reload the catalog before browsing more products.')
 if(!prior&&filters.after)throw new Error('Reload the catalog before browsing more products.')
 return key
}
export function validatePublicCatalog(page,country,prior=null,agent=null,filters={}){
 const after=filters.after??prior?.next_cursor??''
 const key=checkPagination(country,agent,{...filters,after},prior)
 const current=validateCatalogPublicPage(page,{country,agent,category:filters.category??'',currency:filters.currency??'',after})
 const items=[...(prior?.items??[]),...current.items]
 if(new Set(items.map(item=>item.public_id)).size!==items.length)throw new Error('Invalid catalog page.')
 const result={...current,items}
 pageScope.set(result,key)
 return result
}
export async function fetchPublicCatalog(params,prior=null,fetcher=fetch){
 const scope=parseCatalogQuery(new URLSearchParams(params))
 // Reject mismatched cursor/filter chains before any request is made.
 checkPagination(scope.country,scope.agent,scope,prior)
 const unavailable='Published catalog is not available yet. Try again later or browse the unpublished launch collection.'
 let response
 try{
  response=await fetcher(PUBLIC_CATALOG_PATH+'?'+catalogQueryString(scope),{
   cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(10000),
  })
 }catch{throw new Error(unavailable)}
 if(response.status===404&&scope.agent!==null)throw new Error('This storefront is not currently available. Browse the central catalog instead.')
 if(!response.ok||response.status!==200)throw new Error(unavailable)
 let page
 try{page=await readCatalogJson(response)}catch{throw new Error(unavailable)}
 try{return validatePublicCatalog(page,scope.country,prior,scope.agent,scope)}catch{throw new Error('Published catalog response could not be verified. Try again later.')}
}
