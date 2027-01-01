import {PUBLIC_CATALOG_PATH,parseCatalogQuery,catalogQueryString,readCatalogJson,validateCatalogPublicPage} from '../../../shared/public-catalog-contract.mjs'
const ORIGIN='https://webstore.domislink.com'
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
const failure=(status,error,extra={})=>Response.json({error},{status,headers:{...headers,...extra}})
const unavailable=()=>failure(503,'published_catalog_unavailable')

export function gatewayOriginAllowed(url,mode){
 if(url.protocol!=='https:'||url.username||url.password||url.port)return false
 if(mode==='production')return url.origin===ORIGIN
 return mode==='preview'&&/^[a-f0-9]{8}\.domislink-store\.pages\.dev$/.test(url.hostname)
}
export async function handlePublicCatalogGateway(request,env,{timeoutMs=4000}={}){
 const url=new URL(request.url)
 if(url.pathname!==PUBLIC_CATALOG_PATH)return failure(404,'not_found')
 if(request.method!=='GET')return failure(405,'method_not_allowed',{Allow:'GET'})
 let scope
 try{scope=parseCatalogQuery(url.search)}catch{return failure(400,'invalid_catalog_query')}
 if(env?.STORE_PUBLIC_CATALOG_GATEWAY_ENABLED!=='true'||!gatewayOriginAllowed(url,env.STORE_PUBLIC_CATALOG_GATEWAY_MODE)||typeof env.STORE_CATALOG_API?.fetch!=='function')return unavailable()
 const abort=new AbortController()
 let timer
 async function run(){
   // Binding-only dispatch, exact fixed internal request shape. Do not propagate
   // the incoming request, headers, cookie, bearer, origin, tenant or client identity.
   const target=new URL(PUBLIC_CATALOG_PATH,ORIGIN)
   target.search=catalogQueryString(scope)
   const upstream=await env.STORE_CATALOG_API.fetch(new Request(target,{method:'GET',headers:{Accept:'application/json'},credentials:'omit',cache:'no-store',redirect:'error',signal:abort.signal}))
   if(upstream.status===404&&scope.agent!==null)return failure(404,'storefront_unavailable')
   if(!upstream.ok||upstream.status!==200||upstream.redirected)return unavailable()
   const page=validateCatalogPublicPage(await readCatalogJson(upstream,{signal:abort.signal}),scope)
   return Response.json(page,{headers})
 }
 try{
  return await Promise.race([run(),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Error('catalog_timeout'))},timeoutMs)})])
 }catch{return unavailable()}finally{clearTimeout(timer)}
}
export const onRequest=context=>handlePublicCatalogGateway(context.request,context.env)
