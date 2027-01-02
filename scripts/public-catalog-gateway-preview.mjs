import {PUBLIC_CATALOG_PATH} from '../shared/public-catalog-contract.mjs'
import {accountGatewayPaths,ACCOUNT_READINESS_PATH,ACCOUNT_SESSION_PATH,ACCOUNT_ENROLLMENT_PATH} from '../shared/store-account-gateway.mjs'
export const gatewayRoutes=Object.freeze({version:1,include:[PUBLIC_CATALOG_PATH,...accountGatewayPaths],exclude:[]})
const binding='STORE_CATALOG_API',flag='STORE_PUBLIC_CATALOG_GATEWAY_ENABLED',mode='STORE_PUBLIC_CATALOG_GATEWAY_MODE'
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)
function summarize(config,keys={binding,flag,mode}){
 const {binding,flag,mode}=keys
 if(!object(config))throw Error('Pages environment configuration unavailable')
 const services=config.services??{},vars=config.env_vars??{}
 if(!object(services)||!object(vars))throw Error('Pages binding metadata unavailable')
 const enabled=vars[flag],gatewayMode=vars[mode]
 const gateState=enabled===undefined?'absent':enabled?.type==='plain_text'&&enabled.value==='false'?'disabled':enabled?.type==='plain_text'&&enabled.value==='true'?'enabled':'unverified'
 const modeState=gatewayMode===undefined?'absent':gatewayMode?.type==='plain_text'&&['preview','production'].includes(gatewayMode.value)?gatewayMode.value:'unverified'
 return {binding_present:Object.hasOwn(services,binding),gate:gateState,mode:modeState}
}
// This preview must not invoke an unverified Worker or connect to production data.
// Return only booleans/enums; never emit service identifiers or variable values.
export function planDisabledCatalogPreview(project){
 if(project?.name!=='domislink-store'||project.production_branch!=='main'||!object(project.deployment_configs))throw Error('Unexpected Pages project')
 const preview=summarize(project.deployment_configs.preview),production=summarize(project.deployment_configs.production)
 if(preview.binding_present||!['absent','disabled'].includes(preview.gate)||preview.mode==='unverified')throw Error('Existing preview gateway configuration needs separate isolated Worker verification')
 if(typeof project.canonical_deployment?.id!=='string'||!project.canonical_deployment.id)throw Error('Canonical production deployment identity unavailable')
 return {preview,production,canonical_id:project.canonical_deployment.id}
}
export async function verifyDisabledCatalogPreview(origin,fetcher=fetch){
 const url=new URL(origin)
 if(url.protocol!=='https:'||!(/^[a-f0-9]{8}\.domislink-store\.pages\.dev$/.test(url.hostname))||url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash)throw Error('Unexpected preview origin')
 const get=async query=>fetcher(url.origin+PUBLIC_CATALOG_PATH+'?'+query,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)})
 const unavailable=await get('country=NG')
 if(unavailable.status!==503||!unavailable.headers.get('content-type')?.startsWith('application/json')||
  unavailable.headers.get('cache-control')!=='no-store'||(await unavailable.json())?.error!=='published_catalog_unavailable')throw Error('Disabled catalog gateway did not fail closed')
 const invalid=await get('country=NG&country=US')
 if(invalid.status!==400||!invalid.headers.get('content-type')?.startsWith('application/json')||(await invalid.json())?.error!=='invalid_catalog_query')throw Error('Preview gateway did not reject duplicate scope')
 return {gateway:'disabled_unbound_verified',anonymous_status:503,invalid_scope_status:400}
}


const accountKeys={binding:'STORE_ACCOUNT_API',flag:'STORE_ACCOUNT_GATEWAY_ENABLED',mode:'STORE_ACCOUNT_GATEWAY_MODE'}
export function planDisabledAccountPreview(project){
 if(project?.name!=='domislink-store'||project.production_branch!=='main'||!object(project.deployment_configs)||typeof project.canonical_deployment?.id!=='string'||!project.canonical_deployment.id)throw Error('Unexpected Pages project')
 const preview=summarize(project.deployment_configs.preview,accountKeys),production=summarize(project.deployment_configs.production,accountKeys)
 if(preview.binding_present||!['absent','disabled'].includes(preview.gate)||preview.mode==='unverified')throw Error('Existing preview account configuration needs separate isolated Worker verification')
 return {preview,production,canonical_id:project.canonical_deployment.id}
}
export async function verifyDisabledAccountPreview(origin,fetcher=fetch){
 const url=new URL(origin)
 if(url.protocol!=='https:'||!(/^[a-f0-9]{8}\.domislink-store\.pages\.dev$/.test(url.hostname))||url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash)throw Error('Unexpected preview origin')
 // Anonymous GET only: never membership writes or bearer disclosure.
 for(const path of [ACCOUNT_READINESS_PATH+'?client_id=fixture-only',ACCOUNT_SESSION_PATH,ACCOUNT_ENROLLMENT_PATH]){
  const r=await fetcher(url.origin+path,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)})
  if(r.status!==503||!r.headers.get('content-type')?.startsWith('application/json')||r.headers.get('cache-control')!=='private, no-store'||(await r.json())?.error!=='store_account_unavailable')throw Error('Disabled account gateway did not fail closed')
 }
 return {identity_gateway:'disabled_unbound_verified',identity_routes:3}
}
