// Existing Central Registry read-only contract. No public admin endpoint,
// registration, or reused Pay credentials. Explicit service binding only.
const issuer='https://sso.domislink.com'
const audience='domislink-central-services-registry'
const canonical='https://webstore.domislink.com'
const repository='amaechiu-del/domislink-store'
const unavailable=state=>({registry:state})
export function createRegistryReader(env,fetcher=fetch) {
  return async function readRegistry() {
    if(env.STORE_REGISTRY_ENABLED!=='true') return unavailable('not_configured')
    const {REGISTRY,REGISTRY_CLIENT_ID,REGISTRY_CLIENT_SECRET,REGISTRY_SERVICE_ID}=env
    if(typeof REGISTRY?.fetch!=='function'||!REGISTRY_CLIENT_ID||!REGISTRY_CLIENT_SECRET||
      !/^[a-z][a-z0-9-]{1,63}$/.test(REGISTRY_SERVICE_ID??'')) return unavailable('not_configured')
    try {
      const tokenResponse=await fetcher(issuer+'/oauth/token',{
        method:'POST',body:new URLSearchParams({grant_type:'client_credentials',client_id:REGISTRY_CLIENT_ID,
          client_secret:REGISTRY_CLIENT_SECRET,audience,scope:'services:read'}),
        redirect:'manual',signal:AbortSignal.timeout(5000)
      })
      if(!tokenResponse.ok) return unavailable('unavailable')
      const token=await tokenResponse.json()
      if(token?.token_type!=='Bearer'||typeof token.access_token!=='string'||!token.access_token||
        /[\s,]/.test(token.access_token)) return unavailable('unavailable')
      const response=await REGISTRY.fetch(new Request('https://registry.internal/v1/services/'+REGISTRY_SERVICE_ID,{
        headers:{Authorization:'Bearer '+token.access_token},redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(5000)
      }))
      if(response.status===404)return unavailable('not_registered')
      if(!response.ok)return unavailable('unavailable')
      const {service}=await response.json()
      if(service?.id!==REGISTRY_SERVICE_ID||service.repository!==repository||service.base_url!==canonical)
        return unavailable('registration_mismatch')
      return {registry:'record_matched'}
    }catch{return unavailable('unavailable')}
  }
}
