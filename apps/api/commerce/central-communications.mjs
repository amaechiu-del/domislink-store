// Existing Communications consent preflight: no messages, recipient addresses,
// contact lists, or provider credentials leave the application.
export function createCommunicationsPreflight(env) {
 return async function preflight(){
  const audience=env.STORE_COMMUNICATIONS_AUDIENCE
  if(env.STORE_COMMUNICATIONS_ENABLED!=='true'||typeof env.COMMUNICATIONS?.fetch!=='function'||
    typeof audience!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(audience))
     return {communications:'not_configured'}
  try{
    const response=await env.COMMUNICATIONS.fetch(new Request('https://communications.internal/v1/email/consent/preflight',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({app:'webstore',channel:'email',audience}),
      redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(5000),
    }))
    if(response.status===404)return {communications:'audience_not_found'}
    if(!response.ok)return {communications:'unavailable'}
    const result=await response.json()
    const {total,eligible,unsubscribed}=result??{}
    if(result?.app!=='webstore'||result.audience!==audience||
      ![total,eligible,unsubscribed].every(n=>Number.isSafeInteger(n)&&n>=0) ||
      eligible>total || unsubscribed>total || eligible+unsubscribed>total)
        return {communications:'unavailable'}
    return {communications:'preflight_verified',total,eligible,unsubscribed}
  }catch{return {communications:'unavailable'}}
 }
}
