// Identity-only gateway to the existing Store Worker. No generic proxy or commerce routes.
import {readCatalogJson} from './public-catalog-contract.mjs'
export const ACCOUNT_READINESS_PATH='/v1/store/account-readiness'
export const ACCOUNT_SESSION_PATH='/v1/store/session'
export const ACCOUNT_ENROLLMENT_PATH='/v1/store/enrollment'
export const accountGatewayPaths=Object.freeze([ACCOUNT_READINESS_PATH,ACCOUNT_SESSION_PATH,ACCOUNT_ENROLLMENT_PATH])
const methods=Object.freeze({[ACCOUNT_READINESS_PATH]:['GET'],[ACCOUNT_SESSION_PATH]:['GET'],[ACCOUNT_ENROLLMENT_PATH]:['GET','POST']})
const origin='https://webstore.domislink.com'
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const reply=(status,error,extra={})=>Response.json({error},{status,headers:{...headers,...extra}})
const unavailable=()=>reply(503,'store_account_unavailable')
export const validStoreClientId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)
export function accountClientQuery(url){
 const values=url.searchParams.getAll('client_id')
 if(values.length!==1||[...url.searchParams.keys()].some(key=>key!=='client_id')||!validStoreClientId(values[0]))throw Error('invalid_account_query')
 return values[0]
}
function originAllowed(url,mode){
 if(url.protocol!=='https:'||url.username||url.password||url.port)return false
 if(mode==='production')return url.origin===origin
 return mode==='preview'&&/^[a-f0-9]{8}\.domislink-store\.pages\.dev$/.test(url.hostname)
}
export async function handleAccountGateway(request,env,{timeoutMs=8000}={}){
 const url=new URL(request.url),path=url.pathname
 if(!Object.hasOwn(methods,path))return reply(404,'not_found')
 if(!methods[path].includes(request.method))return reply(405,'method_not_allowed',{Allow:methods[path].join(', ')})
 const readiness=path===ACCOUNT_READINESS_PATH
 let clientId
 try{
  if(request.body!==null||(!readiness&&url.search))throw Error('invalid_account_query')
  if(readiness)clientId=accountClientQuery(url)
 }catch{return reply(400,'invalid_account_query')}
 if(!originAllowed(url,env?.STORE_ACCOUNT_GATEWAY_MODE)||env?.STORE_ACCOUNT_GATEWAY_ENABLED!=='true'||typeof env?.STORE_ACCOUNT_API?.fetch!=='function')return unavailable()
 const suppliedOrigin=request.headers.get('Origin')
 if(suppliedOrigin!==null&&suppliedOrigin!==url.origin)return reply(403,'account_origin_not_allowed')
 let authorization
 if(!readiness){
  const token=/^Bearer ([^\s,]+)$/i.exec(request.headers.get('Authorization')??'')?.[1]
  if(!token||token.length>16384)return reply(401,'authentication_required')
  authorization='Bearer '+token
 }else if(request.headers.has('Authorization'))return reply(400,'invalid_account_query')
 const target=new URL(path,origin)
 if(readiness)target.search=new URLSearchParams({client_id:clientId})
 const abort=new AbortController()
 let timer
 async function run(){
  // No cookie, tenant, body, caller origin, client IP, arbitrary path or extra headers.
  const h={Accept:'application/json',...(authorization?{Authorization:authorization}:{})}
  const upstream=await env.STORE_ACCOUNT_API.fetch(new Request(target,{method:request.method,headers:h,credentials:'omit',cache:'no-store',redirect:'error',signal:abort.signal}))
  if(upstream.redirected)return unavailable()
  if(!readiness&&[401,403,404].includes(upstream.status))return reply(upstream.status,'store_account_access_denied')
  if(path===ACCOUNT_ENROLLMENT_PATH&&request.method==='POST'){
   if(upstream.status!==204||upstream.body!==null)return unavailable()
   return new Response(null,{status:204,headers})
  }
  if(upstream.status!==200)return unavailable()
  const data=await readCatalogJson(upstream,{signal:abort.signal})
  if(readiness){
   if(data?.status!=='ready'||data.scope!=='account_configuration'||data.client_match!==true)return unavailable()
   return Response.json({status:'ready',scope:'account_configuration',client_match:true,hosted_signin_verified:false},{headers})
  }
  if(path===ACCOUNT_SESSION_PATH){
   if(data?.authenticated!==true||typeof data.sandbox_checkout!=='boolean')return unavailable()
   // This identity-only gateway admits no commerce or privileged routes.
   return Response.json({authenticated:true,sandbox_checkout:false},{headers})
  }
  if(typeof data?.eligible!=='boolean'||typeof data?.member!=='boolean'||data.eligible===data.member)return unavailable()
  return Response.json({eligible:data.eligible,member:data.member},{headers})
 }
 try{return await Promise.race([run(),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Error('account_timeout'))},timeoutMs)})])}
 catch{return unavailable()}finally{clearTimeout(timer)}
}
